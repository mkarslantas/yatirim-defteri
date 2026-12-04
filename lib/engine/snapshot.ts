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

export interface AccountSnapshotRow {
  date: string;
  accountId: string;
  currency: Currency;
  value: Decimal;
  cash: Decimal;
  netFlow: Decimal;
  openingAdded: Decimal;
  stale: boolean;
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

    const equity = sum([...ledger.positions.values()].map((p) => p.qty.times(priceOf(p.ticker))));
    const depositValue = sum(deps.map((d) => depositOn(d, date).value));
    const cashBal = cashBalance(account.id, txs, cash, date).plus(depositCashOn(deps, account.id, date));

    const netFlow = sum(cash.filter((c) => EXTERNAL_FLOW_TYPES.has(c.type) && inWindow(c.date, prev, date)).map(signedCash));
    const openingTx = txs
      .filter((t) => t.type === "OPEN" && inWindow(t.date, prev, date))
      .map((t) => D(t.qty).times(mode === "close" ? priceOf(t.ticker) : t.price));
    const openingCash = cash.filter((c) => c.type === "OPENING_BALANCE" && inWindow(c.date, prev, date)).map(signedCash);
    const openingDeps = deps.filter((d) => d.isOpening && inWindow(d.startDate, prev, date)).map((d) => D(d.principal));

    out.push({
      date,
      accountId: account.id,
      currency: account.currency,
      value: equity.plus(depositValue).plus(cashBal),
      cash: cashBal,
      netFlow,
      openingAdded: sum([...openingTx, ...openingCash, ...openingDeps]),
      stale,
      missing: [...new Set(missing)],
    });
    prev = date;
  }
  return out;
}
