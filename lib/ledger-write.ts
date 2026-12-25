import { and, asc, desc, eq, lte, max } from "drizzle-orm";
import { z } from "zod";
import type { DB } from "./db/client";
import { loadLedger } from "./db/ledger";
import { accounts, auditLog, cashMovements, fundPrices, instruments, transactions } from "./db/schema";
import { D, Decimal, TR_TZ, addDays, cashBalance, depositCashOn, replayLedger, txCashEffect, type CashInput, type TxInput } from "./engine";
import { parseTrNumber } from "./number-input";
import { loadDeposits, rebuildSnapshots } from "./snapshots";

/** Okunamayan sayıda Türkçe ileti verir (z.union dalları kullanıcıya "Invalid input" gösterir). */
const toDecimal = (v: string | number, ctx: z.RefinementCtx): string => {
  if (typeof v === "number") {
    if (Number.isFinite(v) && v >= 0) return D(v).toFixed();
  } else {
    const n = parseTrNumber(v);
    if (n !== null) return n;
  }
  ctx.addIssue({ code: "custom", message: "Sayı girin (ör. 12,5)" });
  return z.NEVER;
};
/** tr-TR: "1.234,56" → 1234.56 · "250.000" → 250000 (binlik) · "0.125", "1.912345" ya da "12.5" → ondalık nokta */
export const decimal = z.string().transform(toDecimal);
/** Form metni tr-TR okunur; hesaplanmış JS sayısı olduğu gibi alınır (1.867 → 1,867; binlik sanılmaz). */
export const plainDecimal = z.union([z.number(), z.string()]).transform(toDecimal);
/** Boş bırakılabilen sayı alanı */
export const optionalDecimal = z
  .union([z.number(), z.string()])
  .optional()
  .transform((v, ctx) => (v === undefined || String(v).trim() === "" ? undefined : toDecimal(v, ctx)));
export const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih YYYY-AA-GG olmalı")
  // Yıl yazım hatası (ör. 0004) bütün fiyat geçmişini çekmeye yol açmasın
  .refine((d) => d >= "1990-01-01" && d <= "2100-12-31", "Tarih geçersiz: yıl 1990 ile 2100 arasında olmalı");

export const istanbulToday = () => new Date().toLocaleDateString("sv-SE", { timeZone: TR_TZ });

/**
 * Olmuş bir kaydın tarihi: gelecekte olamaz (yıl ya da ay yanlış yazılınca kayıt aylarca görünmez kalıyordu).
 * Saat dilimi farkı için bir gün pay vardır. Vade gibi ileri tarihler `date` kullanır.
 */
export const pastDate = date.refine((d) => d <= addDays(istanbulToday(), 1), "Tarih gelecekte olamaz");

export const txSchema = z.object({
  accountId: z.string().min(1),
  date: pastDate,
  ticker: z
    .string()
    .trim()
    .min(1, "Sembol girin")
    .transform((v) => v.toUpperCase()),
  type: z.enum(["OPEN", "BUY", "SELL"]),
  qty: plainDecimal.refine((v) => Number(v) > 0, "Adet sıfırdan büyük olmalı"),
  price: plainDecimal,
  fee: plainDecimal.default("0"),
  pocketId: z.string().default("P1"),
  note: z.string().trim().max(500).optional().transform((v) => v || null),
  /** Nakit yetmiyorsa eksik tutarı para yatırma olarak kaydet (§4.2, varsayılan açık) */
  coverShortfall: z.boolean().default(true),
});
export type TxForm = z.input<typeof txSchema>;

export const cashSchema = z
  .object({
    accountId: z.string().min(1),
    date: pastDate,
    type: z.enum(["DEPOSIT", "WITHDRAW", "ADJUST", "DIVIDEND", "WITHHOLDING_TAX", "FEE", "INTEREST", "OPENING_BALANCE"]),
    amount: plainDecimal,
    /** ADJUST için: tutar değil, hedef bakiye girilir ("güncel bakiyeyi düzelt") */
    targetBalance: z.boolean().default(false),
    ticker: z.string().trim().optional().transform((v) => (v ? v.toUpperCase() : null)),
    note: z.string().trim().max(500).optional().transform((v) => v || null),
  })
  .refine((c) => c.type !== "ADJUST" || !!c.note, { message: "Düzeltme için gerekçe yazın", path: ["note"] });
export type CashForm = z.input<typeof cashSchema>;

export class LedgerError extends Error {
  name = "LedgerError";
}

