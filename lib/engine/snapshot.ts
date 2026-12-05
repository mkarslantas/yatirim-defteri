import { EXTERNAL_FLOW_TYPES, cashBalance, signedCash } from "./cash";
import { D, Decimal, ZERO, sum } from "./decimal";
import { renewDeposit, valueDeposit, type DepositInput } from "./deposit";
import { replayLedger } from "./fifo";
import type { CashInput, Currency, TxInput } from "./types";

/** Bir sembolün verilen gün ya da öncesindeki son fiyatı (hesap para biriminde). */
export interface PriceBook {
  priceOn(ticker: string, date: string): { price: Decimal; date: string } | null;
}

export interface DepositRow extends DepositInput {
  id: number | string;
  accountId: string;
  autoRenew: boolean;
  status: "ACTIVE" | "MATURED" | "BROKEN";
  isOpening: boolean;
  brokenDate?: string | null;
  brokenAmount?: Decimal.Value | null;
}

/**
 * Açılış eklenen değerin ölçümü (§4.4 belirsizliği):
 * - `close`: OPEN satırı o günün kapanışıyla değerlenir (konsey önerisi, varsayılan)
 * - `entry`: OPEN satırındaki giriş fiyatıyla
 */
export type OpeningMode = "close" | "entry";

/** Varlık sınıfı (§4.16 varlık dağılımı). */
export type AssetClass = "stock" | "gold" | "fund" | "bes" | "crypto" | "deposit" | "cash";
export const ASSET_CLASSES: AssetClass[] = ["stock", "gold", "fund", "bes", "crypto", "deposit", "cash"];
export type Parts = Record<AssetClass, Decimal>;

/** Altına bağlı kripto paralar (1 birim = 1 ons altın). Dağılımda kripto sayılır; Yahoo fiyatı yoksa ons altın kullanılır. */
export const GOLD_TOKENS = ["XAUT-USD", "PAXG-USD"];
/** Kripto: Yahoo sembolü "<COIN>-USD" (BTC-USD, ETH-USD…). */
export const isCrypto = (ticker: string) => ticker.endsWith("-USD");

export const classOf = (ticker: string): "stock" | "gold" | "fund" | "bes" | "crypto" =>
  ticker.startsWith("XAU_")
    ? "gold"
    : ticker.startsWith("TEFAS:")
      ? "fund"
      : ticker.startsWith("BES:")
        ? "bes"
        : isCrypto(ticker)
          ? "crypto"
          : "stock";

export const emptyParts = (): Parts => ({ stock: ZERO, gold: ZERO, fund: ZERO, bes: ZERO, crypto: ZERO, deposit: ZERO, cash: ZERO });

export interface AccountSnapshotRow {
  date: string;
  accountId: string;
  currency: Currency;
  value: Decimal;
  cash: Decimal;
  netFlow: Decimal;
  openingAdded: Decimal;
  stale: boolean;
  /** Değerin varlık sınıflarına dağılımı (toplamı = value) */
  parts: Parts;
  /** Fiyatı hiç bulunamayan semboller (değere 0 katıldı) */
  missing: string[];
}

/** Mevduatın verilen gündeki durumu: otomatik yenilemeler zincirlenir. */
export function depositOn(d: DepositRow, date: string): { value: Decimal; active: boolean } {
  if (date < d.startDate) return { value: ZERO, active: false };
  if (d.status === "BROKEN" && d.brokenDate && date >= d.brokenDate) return { value: ZERO, active: false };
  let cur: DepositInput = d;
  if (d.autoRenew) while (date >= cur.maturityDate) cur = renewDeposit(cur);
  else if (date >= d.maturityDate) return { value: ZERO, active: false };
  return { value: valueDeposit(cur, date).value, active: true };
}

/**
 * Otomatik yenilenen mevduatın `date` gününe kadar başlamış dönemleri (ilk dönem dahil).
 * Yenilemesiz mevduatta tek dönem döner.
 */
export function depositCycles(d: DepositInput & { autoRenew: boolean }, date: string): DepositInput[] {
  const out: DepositInput[] = [d];
  if (!d.autoRenew) return out;
  let cur: DepositInput = d;
  while (date >= cur.maturityDate) {
    cur = renewDeposit(cur);
    out.push(cur);
  }
  return out;
}

