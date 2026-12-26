import type { DB } from "./db/client";
import { loadLedger } from "./db/ledger";
import { DbPriceBook } from "./db/pricebook";
import { accounts, cashMovements, instruments } from "./db/schema";
import { D, Decimal, GOLD_UNITS, ZERO, depositCycles, replayLedger, sum, valueDeposit, weightOf, type Currency } from "./engine";
import { loadDeposits } from "./snapshots";

export interface SaleRow {
  saleDate: string;
  account: string;
  asset: string;
  currency: Currency;
  qty: Decimal;
  buyDate: string;
  buyPrice: Decimal;
  sellPrice: Decimal;
  /** Satış ücretinin bu lota düşen payı */
  fee: Decimal;
  gain: Decimal;
  buyFx: Decimal | null;
  sellFx: Decimal | null;
  costTry: Decimal | null;
  proceedsTry: Decimal | null;
  gainTry: Decimal | null;
  /** "Zaten vardı" lotu ve gerçek alış bilgisi girilmemiş: maliyet doğrulanmamış */
  unknownCost: boolean;
}

export interface IncomeRow {
  date: string;
  account: string;
  kind: "Mevduat faizi" | "Faiz" | "Temettü" | "Stopaj";
  detail: string;
  currency: Currency;
  gross: Decimal;
  withheld: Decimal;
  net: Decimal;
  fx: Decimal | null;
  netTry: Decimal | null;
}

/**
 * Vergi dökümü (§9.19): bir kişinin yıl içindeki gerçekleşen satışları (FIFO eşleşmeleriyle) ve
 * faiz/temettü gelirleri. Vergi HESAPLAMAZ; mali müşavire verilecek ham döküm.
 * Ortak hesaplarda tutarlar kişinin payıyla çarpılır.
 */
export function taxReport(db: DB, ownerId: string, year: number) {
  const { txs, shares } = loadLedger(db);
  const scope = { kind: "owner" as const, ownerId };
  const accs = new Map(db.select().from(accounts).all().map((a) => [a.id, a]));
  const book = new DbPriceBook(db);
  const fxOn = (d: string) => book.fxOn(d)?.v ?? null;
  const names = new Map(db.select().from(instruments).all().map((i) => [i.ticker, i.name]));
  const y = String(year);
  const assetName = (t: string) => GOLD_UNITS[t]?.label ?? (t.startsWith("TEFAS:") ? `${t.slice(6)}${names.get(t) ? ` · ${names.get(t)}` : ""}` : t);

  const sales: SaleRow[] = [];
  for (const r of replayLedger(txs).realizations) {
    if (r.date.slice(0, 4) !== y) continue;
    const w = weightOf(scope, r.accountId, r.date, shares);
    if (w.isZero()) continue;
    const acc = accs.get(r.accountId)!;
    const sellFx = acc.currency === "USD" ? fxOn(r.date) : D(1);
    for (const m of r.matches) {
      const share = r.qty.isZero() ? ZERO : m.qty.div(r.qty);
      const fee = r.fee.times(share);
      const qty = m.qty.times(w);
      const buyFx = acc.currency === "USD" ? fxOn(m.lotDate) : D(1);
      const cost = qty.times(m.lotPrice);
      const proceeds = qty.times(r.price);
      const feeW = fee.times(w);
      sales.push({
        saleDate: r.date,
        account: acc.name,
        asset: assetName(r.ticker),
        currency: acc.currency,
        qty,
        buyDate: m.lotDate,
        buyPrice: m.lotPrice,
        sellPrice: r.price,
        fee: feeW,
        gain: proceeds.minus(cost).minus(feeW),
        buyFx,
        sellFx,
        costTry: buyFx ? cost.times(buyFx) : null,
        proceedsTry: sellFx ? proceeds.times(sellFx) : null,
        gainTry: buyFx && sellFx ? proceeds.minus(feeW).times(sellFx).minus(cost.times(buyFx)) : null,
        unknownCost: m.opening,
      });
    }
  }

  const income: IncomeRow[] = [];
  const today = new Date().toISOString().slice(0, 10);
  for (const d of loadDeposits(db)) {
    const acc = accs.get(d.accountId)!;
    const ended = d.status === "BROKEN" && d.brokenDate ? d.brokenDate : today;
    for (const c of depositCycles(d, ended)) {
      const broken = d.status === "BROKEN" && d.brokenDate && d.brokenDate < c.maturityDate;
      const day = broken ? d.brokenDate! : c.maturityDate;
      if (day > today || day.slice(0, 4) !== y) continue;
      const w = weightOf(scope, d.accountId, day, shares);
      if (w.isZero()) continue;
      const v = valueDeposit(c, c.maturityDate);
      const net = broken ? D(d.brokenAmount ?? 0).minus(c.principal) : v.netInterest;
      const gross = broken ? net : v.grossInterest;
      const fx = acc.currency === "USD" ? fxOn(day) : D(1);
      income.push({
        date: day,
        account: acc.name,
        kind: "Mevduat faizi",
        detail: broken ? "bozduruldu (alınan − anapara)" : `%${D(c.rateAnnual).times(100).toDecimalPlaces(2)} brüt, ${c.startDate} → ${c.maturityDate}`,
        currency: acc.currency,
        gross: gross.times(w),
        withheld: gross.minus(net).times(w),
        net: net.times(w),
        fx,
        netTry: fx ? net.times(w).times(fx) : null,
      });
      if (broken) break;
    }
  }
  for (const c of db.select().from(cashMovements).all()) {
    if ((c.type !== "DIVIDEND" && c.type !== "WITHHOLDING_TAX" && c.type !== "INTEREST") || c.date.slice(0, 4) !== y) continue;
    // BES'te INTEREST satırı devlet katkısıdır, faiz geliri değil
    if (c.type === "INTEREST" && accs.get(c.accountId)?.kind === "BES") continue;
    const w = weightOf(scope, c.accountId, c.date, shares);
    if (w.isZero()) continue;
    const acc = accs.get(c.accountId)!;
    const amt = D(c.amount).times(w);
    const fx = acc.currency === "USD" ? fxOn(c.date) : D(1);
    const isGain = c.type !== "WITHHOLDING_TAX";
    income.push({
      date: c.date,
      account: acc.name,
      kind: c.type === "DIVIDEND" ? "Temettü" : isGain ? "Faiz" : "Stopaj",
      detail: c.ticker ?? (c.type === "INTEREST" ? (c.note ?? "").replace(/\s*\[midas:[^\]]*\]/, "") : ""),
      currency: acc.currency,
      gross: isGain ? amt : ZERO,
      withheld: isGain ? ZERO : amt,
      net: isGain ? amt : amt.neg(),
      fx,
      netTry: fx ? (isGain ? amt : amt.neg()).times(fx) : null,
    });
  }

  sales.sort((a, b) => (a.saleDate < b.saleDate ? -1 : 1));
  income.sort((a, b) => (a.date < b.date ? -1 : 1));
  const tot = (xs: (Decimal | null)[]) => (xs.some((x) => x === null) ? null : sum(xs as Decimal[]));
  return {
    sales,
    income,
    totals: {
      gainTry: tot(sales.map((s) => s.gainTry)),
      incomeTry: tot(income.map((i) => i.netTry)),
      unknown: sales.filter((s) => s.unknownCost).length,
    },
  };
}

