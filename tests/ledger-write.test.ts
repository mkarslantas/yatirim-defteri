import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { openDb, type DB } from "@/lib/db/client";
import { loadLedger } from "@/lib/db/ledger";
import * as s from "@/lib/db/schema";
import { cashBalance } from "@/lib/engine";
import { LedgerError, addCash, addTransaction, deleteCash, deleteTransaction } from "@/lib/ledger-write";
import { runSeed } from "@/lib/seed/run";

const ACC = "mustafa-us-broker";
const opened: DB[] = [];
afterEach(() => {
  while (opened.length) opened.pop()!.$client.close();
});
const fresh = () => {
  const db = openDb(path.join(mkdtempSync(path.join(os.tmpdir(), "ydf-")), "p.db"));
  opened.push(db);
  runSeed(db, path.join(__dirname, "..", "seed"));
  return db;
};
const cash = (db: DB) => {
  const l = loadLedger(db);
  return cashBalance(ACC, l.txs, l.cash).toDecimalPlaces(2).toNumber();
};

describe("işlem ve nakit formları", () => {
  it("tr-TR sayı biçimi okunur; satış nakde eklenir; değişiklik kaydı yazılır", () => {
    const db = fresh();
    const r = addTransaction(db, { accountId: ACC, date: "2026-12-01", ticker: "nvda", type: "SELL", qty: "1", price: "1.000,50" });
    expect(cash(db)).toBe(1020.5);
    const row = db.select().from(s.transactions).where(eq(s.transactions.id, r.id)).get()!;
    expect(row.ticker).toBe("NVDA");
    expect(row.price).toBe("1000.50");
    expect(db.select().from(s.auditLog).all()).toHaveLength(1);
  });

  it("aynı gün ikinci işlem sonraki sıra numarasını alır", () => {
    const db = fresh();
    const a = addTransaction(db, { accountId: ACC, date: "2026-11-04", ticker: "NVDA", type: "SELL", qty: 1, price: 200 });
    const row = db.select().from(s.transactions).where(eq(s.transactions.id, a.id)).get()!;
    expect(row.seq).toBe(38); // seed: o günün 6 işlemi CSV satır no 32–37
  });

  it("fazla satış reddedilir ve hiçbir şey yazılmaz", () => {
    const db = fresh();
    expect(() => addTransaction(db, { accountId: ACC, date: "2026-12-01", ticker: "TEM", type: "SELL", qty: 101, price: 50 })).toThrow(LedgerError);
    expect(db.select().from(s.auditLog).all()).toHaveLength(0);
  });

  it("nakit yetmezse eksik tutar para yatırma olarak eklenir; kapalıysa reddedilir", () => {
    const db = fresh();
    expect(() =>
      addTransaction(db, { accountId: ACC, date: "2026-12-01", ticker: "AAPL", type: "BUY", qty: 1, price: 100, coverShortfall: false }),
    ).toThrow(/Nakit yetersiz/);
    const r = addTransaction(db, { accountId: ACC, date: "2026-12-01", ticker: "AAPL", type: "BUY", qty: 1, price: 100 });
    expect(r.shortfall).toBe("80");
    expect(cash(db)).toBe(0);
  });

  it("geri tarihli işlem, sonraki bir satışı imkânsız kılıyorsa reddedilir", () => {
    const db = fresh();
    // TSLA 04.11'de tamamen satıldı; 01.10'da satış eklemek 04.11 satışını fazla satış yapar
    expect(() => addTransaction(db, { accountId: ACC, date: "2026-10-01", ticker: "TSLA", type: "SELL", qty: 1, price: 300 })).toThrow(LedgerError);
  });

  it("düzeltme gerekçesiz olamaz; hedef bakiye modunda farkı hesaplar", () => {
    const db = fresh();
    expect(() => addCash(db, { accountId: ACC, date: "2026-12-01", type: "ADJUST", amount: "50", targetBalance: true })).toThrow();
    const row = addCash(db, { accountId: ACC, date: "2026-12-01", type: "ADJUST", amount: "50", targetBalance: true, note: "aracı kurum ekranı" });
    expect(Number(row.amount)).toBeCloseTo(30, 6);
    expect(cash(db)).toBe(50);
  });

  it("silme: değişiklik kaydı tutulur; sonraki satışı bozacak silme reddedilir", () => {
    const db = fresh();
    const c = addCash(db, { accountId: ACC, date: "2026-12-01", type: "DEPOSIT", amount: "100" });
    deleteCash(db, c.id);
    expect(cash(db)).toBe(20);
    const open = db.select().from(s.transactions).where(eq(s.transactions.ticker, "TSLA")).all().find((t) => t.type === "OPEN")!;
    expect(() => deleteTransaction(db, open.id)).toThrow(/Silinemez/);
    expect(db.select().from(s.auditLog).all().map((a) => a.action)).toEqual(["INSERT", "DELETE"]);
  });
});