export const audit = (db: DB, table: string, rowId: string | number, action: "INSERT" | "UPDATE" | "DELETE", before: unknown, after: unknown, source: string) =>
  db
    .insert(auditLog)
    .values({
      tableName: table,
      rowId: String(rowId),
      action,
      beforeJson: before ? JSON.stringify(before) : null,
      afterJson: after ? JSON.stringify(after) : null,
      source,
    })
    .run();

function nextSeq(db: DB, accountId: string, day: string): number {
  const m = db
    .select({ m: max(transactions.seq) })
    .from(transactions)
    .where(and(eq(transactions.accountId, accountId), eq(transactions.date, day)))
    .get()?.m;
  return (m ?? 0) + 1;
}

const isBesUnit = (ticker: string) => ticker.startsWith("BES:");

function ensureInstrument(t: DB, ticker: string, currency: "USD" | "TRY") {
  const assetClass = ticker.startsWith("XAU_") ? "GOLD" : ticker.startsWith("TEFAS:") || isBesUnit(ticker) ? "FUND" : ticker.endsWith("-USD") ? "CRYPTO" : "EQUITY";
  t.insert(instruments).values({ ticker, assetClass, currency }).onConflictDoNothing().run();
}

/** Hesabın o günkü serbest nakdi: hareketler ve işlemler, mevduata bağlı para hariç. */
export function freeCash(accountId: string, day: string, ledger: { txs: TxInput[]; cash: CashInput[] }, deposits: ReturnType<typeof loadDeposits>): Decimal {
  return cashBalance(accountId, ledger.txs, ledger.cash, day).plus(depositCashOn(deposits, accountId, day));
}

export const freeCashOn = (db: DB, accountId: string, day: string): Decimal => freeCash(accountId, day, loadLedger(db), loadDeposits(db));

/** Eksik nakit: eksi bakiyenin yukarı yuvarlanmış karşılığı, yoksa 0. */
const shortOf = (free: Decimal) => (free.lt(0) ? free.neg().toDecimalPlaces(2, 0) : D(0));

const coverNote = (ticker: string) => `${ticker} alımı için eksik nakit`;

function insertCover(t: DB, acc: { id: string; currency: "USD" | "TRY" }, tx: { id: number; date: string; ticker: string }, amount: Decimal, source: string) {
  const row = t
    .insert(cashMovements)
    .values({ accountId: acc.id, date: tx.date, seq: 0, type: "DEPOSIT", amount: amount.toString(), currency: acc.currency, note: coverNote(tx.ticker), linkedTxId: tx.id })
    .returning()
    .get();
  audit(t, "cash_movements", row.id, "INSERT", null, row, source);
}

const linkedCash = (t: DB, txId: number) => t.select().from(cashMovements).where(eq(cashMovements.linkedTxId, txId)).all();

function dropCash(t: DB, row: typeof cashMovements.$inferSelect, source: string) {
  t.delete(cashMovements).where(eq(cashMovements.id, row.id)).run();
  audit(t, "cash_movements", row.id, "DELETE", row, null, source);
}

/** İşlemin doğurduğu nakit hareketlerini (eksik nakit yatırması, BES katkısı) siler. Döner: silinen sayısı. */
export function dropLinkedCash(t: DB, txId: number, source: string): number {
  const rows = linkedCash(t, txId);
  for (const r of rows) dropCash(t, r, source);
  return rows.length;
}

/**
 * İşlem ekler (§9.2). Kayıttan önce tüm defter yeniden oynatılır: fazla satış reddedilir.
 * Nakit yetmezse eksik tutar (isteğe bağlı) aynı gün para yatırma olarak kaydedilir ve işleme bağlanır.
 * Değer kayıtları işlem tarihinden itibaren yeniden hesaplanır.
 */
export function addTransaction(db: DB, form: TxForm, source = "form") {
  const f = txSchema.parse(form);
  const acc = db.select().from(accounts).where(eq(accounts.id, f.accountId)).get();
  if (!acc) throw new LedgerError("Hesap bulunamadı");

  const result = db.transaction((tx) => {
    const t = tx as unknown as DB;
    const ledger = loadLedger(t);
    const seq = nextSeq(t, f.accountId, f.date);
    const candidate: TxInput = { ...f, seq, fee: f.fee };
    try {
      replayLedger([...ledger.txs, candidate]);
    } catch (e) {
      throw new LedgerError(e instanceof Error ? e.message : String(e));
    }

    const shortfall = f.type === "BUY" ? shortOf(freeCash(f.accountId, f.date, { ...ledger, txs: [...ledger.txs, candidate] }, loadDeposits(t))) : D(0);
    if (shortfall.gt(0) && !f.coverShortfall)
      throw new LedgerError(`Nakit yetersiz: ${shortfall.toFixed(2)} ${acc.currency} eksik`);

    const row = t
      .insert(transactions)
      .values({ accountId: f.accountId, date: f.date, seq, ticker: f.ticker, type: f.type, qty: f.qty, price: f.price, fee: f.fee, pocketId: f.pocketId, note: f.note })
      .returning()
      .get();
    audit(t, "transactions", row.id, "INSERT", null, row, source);
    if (shortfall.gt(0)) insertCover(t, acc, row, shortfall, source);
    ensureInstrument(t, f.ticker, acc.currency);
    return { id: row.id, shortfall: shortfall.toString(), cashEffect: txCashEffect(candidate).toString(), qty: f.qty, price: f.price, currency: acc.currency };
  });
  rebuildSnapshots(db, { from: f.date });
  return result;
}