const n = (v: Decimal | null, dp = 2) => (v === null ? "" : v.toDecimalPlaces(dp).toString().replace(".", ","));

/** Excel (tr-TR) uyumlu CSV: noktalı virgül ayraç, virgül ondalık, UTF-8 BOM. */
export function taxCsv(r: ReturnType<typeof taxReport>): string {
  const q = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const lines = [
    ["SATIŞLAR"],
    ["Satış tarihi", "Hesap", "Varlık", "Para birimi", "Adet", "Alış tarihi", "Alış fiyatı", "Satış fiyatı", "Ücret", "Kazanç", "Alış kuru", "Satış kuru", "Maliyet TL", "Satış tutarı TL", "Kazanç TL", "Not"],
    ...r.sales.map((s) => [
      s.saleDate, s.account, s.asset, s.currency, n(s.qty, 6), s.buyDate, n(s.buyPrice, 4), n(s.sellPrice, 4), n(s.fee), n(s.gain),
      n(s.buyFx, 4), n(s.sellFx, 4), n(s.costTry), n(s.proceedsTry), n(s.gainTry), s.unknownCost ? "Maliyet doğrulanmadı (zaten vardı)" : "",
    ]),
    [],
    ["FAİZ VE TEMETTÜ"],
    ["Tarih", "Hesap", "Tür", "Ayrıntı", "Para birimi", "Brüt", "Stopaj", "Net", "Kur", "Net TL"],
    ...r.income.map((i) => [i.date, i.account, i.kind, i.detail, i.currency, n(i.gross), n(i.withheld), n(i.net), n(i.fx, 4), n(i.netTry)]),
    [],
    ["Bu döküm mali müşavirine yardımcı olmak içindir; vergi hesabı yapmaz."],
  ];
  return "﻿" + lines.map((l) => l.map((c) => q(String(c))).join(";")).join("\r\n");
}
