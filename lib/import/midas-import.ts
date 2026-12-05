import Decimal from "decimal.js";
import { and, eq, isNull, like } from "drizzle-orm";
import type { DB } from "../db/client";
import { loadLedger } from "../db/ledger";
import { cashMovements, instruments, transactions } from "../db/schema";
import { replayLedger } from "../engine/fifo";
import { audit, LedgerError } from "../ledger-write";
import { rebuildSnapshots } from "../snapshots";
import { rowKey, type MidasRow, type MidasStatement } from "./midas";

export interface Split {
  date: string;
  /** yeni adet / eski adet (10'a 1 bölünmede 10) */
  ratio: string;
}

export interface ImportReport {
  statements: number;
  from: string;
  to: string;
  trades: number;
  cash: number;
  dividends: number;
  adjustments: { date: string; amount: string }[];
  /** Zaten eklenmiş olduğu için atlanan satırlar */
  duplicates: number;
  /** Elle girilmiş, ekstreyle eşleşip düzeltilen işlemler */
  adopted: number;
  /** Ekstredeki adetle uyuşmayan pozisyonlar (ay sonu) */
  mismatches: { month: string; ticker: string; ours: string; statement: string }[];
  skipped: string[];
  splitsApplied: { ticker: string; date: string; ratio: string; trades: number }[];
  endCash: string;
  endPositions: Record<string, string>;
}

const D = (s: Decimal.Value) => new Decimal(s);
const ADJUST_MIN = D("0.50");

/**
 * Ekstrelerdeki işlemleri bir ABD hisse hesabına yazar (tek SQLite işlemi; hata olursa hiçbiri yazılmaz).
 * - Aynı satır ikinci kez eklenmez (yeni ay ekstresiyle tekrar çalıştırılabilir).
 * - Her ay sonu nakit ekstreyle karşılaştırılır; 0,50 $'dan büyük fark ve son aydaki her fark
 *   "ADJUST" olarak eklenir (gerekçesi notta). Pozisyon farkları raporlanır, düzeltilmez.
 * - Bölünmeden önceki işlemler bölünmeye göre düzeltilmiş adet/fiyatla yazılır (fiyat serisi de öyle).
 */