/** Nakit hareketi ekler (§9.3). ADJUST hedef bakiye modunda farkı kendisi hesaplar (hedef: mevduat dışındaki nakit). */
export function addCash(db: DB, form: CashForm, source = "form") {
  const f = cashSchema.parse(form);
  const acc = db.select().from(accounts).where(eq(accounts.id, f.accountId)).get();
  if (!acc) throw new LedgerError("Hesap bulunamadı");
  const result = db.transaction((tx) => {
    const t = tx as unknown as DB;
    let amount = D(f.amount);
    if (f.type === "ADJUST" && f.targetBalance) {
      amount = D(f.amount).minus(freeCashOn(t, f.accountId, f.date));
      if (amount.isZero()) throw new LedgerError("Bakiye zaten bu tutarda");
    }
    const row = t
      .insert(cashMovements)
      .values({ accountId: f.accountId, date: f.date, seq: 0, type: f.type, amount: amount.toString(), currency: acc.currency, ticker: f.ticker, note: f.note })
      .returning()
      .get();
    audit(t, "cash_movements", row.id, "INSERT", null, row, source);
    return row;
  });
  rebuildSnapshots(db, { from: f.date });
  return result;
}

/** İşlemi defterden çıkarır; kalan defter tutarsız olacaksa (sonraki satış) reddeder. */
function removeTx(t: DB, row: typeof transactions.$inferSelect, source: string) {
  try {
    replayLedger(loadLedger(t).txs.filter((x) => x.id !== row.id));
  } catch (e) {
    throw new LedgerError(`Silinemez: ${e instanceof Error ? e.message : e}`);
  }
  t.delete(transactions).where(eq(transactions.id, row.id)).run();
  audit(t, "transactions", row.id, "DELETE", row, null, source);
}

/**
 * İşlem siler; silme sonrası defter tutarsız olacaksa (sonraki satış) reddeder. Alım için eklenmiş
 * "eksik nakit" yatırması ve BES katkısının nakit bacağı da silinir: alım yoksa parası da yatmamıştır.
 */
export function deleteTransaction(db: DB, id: number, source = "form") {
  const from = db.transaction((tx) => {
    const t = tx as unknown as DB;
    const row = t.select().from(transactions).where(eq(transactions.id, id)).get();
    if (!row) throw new LedgerError("İşlem bulunamadı");
    const dates = [row.date, ...linkedCash(t, id).map((c) => c.date)];
    removeTx(t, row, source);
    dropLinkedCash(t, id, source);
    return dates.sort()[0];
  });
  rebuildSnapshots(db, { from });
}

/**
 * Nakit hareketi siler. Transferin iki bacağı birlikte silinir (tek bacak kalırsa toplam yanlış olur);
 * BES katkısında alınan birimler de silinir.
 */
export function deleteCash(db: DB, id: number, source = "form") {
  const from = db.transaction((tx) => {
    const t = tx as unknown as DB;
    const row = t.select().from(cashMovements).where(eq(cashMovements.id, id)).get();
    if (!row) throw new LedgerError("Hareket bulunamadı");
    const rows = row.transferGroupId ? t.select().from(cashMovements).where(eq(cashMovements.transferGroupId, row.transferGroupId)).all() : [row];
    const dates = rows.map((r) => r.date);
    for (const r of rows) dropCash(t, r, source);
    const unit = row.linkedTxId ? t.select().from(transactions).where(eq(transactions.id, row.linkedTxId)).get() : undefined;
    if (unit && isBesUnit(unit.ticker)) {
      dates.push(unit.date);
      removeTx(t, unit, source);
    }
    return dates.sort()[0];
  });
  rebuildSnapshots(db, { from });
}

// ---------------------------------------------------------------- Düzenleme

export const txEditSchema = txSchema.pick({ date: true, ticker: true, type: true, qty: true, price: true, fee: true, note: true });
export type TxEditForm = z.input<typeof txEditSchema>;

