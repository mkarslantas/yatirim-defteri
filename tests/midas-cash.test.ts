import { afterEach, describe, expect, it } from "vitest";
import * as s from "@/lib/db/schema";
import { importMidas } from "@/lib/import/midas-import";
import { addCash, addTransaction } from "@/lib/ledger-write";
import { buyRow, cashOf, closeAll, depositRow, emptyLedger, statement, usAccount } from "./helpers";

afterEach(closeAll);

describe("Midas ekstresi: nakit ve eş satırlar", () => {
  const buy = buyRow("04/11/26 22:58", "MU", "2", "500,00", "1.000,00");
  const november = statement("2026-11", { cash: "998,50", positions: ["MU|Micron|2|$500,00|$0,00|$1.000,00"], trades: [buy], cashRows: [depositRow("03/11/26 18:16", "2.000,00")] });

  it("elle girilmiş alımın eksik nakdi ekstredeki para girişiyle iki kez sayılmaz", () => {
    const db = emptyLedger();
    const a = usAccount(db);
    addTransaction(db, { accountId: a, date: "2026-11-04", ticker: "MU", type: "BUY", qty: "2", price: "500", fee: "1.5" });
    const r = importMidas(db, a, [november]);
    expect(r).toMatchObject({ adopted: 1, coversRemoved: 1, adjustments: [], cashDiff: null, positionDiffs: [] });
    expect(cashOf(db, a)).toBe(998.5);
  });

  it("elle girilmiş para yatırma ekstredeki satırla eşleşir", () => {
    const db = emptyLedger();
    const a = usAccount(db);
    addCash(db, { accountId: a, date: "2026-11-02", type: "DEPOSIT", amount: "2.000" });
    const r = importMidas(db, a, [november]);
    expect(r).toMatchObject({ adoptedCash: 1, cash: 0, cashDiff: null });
    expect(cashOf(db, a)).toBe(998.5);
    // Tekrar çalıştırınca da eklenmez
    expect(importMidas(db, a, [november])).toMatchObject({ adoptedCash: 0, cash: 0, trades: 0 });
  });

  it("ekstrede olmayan elle girilmiş kayıt bildirilir, kendiliğinden düzeltilmez", () => {
    const db = emptyLedger();
    const a = usAccount(db);
    addCash(db, { accountId: a, date: "2026-11-10", type: "DEPOSIT", amount: "75" });
    const r = importMidas(db, a, [november]);
    expect(r.cashDiff).toEqual({ date: "2026-11-30", ledger: "1073.5", statement: "998.5" });
  });

  it("aynı dakikadaki iki eş emrin ikisi de eklenir, tekrarında eklenmez", () => {
    const db = emptyLedger();
    const a = usAccount(db);
    const st = statement("2026-11", { cash: "997,00", positions: ["MU|Micron|4|$500,00|$0,00|$2.000,00"], trades: [buy, buy], cashRows: [depositRow("03/11/26 18:16", "3.000,00")] });
    expect(importMidas(db, a, [st])).toMatchObject({ trades: 2, duplicates: 0, mismatches: [], cashDiff: null });
    expect(importMidas(db, a, [st])).toMatchObject({ trades: 0, duplicates: 3 });
    expect(cashOf(db, a)).toBe(997);
  });

  it("aynı satırlı iki ayrı hesap birbirini engellemez", () => {
    const db = emptyLedger();
    const a = usAccount(db);
    const b = usAccount(db, "2026-11-02", "Deneme 2 · Midas", ["es"]);
    expect(importMidas(db, a, [november]).trades).toBe(1);
    expect(importMidas(db, b, [november]).trades).toBe(1);
    expect(importMidas(db, b, [november]).trades).toBe(0);
  });

  it("ay sonu küçük farkı sonraki ayların ekstresiyle yeniden sayılmaz", () => {
    const db = emptyLedger();
    const a = usAccount(db, "2026-09-01");
    const st = (m: string, cash: string) => statement(m, { cash, cashRows: [depositRow(`10/${m.slice(5)}/26 18:16`, "100,00")] });
    const sep = st("2026-09", "100,40"), oct = st("2026-10", "200,80"), nov = st("2026-11", "301,20");
    importMidas(db, a, [sep]);
    expect(cashOf(db, a)).toBeCloseTo(100.4, 6);
    importMidas(db, a, [sep, oct]);
    expect(cashOf(db, a)).toBeCloseTo(200.8, 6);
    const r = importMidas(db, a, [sep, oct, nov]);
    expect(cashOf(db, a)).toBeCloseTo(301.2, 6);
    expect(r.adjustments).toEqual([{ date: "2026-11-30", amount: "0.4" }]);
    expect(importMidas(db, a, [sep, oct, nov]).adjustments).toEqual([]);
  });

  it("ay ortasında inmiş kısmi ekstrenin düzeltmesi tam ekstre gelince kalkar", () => {
    const db = emptyLedger();
    const a = usAccount(db);
    const rows = [depositRow("03/11/26 18:16", "100,00")];
    importMidas(db, a, [statement("2026-11", { cash: "100,30", cashRows: rows, to: "15" })]);
    expect(cashOf(db, a)).toBeCloseTo(100.3, 6);
    const r = importMidas(db, a, [statement("2026-11", { cash: "150,00", cashRows: [...rows, depositRow("20/11/26 18:16", "50,00")] })]);
    expect(r).toMatchObject({ adjustments: [], cashDiff: null });
    expect(cashOf(db, a)).toBe(150);
    expect(db.select().from(s.cashMovements).all().filter((c) => c.type === "ADJUST")).toEqual([]);
  });
});
