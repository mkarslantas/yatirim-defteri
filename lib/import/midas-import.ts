import { and, eq, gte, inArray, isNotNull, isNull, like, lte, ne } from "drizzle-orm";
import type { DB } from "../db/client";
import { loadLedger } from "../db/ledger";
import { cashMovements, instruments, transactions } from "../db/schema";
import { D, Decimal, addDays, cashBalance } from "../engine";
import { replayLedger } from "../engine/fifo";
import { audit, dropLinkedCash, LedgerError } from "../ledger-write";
import { rebuildSnapshots } from "../snapshots";
import { factorAfter, splitFactor, type Split } from "../splits-ratio";
import { rowKey, type MidasRow, type MidasStatement } from "./midas";

export type { Split };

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
  /** Elle girilmiş, ekstredeki satırla eşleşen para hareketleri (ikinci kez eklenmez) */
  adoptedCash: number;
  /** Gerçek para girişi ekstreden geldiği için silinen "eksik nakit" yatırmaları */
  coversRemoved: number;
  /** Ekstredeki adetle uyuşmayan pozisyonlar (ay sonu) */
  mismatches: { month: string; ticker: string; ours: string; statement: string }[];
  /** Son ekstre günü defterdeki nakit ekstreden farklıysa (ekstrede olmayan elle girilmiş kayıt vb.) */
  cashDiff: { date: string; ledger: string; statement: string } | null;
  /** Son ekstre günü defterdeki adet ekstreden farklıysa */
  positionDiffs: { ticker: string; ledger: string; statement: string }[];
  skipped: string[];
  splitsApplied: { ticker: string; date: string; ratio: string; trades: number }[];
  endCash: string;
  endPositions: Record<string, string>;
}

const ADJUST_MIN = D("0.50");
const adjustKey = (day: string) => `midas:adjust:${day}`;
const KEY_RE = /\[(midas:[^\]]+)\]/;
type CashKind = "DEPOSIT" | "WITHDRAW" | "INTEREST" | "DIVIDEND" | "WITHHOLDING_TAX" | "ADJUST";