/** Mevduatların hesap nakdine etkisi: açılışta anapara düşer, vadede net tutar, bozdurmada alınan tutar girer. */
export function depositCashOn(deps: DepositRow[], accountId: string, date: string): Decimal {
  let c = ZERO;
  for (const d of deps) {
    if (d.accountId !== accountId || date < d.startDate) continue;
    if (!d.isOpening) c = c.minus(d.principal);
    if (d.status === "BROKEN" && d.brokenDate && date >= d.brokenDate) c = c.plus(d.brokenAmount ?? 0);
    else if (!d.autoRenew && date >= d.maturityDate) c = c.plus(valueDeposit(d, d.maturityDate).maturityNet);
  }
  return c;
}

const inWindow = (date: string, prev: string | undefined, cur: string) => (prev === undefined || date > prev) && date <= cur;

/**
 * Bir hesabın verilen günlerdeki değer kayıtlarını hesaplar (§4.5). Saf fonksiyon:
 * geri tarihli işlem girildiğinde aynı girdilerle yeniden çalıştırılır.
 */
export function computeAccountSnapshots(
  account: { id: string; currency: Currency },
  dates: string[],
  input: { txs: TxInput[]; cash: CashInput[]; deposits: DepositRow[]; prices: PriceBook; openingMode?: OpeningMode },
  prevDate?: string,
): AccountSnapshotRow[] {
  const txs = input.txs.filter((t) => t.accountId === account.id);
  const cash = input.cash.filter((c) => c.accountId === account.id);
  const deps = input.deposits.filter((d) => d.accountId === account.id);
  const mode = input.openingMode ?? "close";
  const out: AccountSnapshotRow[] = [];
  let prev = prevDate;

  for (const date of [...dates].sort()) {
    const ledger = replayLedger(txs.filter((t) => t.date <= date));
    let stale = false;
    const missing: string[] = [];
    const priceOf = (ticker: string) => {
      const p = input.prices.priceOn(ticker, date);
      if (!p) {
        missing.push(ticker);
        return ZERO;
      }
      if (p.date < date) stale = true;
      return p.price;
    };

    const parts = emptyParts();
    for (const p of ledger.positions.values()) {
      const c = classOf(p.ticker);
      parts[c] = parts[c].plus(p.qty.times(priceOf(p.ticker)));
    }
    const equity = parts.stock.plus(parts.gold).plus(parts.fund).plus(parts.bes).plus(parts.crypto);
    const depositValue = sum(deps.map((d) => depositOn(d, date).value));
    const cashBal = cashBalance(account.id, txs, cash, date).plus(depositCashOn(deps, account.id, date));

    const netFlow = sum(cash.filter((c) => EXTERNAL_FLOW_TYPES.has(c.type) && inWindow(c.date, prev, date)).map(signedCash));
    const openingTx = txs
      .filter((t) => t.type === "OPEN" && inWindow(t.date, prev, date))
      .map((t) => D(t.qty).times(mode === "close" ? priceOf(t.ticker) : t.price));
    const openingCash = cash.filter((c) => c.type === "OPENING_BALANCE" && inWindow(c.date, prev, date)).map(signedCash);
    // "Zaten vardı" mevduat, girdiği gündeki değeriyle (o güne kadar işlemiş faiz dahil) eklenir.
    const openingDeps = deps.filter((d) => d.isOpening && inWindow(d.startDate, prev, date)).map((d) => depositOn(d, date).value);
    parts.deposit = depositValue;
    parts.cash = cashBal;
    const value = equity.plus(depositValue).plus(cashBal);

    out.push({
      date,
      accountId: account.id,
      currency: account.currency,
      value,
      cash: cashBal,
      netFlow,
      // Hesabın ilk kaydı: o gün var olan her şey dışarıdan "getirilmiş" sayılır (dış akış hariç).
      // Böylece aileye sonradan eklenen hesap, kapsam serisinde kâr ya da zarar gibi görünmez.
      openingAdded: prev === undefined ? value.minus(netFlow) : sum([...openingTx, ...openingCash, ...openingDeps]),
      stale,
      parts,
      missing: [...new Set(missing)],
    });
    prev = date;
  }
  return out;
}