/**
 * İşlemi düzenler. Defter yeni hâliyle yeniden oynatılır (eldekinden fazla satış reddedilir);
 * değer kayıtları eski ve yeni tarihin erkeninden yeniden hesaplanır. İçe aktarma izi korunur.
 */
export function updateTransaction(db: DB, id: number, form: TxEditForm, source = "form") {
  const f = txEditSchema.parse(form);
  const from = db.transaction((tx) => {
    const t = tx as unknown as DB;
    const row = t.select().from(transactions).where(eq(transactions.id, id)).get();
    if (!row) throw new LedgerError("İşlem bulunamadı");
    if ((isBesUnit(row.ticker) || isBesUnit(f.ticker)) && (f.ticker !== row.ticker || f.type !== row.type))
      throw new LedgerError("BES kaydının türü ve birimi değiştirilemez; silip yeniden girin");
    const l = loadLedger(t);
    const seq = f.date === row.date ? row.seq : nextSeq(t, row.accountId, f.date);
    const txs = l.txs.map((x) => (x.id === id ? { ...x, ...f, seq } : x));
    try {
      replayLedger(txs);
    } catch (e) {
      throw new LedgerError(e instanceof Error ? e.message : String(e));
    }
    const after = t
      .update(transactions)
      .set({ date: f.date, seq, ticker: f.ticker, type: f.type, qty: f.qty, price: f.price, fee: f.fee, note: f.note })
      .where(eq(transactions.id, id))
      .returning()
      .get();
    audit(t, "transactions", id, "UPDATE", row, after, source);
    const acc = t.select().from(accounts).where(eq(accounts.id, row.accountId)).get()!;
    ensureInstrument(t, f.ticker, acc.currency);
    const linked = linkedCash(t, id);
    syncLinkedCash(t, acc, after, linked, { before: l, txs }, source);
    return [row.date, f.date, ...linked.map((c) => c.date)].sort()[0];
  });
  rebuildSnapshots(db, { from });
}

/**
 * Düzenlenen işlemin nakit bacağını günceller: BES katkısında tutar ve tarih, alımda "eksik nakit"
 * yatırması yeniden hesaplanır (gerek kalmadıysa silinir). Elle girilmiş bir alım düzenlenince nakit
 * eksiye düşüyorsa eksik tutar, ilk kayıttaki gibi para yatırma olarak eklenir.
 */
function syncLinkedCash(
  t: DB,
  acc: { id: string; currency: "USD" | "TRY" },
  tx: typeof transactions.$inferSelect,
  linked: (typeof cashMovements.$inferSelect)[],
  ledger: { before: { txs: TxInput[]; cash: CashInput[] }; txs: TxInput[] },
  source: string,
) {
  const [first, ...extra] = linked;
  const change = (set: Partial<typeof cashMovements.$inferInsert>) => {
    const after = t.update(cashMovements).set(set).where(eq(cashMovements.id, first.id)).returning().get();
    audit(t, "cash_movements", first.id, "UPDATE", first, after, source);
  };
  if (isBesUnit(tx.ticker)) {
    if (!first) return;
    const amount = D(tx.qty).times(tx.price);
    // Yalnız not ya da tarih değiştiyse katkı tutarı kuruşu kuruşuna aynı kalsın
    change({ date: tx.date, amount: amount.minus(first.amount).abs().lt("0.005") ? first.amount : amount.toDecimalPlaces(10).toString() });
    return;
  }
  const deposits = loadDeposits(t);
  const ids = new Set(linked.map((c) => c.id));
  const cash = ledger.before.cash.filter((c) => !ids.has(Number(c.id)));
  const short = tx.type === "BUY" ? shortOf(freeCash(acc.id, tx.date, { txs: ledger.txs, cash }, deposits)) : D(0);
  for (const r of extra) dropCash(t, r, source);
  if (first) {
    if (short.isZero()) dropCash(t, first, source);
    else if (!short.eq(first.amount) || first.date !== tx.date || first.note !== coverNote(tx.ticker)) change({ date: tx.date, amount: short.toString(), note: coverNote(tx.ticker) });
  } else if (short.gt(0) && !tx.importHash && freeCash(acc.id, tx.date, ledger.before, deposits).gte(0)) {
    insertCover(t, acc, tx, short, source);
  }
}