/** Anahtarın dakikaya yuvarlanmış hâli: Kasım 2026 biçiminde saniye yok, eski biçimde var. */
const minuteOf = (key: string) => key.replace(/@.+$/, "").replace(/#\d+$/, "").replace(/^(midas:\d{4}-\d\d-\d\dT\d\d:\d\d):[\d.]+Z/, "$1");

/** Aynı ekstrede bütünüyle aynı görünen satırlar (aynı dakikada iki eş emir) "#2", "#3" ile ayrılır. */
function keyedRows(st: MidasStatement): { row: MidasRow; key: string }[] {
  const seen = new Map<string, number>();
  return [...st.rows]
    .sort((a, b) => a.at.localeCompare(b.at) || order(a) - order(b))
    .map((row) => {
      const base = rowKey(row);
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      return { row, key: n === 1 ? base : `${base}#${n}` };
    });
}

/**
 * Defterde olan anahtarlar. Ekstre başka biçimde yeniden indirildiyse saniyeler tutmaz; aynı dakikadaki eş
 * satır, bu içe aktarmada başka bir satırla eşleşmemişse aynı satır sayılır.
 */
class KnownKeys {
  private readonly have: Set<string>;
  private readonly loose = new Map<string, string[]>();
  constructor(keys: Iterable<string>, exact: Set<string>) {
    this.have = new Set(keys);
    for (const k of this.have) if (!exact.has(k)) this.loose.set(minuteOf(k), [...(this.loose.get(minuteOf(k)) ?? []), k]);
  }
  has(key: string): boolean {
    if (this.have.has(key)) return true;
    return !!this.loose.get(minuteOf(key))?.shift();
  }
  add(key: string) {
    this.have.add(key);
  }
}

/**
 * Ekstrelerdeki işlemleri bir ABD hisse hesabına yazar (tek SQLite işlemi; hata olursa hiçbiri yazılmaz).
 * - Aynı satır ikinci kez eklenmez (yeni ay ekstresiyle tekrar çalıştırılabilir).
 * - Ekstre gelmeden elle girilmiş işlem ve para hareketleri satırlarıyla eşleştirilir; alım için
 *   uygulamanın eklediği "eksik nakit" yatırması silinir, çünkü gerçek para girişi ekstrede vardır.
 * - Her ay sonu nakit ekstreyle karşılaştırılır; 0,50 $'dan büyük fark ve son aydaki her fark
 *   "ADJUST" olarak eklenir (gerekçesi notta). Pozisyon farkları raporlanır, düzeltilmez.
 * - Bölünmeden önceki işlemler bölünmeye göre düzeltilmiş adet/fiyatla yazılır (fiyat serisi de öyle).
 * - Sonunda defterdeki nakit ve adetler son ekstreyle karşılaştırılır; fark varsa raporlanır.
 */
export function importMidas(db: DB, accountId: string, statements: MidasStatement[], splits: Record<string, Split[]> = {}, source = "midas"): ImportReport {
  if (!statements.length) throw new LedgerError("Ekstre bulunamadı");
  const lastSt = statements[statements.length - 1];
  const rep: ImportReport = {
    statements: statements.length,
    from: statements[0].from,
    to: lastSt.to,
    trades: 0,
    cash: 0,
    dividends: 0,
    adjustments: [],
    duplicates: 0,
    adopted: 0,
    adoptedCash: 0,
    coversRemoved: 0,
    mismatches: [],
    cashDiff: null,
    positionDiffs: [],
    skipped: statements.flatMap((s) => s.skipped.map((x) => `${s.file}: ${x}`)),
    splitsApplied: [],
    endCash: "0",
    endPositions: {},
  };
  /** Sembol → bölünme günü → düzeltilen işlem sayısı */
  const splitHits = new Map<string, Map<string, number>>();

  const hit = (ticker: string, date: string) => {
    for (const s of splits[ticker] ?? []) {
      if (s.date <= date || !splitFactor(s.ratio)) continue;
      const days = splitHits.get(ticker) ?? new Map<string, number>();
      splitHits.set(ticker, days.set(s.date, (days.get(s.date) ?? 0) + 1));
    }
  };

  const firstDate = statements[0].from;
  let rebuildFrom = firstDate;
  db.transaction((tx) => {
    const t = tx as unknown as DB;
    const byStatement = statements.map(keyedRows);
    const exact = new Set(byStatement.flatMap((rows) => rows.flatMap(({ key }) => [key, `${key}@${accountId}`])));
    const txHashes = t
      .select({ h: transactions.importHash })
      .from(transactions)
      .where(and(eq(transactions.accountId, accountId), isNotNull(transactions.importHash)))
      .all()
      .map((r) => r.h!);
    const haveTx = new KnownKeys(txHashes, exact);
    const keyedCash = t
      .select()
      .from(cashMovements)
      .where(and(eq(cashMovements.accountId, accountId), like(cashMovements.note, "%[midas:%")))
      .all()
      .map((r) => ({ row: r, key: r.note!.match(KEY_RE)?.[1] }));
    const haveCash = new KnownKeys(keyedCash.flatMap((r) => (r.key ? [r.key] : [])), exact);
    const adjusts = new Map(keyedCash.flatMap((r) => (r.key?.startsWith("midas:adjust:") ? [[r.key, r.row] as const] : [])));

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
    const touch = (date: string) => {
      if (date < rebuildFrom) rebuildFrom = date;
    };
    const insertCash = (date: string, type: CashKind, amount: string, key: string, note: string, ticker?: string) => {
      const row = t
        .insert(cashMovements)
        .values({ accountId, date, type, amount, currency: "USD", ticker: ticker ?? null, note: `${note} [${key}]` })
        .returning()
        .get();
      audit(t, "cash_movements", row.id, "INSERT", null, row, source);
      haveCash.add(key);
    };
    /** Aynı para hareketi ekstreden önce elle girilmişse (±1 gün, aynı tutar) onu bu satıra bağlar. */
    const adoptCash = (date: string, type: CashKind, amount: string, key: string, ticker?: string) => {
      const types = type === "DEPOSIT" ? (["DEPOSIT", "TRANSFER_IN"] as const) : type === "WITHDRAW" ? (["WITHDRAW", "TRANSFER_OUT"] as const) : [type];
      const manual = t
        .select()
        .from(cashMovements)
        .where(
          and(
            eq(cashMovements.accountId, accountId),
            inArray(cashMovements.type, [...types]),
            isNull(cashMovements.linkedTxId),
            gte(cashMovements.date, addDays(date, -1)),
            lte(cashMovements.date, addDays(date, 1)),
          ),
        )
        .all()
        .filter((m) => !m.note?.includes("[midas:") && D(m.amount).eq(amount) && (!m.ticker || !ticker || m.ticker === ticker))
        .sort((a, b) => Number(b.date === date) - Number(a.date === date))[0];
      if (!manual) return false;
      const after = t.update(cashMovements).set({ note: `${manual.note ?? ""} [${key}]`.trim(), ticker: manual.ticker ?? ticker ?? null }).where(eq(cashMovements.id, manual.id)).returning().get();
      audit(t, "cash_movements", manual.id, "UPDATE", manual, after, source);
      haveCash.add(key);
      rep.adoptedCash++;
      return true;
    };
    const addCash = (date: string, type: CashKind, amount: string, key: string, note: string, ticker?: string) => {
      if (haveCash.has(key)) {
        rep.duplicates++;
        return false;
      }
      if (adoptCash(date, type, amount, key, ticker)) return false;
      insertCash(date, type, amount, key, note, ticker);
      return true;
    };
    const dropCover = (txId: number) => {
      for (const c of t.select().from(cashMovements).where(eq(cashMovements.linkedTxId, txId)).all()) touch(c.date);
      rep.coversRemoved += dropLinkedCash(t, txId, source);
    };

    // Önceki sürümde ekstreyle eşleşmiş ama "eksik nakit" yatırması defterde kalmış alımlar
    for (const r of t
      .selectDistinct({ id: transactions.id })
      .from(cashMovements)
      .innerJoin(transactions, eq(transactions.id, cashMovements.linkedTxId))
      .where(and(eq(cashMovements.accountId, accountId), isNotNull(transactions.importHash)))
      .all())
      dropCover(r.id);

    // Ay ortasında indirilmiş kısmi ekstrenin yerine tam ayınki geldiyse eski ay sonu düzeltmesi düşer
    const ends = new Set(statements.map((s) => adjustKey(s.to)));
    for (const [key, row] of adjusts) {
      if (ends.has(key) || !statements.some((s) => row.date >= s.from && row.date <= s.to)) continue;
      t.delete(cashMovements).where(eq(cashMovements.id, row.id)).run();
      audit(t, "cash_movements", row.id, "DELETE", row, null, source);
      adjusts.delete(key);
    }

    let cash = D(0);
    /** Bugünkü (bütün bölünmeler uygulanmış) adetler */
    const pos = new Map<string, Decimal>();
    statements.forEach((st, i) => {
      for (const { row: r, key } of byStatement[i]) {
        if (r.kind === "TRADE") {
          const sign = r.side === "BUY" ? 1 : -1;
          const f = factorAfter(splits[r.ticker], r.date);
          pos.set(r.ticker, (pos.get(r.ticker) ?? D(0)).plus(D(r.qty).times(f).times(sign)));
          cash = cash.minus(D(r.amount).times(sign)).minus(r.fee);
          if (haveTx.has(key) || haveTx.has(`${key}@${accountId}`)) {
            rep.duplicates++;
            continue;
          }
          // Anahtar bütün defterde tektir: başka bir hesapta aynı satır varsa hesap adıyla ayrılır
          const taken = t.select({ id: transactions.id }).from(transactions).where(and(eq(transactions.importHash, key), ne(transactions.accountId, accountId))).get();
          const hash = taken ? `${key}@${accountId}` : key;
          const qty = f.eq(1) ? D(r.qty) : D(r.qty).times(f).toDecimalPlaces(10);
          const price = D(r.price).div(f).toDecimalPlaces(10);
          // Ekstre gelmeden elle girilmiş aynı işlem varsa yenisini ekleme: onu ekstreye göre düzelt
          const manual = findManual(t, accountId, r, qty, price);
          if (manual) {
            const after = t
              .update(transactions)
              .set({ date: r.date, seq: manual.date === r.date ? manual.seq : nextSeq(r.date), qty: qty.toString(), price: price.toString(), fee: r.fee, importHash: hash })
              .where(eq(transactions.id, manual.id))
              .returning()
              .get();
            audit(t, "transactions", manual.id, "UPDATE", manual, after, source);
            touch(manual.date);
            dropCover(manual.id);
            haveTx.add(hash);
            hit(r.ticker, r.date);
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
              price: price.toString(),
              fee: r.fee,
              pocketId: "P1",
              note: f.eq(1) ? "Midas ekstresi" : `Midas ekstresi (bölünme düzeltmesi ×${f.toDecimalPlaces(6).toString()}; ekstrede ${r.qty} adet)`,
              importHash: hash,
            })
            .returning()
            .get();
          audit(t, "transactions", row.id, "INSERT", null, row, source);
          t.insert(instruments).values({ ticker: r.ticker, assetClass: "EQUITY", currency: "USD" }).onConflictDoNothing().run();
          haveTx.add(hash);
          hit(r.ticker, r.date);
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

      // Ay sonu karşılaştırma. Daha önce yazılmış düzeltme defterde durur: hesaba katılır, yeniden eklenmez.
      const last = i === statements.length - 1;
      const old = adjusts.get(adjustKey(st.to));
      if (old) cash = cash.plus(old.amount);
      const diff = D(st.cash).minus(cash).toDecimalPlaces(2);
      if (!diff.isZero() && (old || last || diff.abs().gte(ADJUST_MIN))) {
        const amount = diff.plus(old?.amount ?? 0);
        const note = `Midas ekstresi ay sonu nakit farkı (ekstre ${st.cash} $, hesaplanan ${cash.minus(old?.amount ?? 0).toDecimalPlaces(2).toString()} $)`;
        if (!old) insertCash(st.to, "ADJUST", amount.toString(), adjustKey(st.to), note);
        else if (amount.isZero()) {
          t.delete(cashMovements).where(eq(cashMovements.id, old.id)).run();
          audit(t, "cash_movements", old.id, "DELETE", old, null, source);
        } else {
          const after = t.update(cashMovements).set({ amount: amount.toString(), note: `${note} [${adjustKey(st.to)}]` }).where(eq(cashMovements.id, old.id)).returning().get();
          audit(t, "cash_movements", old.id, "UPDATE", old, after, source);
        }
        rep.adjustments.push({ date: st.to, amount: diff.toString() });
        cash = cash.plus(diff);
      }
      for (const tk of new Set([...pos.keys(), ...Object.keys(st.positions)])) {
        const ours = (pos.get(tk) ?? D(0)).div(factorAfter(splits[tk], st.to)).toDecimalPlaces(9);
        const theirs = D(st.positions[tk] ?? 0);
        if (ours.minus(theirs).abs().gt("0.000001")) rep.mismatches.push({ month: st.to.slice(0, 7), ticker: tk, ours: ours.toString(), statement: theirs.toString() });
      }
    });
    rep.endCash = cash.toDecimalPlaces(2).toString();
    rep.endPositions = Object.fromEntries([...pos].filter(([, q]) => !q.isZero()).map(([k, q]) => [k, q.toString()]));

    // Fazla satış vb. tutarsızlık varsa hiçbirini yazma
    const ledger = loadLedger(t);
    try {
      replayLedger(ledger.txs);
    } catch (e) {
      throw new LedgerError(`Ekstre işlemleri defterle uyuşmadı: ${e instanceof Error ? e.message : String(e)}`);
    }

    // Defterin kendisi son ekstreyle tutuyor mu (ekstrede olmayan elle girilmiş kayıt kaldıysa tutmaz)
    const have = cashBalance(accountId, ledger.txs, ledger.cash, lastSt.to).toDecimalPlaces(2);
    if (!have.eq(D(lastSt.cash).toDecimalPlaces(2))) rep.cashDiff = { date: lastSt.to, ledger: have.toString(), statement: D(lastSt.cash).toString() };
    const held = new Map<string, Decimal>();
    for (const x of ledger.txs)
      if (x.accountId === accountId && x.date <= lastSt.to) held.set(x.ticker, (held.get(x.ticker) ?? D(0)).plus(D(x.qty).times(x.type === "SELL" ? -1 : 1)));
    for (const tk of new Set([...held.keys(), ...Object.keys(lastSt.positions)])) {
      const ours = (held.get(tk) ?? D(0)).div(factorAfter(splits[tk], lastSt.to)).toDecimalPlaces(9);
      const theirs = D(lastSt.positions[tk] ?? 0);
      if (ours.minus(theirs).abs().gt("0.00001")) rep.positionDiffs.push({ ticker: tk, ledger: ours.toString(), statement: theirs.toString() });
    }
  });

  for (const [ticker, days] of splitHits) for (const s of splits[ticker]) if (days.has(s.date)) rep.splitsApplied.push({ ticker, date: s.date, ratio: s.ratio, trades: days.get(s.date)! });
  rebuildSnapshots(db, { from: rebuildFrom });
  return rep;
}

/**
 * Satırın elle girilmiş karşılığı: aynı sembol ve yön, ±1 gün (İstanbul gece yarısından sonraki emir ABD'de önceki
 * gündür). Adet aynı ya da yuvarlanarak yazılmış olabilir (adet %0,5, fiyat %2 içinde).
 */
function findManual(t: DB, accountId: string, r: Extract<MidasRow, { kind: "TRADE" }>, qty: Decimal, price: Decimal) {
  const near = (a: Decimal.Value, b: Decimal, rel: Decimal.Value) => D(a).minus(b).abs().lte(b.abs().times(rel));
  return t
    .select()
    .from(transactions)
    .where(
      and(
        eq(transactions.accountId, accountId),
        eq(transactions.ticker, r.ticker),
        eq(transactions.type, r.side),
        isNull(transactions.importHash),
        gte(transactions.date, addDays(r.date, -1)),
        lte(transactions.date, addDays(r.date, 1)),
      ),
    )
    .all()
    .map((m) => ({ m, exact: D(m.qty).minus(qty).abs().lte("0.000001"), day: m.date === r.date }))
    .filter((x) => x.exact || (near(x.m.qty, qty, "0.005") && near(x.m.price, price, "0.02")))
    .sort((a, b) => Number(b.exact) - Number(a.exact) || Number(b.day) - Number(a.day))[0]?.m;
}

/** Aynı anda: önce para girişi, sonra satış, sonra alış. */
function order(r: MidasRow) {
  if (r.kind === "CASH") return r.type === "WITHDRAW" ? 3 : 0;
  if (r.kind === "DIVIDEND") return 0;
  return r.side === "SELL" ? 1 : 2;
}
