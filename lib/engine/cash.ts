import { D, Decimal, ZERO } from "./decimal";
import { sortLedger } from "./fifo";
import type { CashInput, CashType, TxInput } from "./types";

/** Nakit hareketinin hesap nakdine işareti. ADJUST tutarı kendisi işaretlidir. */
const SIGN: Record<CashType, 1 | -1> = {
  DEPOSIT: 1,
  WITHDRAW: -1,
  ADJUST: 1,
  TRANSFER_IN: 1,
  TRANSFER_OUT: -1,
  DIVIDEND: 1,
  WITHHOLDING_TAX: -1,
  FEE: -1,
  INTEREST: 1,
  OPENING_BALANCE: 1,
};

export const signedCash = (c: CashInput): Decimal => D(c.amount).times(SIGN[c.type]);

/**
 * Dış akış sayılan hareketler (§4.4). Temettü, faiz, stopaj ve ücret getirinin parçasıdır;
 * OPENING_BALANCE ise "açılış eklenen" sayılır (dış akış değil, kâr da değil).
 * ADJUST dış akıştır: düzeltme kâr gibi görünmemeli (konsey kararı).
 */
export const EXTERNAL_FLOW_TYPES: ReadonlySet<CashType> = new Set([
  "DEPOSIT",
  "WITHDRAW",
  "ADJUST",
  "TRANSFER_IN",
  "TRANSFER_OUT",
]);

/** İşlemin nakde etkisi (§4.2). OPEN nakde dokunmaz. */
export function txCashEffect(tx: TxInput): Decimal {
  const gross = D(tx.qty).times(tx.price);
  const fee = D(tx.fee ?? 0);
  if (tx.type === "BUY") return gross.plus(fee).neg();
  if (tx.type === "SELL") return gross.minus(fee);
  return ZERO;
}

export interface CashPoint {
  date: string;
  balance: Decimal;
}

/**
 * Hesap nakdini tarih sırasıyla oynatır. Gün içinde önce nakit hareketleri,
 * sonra işlemler kendi sıralarıyla işlenir. Sonuç: her hareketten sonraki bakiye.
 */
export function cashTimeline(accountId: string, txs: TxInput[], cash: CashInput[]): CashPoint[] {
  type Ev = { date: string; seq: number; amt: Decimal };
  const evs: Ev[] = [
    ...cash
      .filter((c) => c.accountId === accountId)
      .map((c) => ({ date: c.date, seq: -1_000_000 + (c.seq ?? 0), amt: signedCash(c) })),
    ...txs.filter((t) => t.accountId === accountId).map((t) => ({ date: t.date, seq: t.seq, amt: txCashEffect(t) })),
  ];
  let bal = ZERO;
  return sortLedger(evs).map((e) => {
    bal = bal.plus(e.amt);
    return { date: e.date, balance: bal };
  });
}

/** Belirli tarihe kadar (dahil) hesap nakdi. */
export function cashBalance(accountId: string, txs: TxInput[], cash: CashInput[], asOf?: string): Decimal {
  const pts = cashTimeline(accountId, txs, cash).filter((p) => !asOf || p.date <= asOf);
  return pts.length ? pts[pts.length - 1].balance : ZERO;
}

/** Hesap hedef bakiyeye çekmek için gereken ADJUST tutarı (§4.2 "nakdi düzelt"). */
export function adjustmentToTarget(current: Decimal.Value, target: Decimal.Value): Decimal {
  return D(target).minus(current);
}
