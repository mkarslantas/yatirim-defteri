import { and, eq, max } from "drizzle-orm";
import { z } from "zod";
import type { DB } from "./db/client";
import { loadLedger } from "./db/ledger";
import { accounts, auditLog, cashMovements, instruments, transactions } from "./db/schema";
import { D, cashBalance, replayLedger, txCashEffect, type TxInput } from "./engine";
import { rebuildSnapshots } from "./snapshots";

export const decimal = z
  .string()
  .trim()
  // tr-TR: "1.234,56" → 1234.56 · "250.000" → 250000 (binlik) · "1.912345" ya da "12.5" → ondalık nokta
  .transform((v) => (v.includes(",") || /^\d{1,3}(\.\d{3})+$/.test(v) ? v.replace(/\./g, "").replace(",", ".") : v))
  .refine((v) => /^\d+(\.\d+)?$/.test(v), "Sayı girin (ör. 12,5)");
export const plainDecimal = z.union([z.number(), z.string()]).transform((v) => String(v)).pipe(decimal);
export const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih YYYY-AA-GG olmalı")
  // Yıl yazım hatası (ör. 0004) bütün fiyat geçmişini çekmeye yol açmasın
  .refine((d) => d >= "1990-01-01" && d <= "2100-12-31", "Tarih geçersiz: yıl 1990 ile 2100 arasında olmalı");

export const txSchema = z.object({
  accountId: z.string().min(1),
  date,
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
    date,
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

/**
 * İşlem ekler (§9.2). Kayıttan önce tüm defter yeniden oynatılır: fazla satış reddedilir.
 * Nakit yetmezse eksik tutar (isteğe bağlı) aynı gün para yatırma olarak kaydedilir.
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

    let shortfall = D(0);
    if (f.type === "BUY") {
      const after = cashBalance(f.accountId, [...ledger.txs, candidate], ledger.cash, f.date);
      if (after.lt(0)) shortfall = after.neg().toDecimalPlaces(2, 0); // yukarı yuvarla
    }
    if (shortfall.gt(0) && !f.coverShortfall)
      throw new LedgerError(`Nakit yetersiz: ${shortfall.toFixed(2)} ${acc.currency} eksik`);
    if (shortfall.gt(0)) {
      const row = t
        .insert(cashMovements)
        .values({ accountId: f.accountId, date: f.date, seq: 0, type: "DEPOSIT", amount: shortfall.toString(), currency: acc.currency, note: `${f.ticker} alımı için eksik nakit` })
        .returning()
        .get();
      audit(t, "cash_movements", row.id, "INSERT", null, row, source);
    }

    const row = t
      .insert(transactions)
      .values({ accountId: f.accountId, date: f.date, seq, ticker: f.ticker, type: f.type, qty: f.qty, price: f.price, fee: f.fee, pocketId: f.pocketId, note: f.note })
      .returning()
      .get();
    audit(t, "transactions", row.id, "INSERT", null, row, source);
    t.insert(instruments)
      .values({ ticker: f.ticker, assetClass: f.ticker.startsWith("XAU_") ? "GOLD" : f.ticker.startsWith("TEFAS:") || f.ticker.startsWith("BES:") ? "FUND" : f.ticker.endsWith("-USD") ? "CRYPTO" : "EQUITY", currency: acc.currency })
      .onConflictDoNothing()
      .run();
    return { id: row.id, shortfall: shortfall.toString(), cashEffect: txCashEffect(candidate).toString() };
  });
  rebuildSnapshots(db, { from: f.date });
  return result;
}

/** Nakit hareketi ekler (§9.3). ADJUST hedef bakiye modunda farkı kendisi hesaplar. */
export function addCash(db: DB, form: CashForm, source = "form") {
  const f = cashSchema.parse(form);
  const acc = db.select().from(accounts).where(eq(accounts.id, f.accountId)).get();
  if (!acc) throw new LedgerError("Hesap bulunamadı");
  const result = db.transaction((tx) => {
    const t = tx as unknown as DB;
    let amount = D(f.amount);
    if (f.type === "ADJUST" && f.targetBalance) {
      const l = loadLedger(t);
      amount = D(f.amount).minus(cashBalance(f.accountId, l.txs, l.cash, f.date));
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

/** İşlem siler; silme sonrası defter tutarsız olacaksa (sonraki satış) reddeder. */
export function deleteTransaction(db: DB, id: number, source = "form") {
  const date = db.transaction((tx) => {
    const t = tx as unknown as DB;
    const row = t.select().from(transactions).where(eq(transactions.id, id)).get();
    if (!row) throw new LedgerError("İşlem bulunamadı");
    const l = loadLedger(t);
    try {
      replayLedger(l.txs.filter((x) => x.id !== id));
    } catch (e) {
      throw new LedgerError(`Silinemez: ${e instanceof Error ? e.message : e}`);
    }
    t.delete(transactions).where(eq(transactions.id, id)).run();
    audit(t, "transactions", id, "DELETE", row, null, source);
    return row.date;
  });
  rebuildSnapshots(db, { from: date });
}

export function deleteCash(db: DB, id: number, source = "form") {
  const date = db.transaction((tx) => {
    const t = tx as unknown as DB;
    const row = t.select().from(cashMovements).where(eq(cashMovements.id, id)).get();
    if (!row) throw new LedgerError("Hareket bulunamadı");
    t.delete(cashMovements).where(eq(cashMovements.id, id)).run();
    audit(t, "cash_movements", id, "DELETE", row, null, source);
    return row.date;
  });
  rebuildSnapshots(db, { from: date });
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
    const l = loadLedger(t);
    const seq = f.date === row.date ? row.seq : nextSeq(t, row.accountId, f.date);
    try {
      replayLedger(l.txs.map((x) => (x.id === id ? { ...x, ...f, seq } : x)));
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
    t.insert(instruments)
      .values({ ticker: f.ticker, assetClass: f.ticker.startsWith("XAU_") ? "GOLD" : f.ticker.startsWith("TEFAS:") || f.ticker.startsWith("BES:") ? "FUND" : f.ticker.endsWith("-USD") ? "CRYPTO" : "EQUITY", currency: acc.currency })
      .onConflictDoNothing()
      .run();
    return f.date < row.date ? f.date : row.date;
  });
  rebuildSnapshots(db, { from });
}

export const cashEditSchema = z
  .object({
    date,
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
    if (row.transferGroupId) throw new LedgerError("Transferler buradan düzenlenmez; silip yeniden girin");
    const after = t
      .update(cashMovements)
      .set({ date: f.date, type: f.type, amount: f.amount, ticker: f.ticker, note: f.note })
      .where(eq(cashMovements.id, id))
      .returning()
      .get();
    audit(t, "cash_movements", id, "UPDATE", row, after, source);
    return f.date < row.date ? f.date : row.date;
  });
  rebuildSnapshots(db, { from });
}