export const cashEditSchema = z
  .object({
    date: pastDate,
    type: z.enum(["DEPOSIT", "WITHDRAW", "ADJUST", "DIVIDEND", "WITHHOLDING_TAX", "FEE", "INTEREST", "OPENING_BALANCE"]),
    amount: z.string().trim().min(1, "Tutar girin"),
    ticker: z.string().trim().optional().transform((v) => (v ? v.toUpperCase() : null)),
    note: z.string().trim().max(500).optional().transform((v) => v || null),
  })
  .transform((c, ctx) => {
    const neg = c.amount.startsWith("-");
    const parsed = plainDecimal.safeParse(neg ? c.amount.slice(1) : c.amount);
    if (!parsed.success) {
      ctx.addIssue({ code: "custom", message: "Tutar okunamadı" });
      return z.NEVER;
    }
    if (neg && c.type !== "ADJUST") {
      ctx.addIssue({ code: "custom", message: "Eksi tutar yalnız düzeltmede olur" });
      return z.NEVER;
    }
    if (c.type === "ADJUST" && !c.note) {
      ctx.addIssue({ code: "custom", message: "Düzeltme için gerekçe yazın" });
      return z.NEVER;
    }
    return { ...c, amount: neg ? `-${parsed.data}` : parsed.data };
  });
export type CashEditForm = z.input<typeof cashEditSchema>;

export function updateCash(db: DB, id: number, form: CashEditForm, source = "form") {
  const f = cashEditSchema.parse(form);
  const from = db.transaction((tx) => {
    const t = tx as unknown as DB;
    const row = t.select().from(cashMovements).where(eq(cashMovements.id, id)).get();
    if (!row) throw new LedgerError("Hareket bulunamadı");
    if (row.transferGroupId) throw new LedgerError("Transferler buradan düzenlenmez; silip (iki bacağı birlikte silinir) yeniden girin");
    // Ekstre anahtarı notta durur: silinirse aynı satır sonraki içe aktarmada ikinci kez eklenir
    const key = row.note?.match(/\[midas:[^\]]+\]/)?.[0];
    const note = key && !f.note?.includes(key) ? [f.note, key].filter(Boolean).join(" ") : f.note;
    const unit = row.linkedTxId ? t.select().from(transactions).where(eq(transactions.id, row.linkedTxId)).get() : undefined;
    const bes = unit && isBesUnit(unit.ticker) ? unit : undefined;
    if (bes) resizeBesUnits(t, bes, row, { date: f.date, type: f.type, amount: f.amount }, source);
    const after = t
      .update(cashMovements)
      // Elle düzeltilen "eksik nakit" yatırması artık gerçek bir para girişidir: işlemle birlikte silinmez
      .set({ date: f.date, type: f.type, amount: f.amount, ticker: f.ticker, note, linkedTxId: bes ? row.linkedTxId : null })
      .where(eq(cashMovements.id, id))
      .returning()
      .get();
    audit(t, "cash_movements", id, "UPDATE", row, after, source);
    return [f.date, row.date, ...(bes ? [bes.date] : [])].sort()[0];
  });
  rebuildSnapshots(db, { from });
}

/** BES katkısının tutarı ya da tarihi düzeltilince alınan birimler o günün birim değeriyle yeniden hesaplanır. */
function resizeBesUnits(t: DB, unit: typeof transactions.$inferSelect, cash: { type: string; amount: string; date: string }, next: { date: string; type: string; amount: string }, source: string) {
  if (next.type !== cash.type) throw new LedgerError("BES katkısının türü değiştirilemez; silip yeniden girin");
  if (!D(next.amount).gt(0)) throw new LedgerError("Katkı tutarı sıfırdan büyük olmalı");
  if (next.date === cash.date && D(next.amount).eq(cash.amount)) return;
  const prices = t.select().from(fundPrices).where(eq(fundPrices.fundCode, unit.ticker));
  const nav =
    next.date === unit.date
      ? unit.price
      : (t.select().from(fundPrices).where(and(eq(fundPrices.fundCode, unit.ticker), lte(fundPrices.date, next.date))).orderBy(desc(fundPrices.date)).get()?.price ??
        prices.orderBy(asc(fundPrices.date)).get()?.price ??
        unit.price);
  const qty = D(next.amount).div(nav).toDecimalPlaces(10);
  const set = { date: next.date, seq: next.date === unit.date ? unit.seq : nextSeq(t, unit.accountId, next.date), qty: qty.toString(), price: D(next.amount).div(qty).toString() };
  try {
    replayLedger(loadLedger(t).txs.map((x) => (x.id === unit.id ? { ...x, ...set } : x)));
  } catch (e) {
    throw new LedgerError(e instanceof Error ? e.message : String(e));
  }
  const after = t.update(transactions).set(set).where(eq(transactions.id, unit.id)).returning().get();
  audit(t, "transactions", unit.id, "UPDATE", unit, after, source);
}