export function importMidas(db: DB, accountId: string, statements: MidasStatement[], splits: Record<string, Split[]> = {}, source = "midas"): ImportReport {
  if (!statements.length) throw new LedgerError("Ekstre bulunamadı");
  const rep: ImportReport = {
    statements: statements.length,
    from: statements[0].from,
    to: statements[statements.length - 1].to,
    trades: 0,
    cash: 0,
    dividends: 0,
    adjustments: [],
    duplicates: 0,
    adopted: 0,
    mismatches: [],
    skipped: statements.flatMap((s) => s.skipped.map((x) => `${s.file}: ${x}`)),
    splitsApplied: [],
    endCash: "0",
    endPositions: {},
  };

  const splitFactor = (ticker: string, date: string) => {
    let f = D(1);
    for (const s of splits[ticker] ?? []) if (s.date > date) f = f.times(s.ratio);
    return f;
  };
  const splitHits = new Map<string, number>();

  const firstDate = statements[0].from;
  db.transaction((tx) => {
    const t = tx as unknown as DB;
    const haveTx = new Set(
      t.select({ h: transactions.importHash }).from(transactions).where(eq(transactions.accountId, accountId)).all().map((r) => r.h).filter(Boolean),
    );
    const haveCash = new Set(
      t
        .select({ n: cashMovements.note })
        .from(cashMovements)
        .where(and(eq(cashMovements.accountId, accountId), like(cashMovements.note, "%[midas:%")))
        .all()
        .map((r) => r.n!.match(/\[(midas:[^\]]+)\]/)?.[1]),
    );
    const seqs = new Map<string, number>();
    const nextSeq = (date: string) => {
      if (!seqs.has(date)) {
        const rows = t.select({ s: transactions.seq }).from(transactions).where(and(eq(transactions.accountId, accountId), eq(transactions.date, date))).all();
        seqs.set(date, Math.max(0, ...rows.map((r) => r.s)));
      }
      const n = seqs.get(date)! + 1;
      seqs.set(date, n);
      return n;
    };
    const addCash = (date: string, type: "DEPOSIT" | "WITHDRAW" | "INTEREST" | "DIVIDEND" | "WITHHOLDING_TAX" | "ADJUST", amount: string, key: string, note: string, ticker?: string) => {
      if (haveCash.has(key)) {
        rep.duplicates++;
        return false;
      }
      const row = t
        .insert(cashMovements)
        .values({ accountId, date, type, amount, currency: "USD", ticker: ticker ?? null, note: `${note} [${key}]` })
        .returning()
        .get();
      audit(t, "cash_movements", row.id, "INSERT", null, row, source);
      haveCash.add(key);
      return true;
    };

    let cash = D(0);
    const pos = new Map<string, Decimal>();
    statements.forEach((st, i) => {
      const rows = [...st.rows].sort((a, b) => a.at.localeCompare(b.at) || order(a) - order(b));
      for (const r of rows) {
        const key = rowKey(r);
        if (r.kind === "TRADE") {
          const sign = r.side === "BUY" ? 1 : -1;
          pos.set(r.ticker, (pos.get(r.ticker) ?? D(0)).plus(D(r.qty).times(sign)));
          cash = cash.minus(D(r.amount).times(sign)).minus(r.fee);
          if (haveTx.has(key)) {
            rep.duplicates++;
            continue;
          }
          const f = splitFactor(r.ticker, r.date);
          if (!f.eq(1)) splitHits.set(r.ticker, (splitHits.get(r.ticker) ?? 0) + 1);
          const qty = D(r.qty).times(f);
          const price = D(r.price).div(f).toDecimalPlaces(10).toString();
          // Ekstre gelmeden elle girilmiş aynı işlem varsa yenisini ekleme: onu ekstreye göre düzelt
          const manual = t
            .select()
            .from(transactions)
            .where(and(eq(transactions.accountId, accountId), eq(transactions.date, r.date), eq(transactions.ticker, r.ticker), eq(transactions.type, r.side), isNull(transactions.importHash)))
            .all()
            .find((m) => D(m.qty).minus(qty).abs().lte("0.000001"));
          if (manual) {
            const after = t.update(transactions).set({ qty: qty.toString(), price, fee: r.fee, importHash: key }).where(eq(transactions.id, manual.id)).returning().get();
            audit(t, "transactions", manual.id, "UPDATE", manual, after, source);
            haveTx.add(key);
            rep.adopted++;
            continue;
          }
          const row = t
            .insert(transactions)
            .values({
              accountId,
              date: r.date,
              seq: nextSeq(r.date),
              ticker: r.ticker,
              type: r.side,
              qty: qty.toString(),
              price,
              fee: r.fee,
              pocketId: "P1",
              note: f.eq(1) ? "Midas ekstresi" : `Midas ekstresi (bölünme düzeltmesi ×${f.toString()}; ekstrede ${r.qty} adet)`,
              importHash: key,
            })
            .returning()
            .get();
          audit(t, "transactions", row.id, "INSERT", null, row, source);
          t.insert(instruments).values({ ticker: r.ticker, assetClass: "EQUITY", currency: "USD" }).onConflictDoNothing().run();
          haveTx.add(key);
          rep.trades++;
        } else if (r.kind === "CASH") {
          cash = r.type === "WITHDRAW" ? cash.minus(r.amount) : cash.plus(r.amount);
          if (addCash(r.date, r.type, r.amount, key, r.note)) rep.cash++;
        } else {
          cash = cash.plus(r.net);
          if (addCash(r.date, "DIVIDEND", r.gross, key, `${r.ticker} temettü (brüt)`, r.ticker)) rep.dividends++;
          if (D(r.tax).gt(0)) addCash(r.date, "WITHHOLDING_TAX", r.tax, `${key}:tax`, `${r.ticker} temettü stopajı`, r.ticker);
        }
      }

      // Ay sonu karşılaştırma
      const last = i === statements.length - 1;
      const diff = D(st.cash).minus(cash);
      if (diff.abs().gt(last ? D(0) : ADJUST_MIN.minus("0.000001"))) {
        const amt = diff.toDecimalPlaces(2);
        if (!amt.isZero()) {
          const added = addCash(st.to, "ADJUST", amt.toString(), `midas:adjust:${st.to}`, `Midas ekstresi ay sonu nakit farkı (ekstre ${st.cash} $, hesaplanan ${cash.toDecimalPlaces(2).toString()} $)`);
          if (added) rep.adjustments.push({ date: st.to, amount: amt.toString() });
        }
        cash = cash.plus(amt);
      }
      for (const tk of new Set([...pos.keys(), ...Object.keys(st.positions)])) {
        const ours = (pos.get(tk) ?? D(0)).toDecimalPlaces(9);
        const theirs = D(st.positions[tk] ?? 0);
        if (ours.minus(theirs).abs().gt("0.000001")) rep.mismatches.push({ month: st.to.slice(0, 7), ticker: tk, ours: ours.toString(), statement: theirs.toString() });
      }
    });
    rep.endCash = cash.toDecimalPlaces(2).toString();
    rep.endPositions = Object.fromEntries([...pos].filter(([, q]) => !q.isZero()).map(([k, q]) => [k, q.toString()]));

    // Fazla satış vb. tutarsızlık varsa hiçbirini yazma
    try {
      replayLedger(loadLedger(t).txs);
    } catch (e) {
      throw new LedgerError(`Ekstre işlemleri defterle uyuşmadı: ${e instanceof Error ? e.message : String(e)}`);
    }
  });

  for (const [ticker, n] of splitHits) for (const s of splits[ticker] ?? []) rep.splitsApplied.push({ ticker, date: s.date, ratio: s.ratio, trades: n });
  rebuildSnapshots(db, { from: firstDate });
  return rep;
}

/** Aynı anda: önce para girişi, sonra satış, sonra alış. */
function order(r: MidasRow) {
  if (r.kind === "CASH") return r.type === "WITHDRAW" ? 3 : 0;
  if (r.kind === "DIVIDEND") return 0;
  return r.side === "SELL" ? 1 : 2;
}
