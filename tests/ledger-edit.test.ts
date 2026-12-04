import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { openDb, type DB } from "@/lib/db/client";
import { resetLedger } from "@/lib/db/reset";
import * as s from "@/lib/db/schema";
import { createAccount } from "@/lib/family-write";
import { addCash, addTransaction, updateCash, updateTransaction } from "@/lib/ledger-write";
import { runSeed } from "@/lib/seed/run";

const opened: DB[] = [];
afterEach(() => {
  while (opened.length) opened.pop()!.$client.close();
});
const setup = () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "ydf-"));
  const db = openDb(path.join(dir, "p.db"));
  opened.push(db);
  runSeed(db, path.join(__dirname, "..", "seed"));
  resetLedger(db, dir, "t");
  const acc = createAccount(db, { name: "Mustafa · Midas", kind: "BROKER_US", owners: ["mustafa"], openedAt: "2026-01-02" });
  return { db, acc };
};

describe("işlem düzenleme", () => {
  it("adet, fiyat, tarih ve sembol değişir; denetim kaydı düşer", () => {
    const { db, acc } = setup();
    const { id } = addTransaction(db, { accountId: acc, date: "2026-02-02", ticker: "NVDA", type: "BUY", qty: "10", price: "100" });
    updateTransaction(db, id, { date: "2026-01-15", ticker: "amd", type: "BUY", qty: "6,913796768", price: "120,5", fee: "1,5", note: "düzeltildi" });
    const row = db.select().from(s.transactions).where(eq(s.transactions.id, id)).get()!;
    expect(row).toMatchObject({ date: "2026-01-15", ticker: "AMD", qty: "6.913796768", price: "120.5", fee: "1.5", note: "düzeltildi" });
    expect(db.select().from(s.auditLog).all().some((a) => a.action === "UPDATE" && a.tableName === "transactions")).toBe(true);
  });

  it("satış eldekinden fazlaya çıkarsa reddedilir, kayıt değişmez", () => {
    const { db, acc } = setup();
    addTransaction(db, { accountId: acc, date: "2026-02-02", ticker: "NVDA", type: "BUY", qty: "10", price: "100" });
    const { id } = addTransaction(db, { accountId: acc, date: "2026-02-03", ticker: "NVDA", type: "SELL", qty: "5", price: "110" });
    expect(() => updateTransaction(db, id, { date: "2026-02-03", ticker: "NVDA", type: "SELL", qty: "11", price: "110" })).toThrow();
    expect(db.select().from(s.transactions).where(eq(s.transactions.id, id)).get()!.qty).toBe("5");
  });

  it("para hareketi düzenlenir; düzeltme eksi olabilir, diğerleri olamaz", () => {
    const { db, acc } = setup();
    addCash(db, { accountId: acc, date: "2026-02-02", type: "DEPOSIT", amount: "1000" });
    const id = db.select().from(s.cashMovements).where(eq(s.cashMovements.type, "DEPOSIT")).get()!.id;
    updateCash(db, id, { date: "2026-02-03", type: "DEPOSIT", amount: "1.250,75" });
    expect(db.select().from(s.cashMovements).where(eq(s.cashMovements.id, id)).get()!.amount).toBe("1250.75");
    expect(() => updateCash(db, id, { date: "2026-02-03", type: "DEPOSIT", amount: "-5" })).toThrow();
    updateCash(db, id, { date: "2026-02-03", type: "ADJUST", amount: "-1,26", note: "ekstre farkı" });
    expect(db.select().from(s.cashMovements).where(eq(s.cashMovements.id, id)).get()!.amount).toBe("-1.26");
  });
});
