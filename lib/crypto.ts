import { z } from "zod";
import type { DB } from "./db/client";
import { loadLedger } from "./db/ledger";
import { DbPriceBook } from "./db/pricebook";
import { accounts } from "./db/schema";
import { eq } from "drizzle-orm";
import { getProvider, type PriceProvider } from "./data";
import { syncPrices } from "./data/sync";
import { D, Decimal, GOLD_TOKENS, ZERO, addDays, replayLedger, sum, weightOf, type Scope } from "./engine";
import { LedgerError, addTransaction, date, plainDecimal } from "./ledger-write";
import { goldSpread, rebuildSnapshots } from "./snapshots";

/**
 * Kripto (§ kripto hesabı): borsa ya da cüzdan başına bir hesap (tür CRYPTO, USD). Coin sembolü Yahoo'daki
 * "<COIN>-USD" olarak tutulur (BTC-USD, ETH-USD, XAUT-USD…); fiyatlar hisselerle aynı eşitlemeden gelir.
 * Altına bağlı coinler (XAUT, PAXG) de dağılımda kripto sayılır; Yahoo'da fiyat yoksa ons altın (GC=F) kullanılır.
 */
export const coinTicker = (symbol: string) => `${symbol.trim().toUpperCase().replace(/-USD$/, "")}-USD`;
export const coinSymbol = (ticker: string) => ticker.replace(/-USD$/, "");

export const cryptoTxSchema = z.object({
  accountId: z.string().min(1),
  date,
  coin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,10}(-USD)?$/, "Coin sembolü 2–10 harf/rakam olmalı (ör. BTC, ETH, XAUT)"),
  type: z.enum(["OPEN", "BUY", "SELL"]),
  /** Adet; boşsa tutar / fiyat (borsalar çoğu zaman yalnız ödenen tutarı gösterir) */
  qty: z.union([z.literal(""), plainDecimal]).optional(),
  /** Ödenen / alınan tutar, USD (USDT). Adet boşsa adet bundan hesaplanır. */
  amount: z.union([z.literal(""), plainDecimal]).optional(),
  /** Birim fiyat, USD. Boşsa o günün kapanışı (Yahoo). */
  price: z.union([z.literal(""), plainDecimal]).optional(),
  note: z.string().trim().max(200).optional(),
});
export type CryptoTxForm = z.input<typeof cryptoTxSchema>;

/** Kripto işlemi. Fiyat boşsa o tarihin fiyatı çekilir (ağ yoksa ve kayıtlı fiyat da yoksa hata). */
export async function addCryptoTx(db: DB, form: CryptoTxForm, provider: PriceProvider | null = getProvider(), source = "form") {
  const f = cryptoTxSchema.parse(form);
  const acc = db.select().from(accounts).where(eq(accounts.id, f.accountId)).get();
  if (!acc || acc.kind !== "CRYPTO") throw new LedgerError("Kripto hesabı seçin");
  const ticker = coinTicker(f.coin);
  const hasQty = f.qty !== undefined && f.qty !== "" && Number(f.qty) > 0;
  const hasAmount = f.amount !== undefined && f.amount !== "" && Number(f.amount) > 0;
  if (!hasQty && !hasAmount) throw new LedgerError("Adet ya da tutar girin");
  let price: string | undefined = form.price === undefined || form.price === "" ? undefined : String(form.price);
  if (!price) {
    if (provider)
      try {
        await syncPrices(db, provider, { from: addDays(f.date, -7), extra: [ticker], backfillOnly: true });
      } catch {
        /* ağ yok: kayıtlı fiyatla dene */
      }
    const p = new DbPriceBook(db, goldSpread(db)).priceOn(ticker, f.date);
    if (!p) throw new LedgerError(`${coinSymbol(ticker)} için ${f.date} fiyatı bulunamadı; birim fiyatı (USD) elle girin`);
    price = p.price.toDecimalPlaces(8).toString();
  }
  const qty = hasQty ? String(f.qty) : D(String(f.amount)).div(price).toDecimalPlaces(8).toString();
  // Tutardan adet hesaplandıysa fiyat = tutar / adet (maliyet kuruşu kuruşuna tutsun)
  if (!hasQty) price = D(String(f.amount)).div(qty).toDecimalPlaces(10).toString();
  // addTransaction sayıyı tr-TR olarak yeniden okur: "1.234" binlik sanılmasın diye virgülle verilir
  const tr = (v: string) => v.replace(".", ",");
  const r = addTransaction(db, { accountId: f.accountId, date: f.date, ticker, type: f.type, qty: tr(qty), price: tr(price), pocketId: "P1", note: f.note, coverShortfall: true }, source);
  rebuildSnapshots(db, { from: f.date });
  return r;
}

export interface CryptoRow {
  ticker: string;
  coin: string;
  gold: boolean;
  qty: Decimal;
  costUsd: Decimal;
  price: Decimal | null;
  priceDate: string | null;
  valueUsd: Decimal;
  valueTry: Decimal | null;
  pnlUsd: Decimal;
  pnlPct: Decimal;
}

/** Kapsamdaki kripto varlıklar (kripto hesaplarındaki tüm coinler), coin başına toplanmış. */
export function cryptoView(db: DB, scope: Scope, book: DbPriceBook, usdTry: Decimal | null, today: string) {
  const ledger = loadLedger(db);
  const cryptoAccounts = new Set(db.select().from(accounts).all().filter((a) => a.kind === "CRYPTO").map((a) => a.id));
  const result = replayLedger(ledger.txs.filter((t) => cryptoAccounts.has(t.accountId)));
  const agg = new Map<string, { qty: Decimal; cost: Decimal }>();
  for (const p of result.positions.values()) {
    const w = weightOf(scope, p.accountId, today, ledger.shares);
    if (w.isZero()) continue;
    const a = agg.get(p.ticker) ?? { qty: ZERO, cost: ZERO };
    a.qty = a.qty.plus(p.qty.times(w));
    a.cost = a.cost.plus(p.cost.times(w));
    agg.set(p.ticker, a);
  }
  const rows: CryptoRow[] = [...agg.entries()].map(([ticker, a]) => {
    const p = book.priceOn(ticker, today);
    const valueUsd = p ? a.qty.times(p.price) : ZERO;
    const pnlUsd = p ? valueUsd.minus(a.cost) : ZERO;
    return {
      ticker,
      coin: coinSymbol(ticker),
      gold: GOLD_TOKENS.includes(ticker),
      qty: a.qty,
      costUsd: a.cost,
      price: p?.price ?? null,
      priceDate: p?.date ?? null,
      valueUsd,
      valueTry: usdTry ? valueUsd.times(usdTry) : null,
      pnlUsd,
      pnlPct: a.cost.isZero() ? ZERO : pnlUsd.div(a.cost),
    };
  });
  rows.sort((x, y) => y.valueUsd.comparedTo(x.valueUsd));
  const realized = sum(result.realizations.map((r) => r.pnl.times(weightOf(scope, r.accountId, today, ledger.shares))));
  const totalUsd = sum(rows.map((r) => r.valueUsd));
  return {
    rows,
    totalUsd,
    totalTry: usdTry ? totalUsd.times(usdTry) : null,
    costUsd: sum(rows.map((r) => r.costUsd)),
    pnlUsd: sum(rows.map((r) => r.pnlUsd)),
    realizedUsd: realized,
    missing: rows.filter((r) => !r.price).map((r) => r.coin),
  };
}

