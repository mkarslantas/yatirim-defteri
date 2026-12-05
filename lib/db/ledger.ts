import { asc } from "drizzle-orm";
import type { CashInput, ShareInput, TxInput } from "../engine/types";
import type { DB } from "./client";
import { memo } from "./memo";
import { accountOwners, cashMovements, transactions } from "./schema";

/** Veritabanındaki defteri motor girdilerine çevirir. */
export function loadLedger(db: DB): { txs: TxInput[]; cash: CashInput[]; shares: ShareInput[] } {
  // Diziler kopyalanır: çağıran sıralasa ya da eklese bile saklanan defter bozulmaz
  const l = memo(db, "ledger", () => readLedger(db));
  return { txs: [...l.txs], cash: [...l.cash], shares: [...l.shares] };
}

function readLedger(db: DB): { txs: TxInput[]; cash: CashInput[]; shares: ShareInput[] } {
  const txs = db
    .select()
    .from(transactions)
    .orderBy(asc(transactions.date), asc(transactions.seq), asc(transactions.id))
    .all()
    .map<TxInput>((t) => ({
      id: t.id,
      accountId: t.accountId,
      date: t.date,
      seq: t.seq,
      ticker: t.ticker,
      type: t.type,
      qty: t.qty,
      price: t.price,
      fee: t.fee,
      pocketId: t.pocketId,
    }));
  const cash = db
    .select()
    .from(cashMovements)
    .all()
    .map<CashInput>((c) => ({
      id: c.id,
      accountId: c.accountId,
      date: c.date,
      seq: c.seq,
      type: c.type,
      amount: c.amount,
      currency: c.currency,
      transferGroupId: c.transferGroupId,
    }));
  const shares = db
    .select()
    .from(accountOwners)
    .all()
    .map<ShareInput>((s) => ({ accountId: s.accountId, ownerId: s.ownerId, shareBp: s.shareBp, effectiveFrom: s.effectiveFrom }));
  return { txs, cash, shares };
}
