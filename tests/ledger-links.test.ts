import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import * as s from "@/lib/db/schema";
import { addDays } from "@/lib/engine";
import { addDeposit, addTransfer, createAccount, freeCashOn } from "@/lib/family-write";
import { addCash, addTransaction, deleteCash, deleteTransaction, istanbulToday, updateTransaction } from "@/lib/ledger-write";
import { cashOf, closeAll, emptyLedger, usAccount } from "./helpers";

afterEach(closeAll);
const tl = (name: string, owner: string, openingCash?: string, kind: "CASH" | "BANK_DEPOSIT" = "CASH") => ({ name, kind, owners: [owner], openedAt: "2026-11-02", currency: "TRY" as const, openingCash });

describe("bağlı nakit kayıtları", () => {
  it("transferin bir ayağı silinince öteki de silinir", () => {
    const db = emptyLedger();
    const a = createAccount(db, tl("Hesap A", "mustafa", "1000"));
    const b = createAccount(db, tl("Hesap B", "es"));
    addTransfer(db, { fromId: a, toId: b, date: "2026-11-05", amount: "400" });
    expect([cashOf(db, a), cashOf(db, b)]).toEqual([600, 400]);
    deleteCash(db, db.select().from(s.cashMovements).where(eq(s.cashMovements.type, "TRANSFER_IN")).get()!.id);
    expect([cashOf(db, a), cashOf(db, b)]).toEqual([1000, 0]);
  });

  it("alım silinince onun için eklenen eksik nakit de silinir", () => {
    const db = emptyLedger();
    const a = usAccount(db);
    const t = addTransaction(db, { accountId: a, date: "2026-11-03", ticker: "MU", type: "BUY", qty: "10", price: "100" });
    expect(t.shortfall).toBe("1000");
    deleteTransaction(db, t.id);
    expect(cashOf(db, a)).toBe(0);
    expect(db.select().from(s.cashMovements).all()).toHaveLength(0);
  });

  it("alım düzenlenince eksik nakit yeniden hesaplanır", () => {
    const db = emptyLedger();
    const a = usAccount(db);
    const t = addTransaction(db, { accountId: a, date: "2026-11-03", ticker: "MU", type: "BUY", qty: "10", price: "100" });
    updateTransaction(db, t.id, { date: "2026-11-04", ticker: "MU", type: "BUY", qty: "12", price: "100", fee: "0" });
    expect(cashOf(db, a)).toBe(0);
    const [cover] = db.select().from(s.cashMovements).all();
    expect([cover.date, Number(cover.amount)]).toEqual(["2026-11-04", 1200]);
    updateTransaction(db, t.id, { date: "2026-11-04", ticker: "MU", type: "BUY", qty: "5", price: "100", fee: "0" });
    expect(cashOf(db, a)).toBe(0);
  });

  it("bakiye düzeltmesi vadeli mevduatı serbest nakit saymaz", () => {
    const db = emptyLedger();
    const a = createAccount(db, tl("Banka", "mustafa", "100000", "BANK_DEPOSIT"));
    addDeposit(db, { accountId: a, principal: "90000", ratePct: "40", startDate: "2026-11-03", termDays: 92 });
    expect(freeCashOn(db, a, "2026-11-10").toNumber()).toBe(10000);
    addCash(db, { accountId: a, date: "2026-11-10", type: "ADJUST", amount: "12000", targetBalance: true, note: "sayım" });
    expect(freeCashOn(db, a, "2026-11-10").toNumber()).toBe(12000);
  });

  it("gelecek tarihli işlem kabul edilmez", () => {
    const db = emptyLedger();
    const a = usAccount(db);
    const tx = (date: string) => addTransaction(db, { accountId: a, date, ticker: "MU", type: "BUY", qty: "1", price: "1" });
    expect(() => tx(addDays(istanbulToday(), 30))).toThrow(/gelecekte/);
    expect(tx(istanbulToday()).id).toBeGreaterThan(0);
  });
});
