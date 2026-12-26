import { afterAll, describe, expect, it } from "vitest";
import { fan, makePaths, mixOf, monthsUntil, neededMonthly, successRate } from "@/lib/goal-math";
import { addGoal, deleteGoal, goalViews, overbooked, setGoalMonthly, updateGoal } from "@/lib/goals";
import { closeAll, emptyLedger } from "./helpers";

afterAll(closeAll);

describe("hedef hesabı", () => {
  it("dalgalanma yoksa sonuç faiz formülüyle aynı", () => {
    const p = makePaths({ r: 0.12, vol: 0 }, 12, 10);
    expect(p.g[12]).toBeCloseTo(1.12, 10);
    // Ay sonunda eklenen 1 birimin 12 ay sonraki toplamı
    const m = 1.12 ** (1 / 12);
    expect(p.a[12]).toBeCloseTo((1.12 - 1) / (m - 1), 8);
    expect(neededMonthly(p, 0, 1200, 0.8)).toBeCloseTo(1200 / p.a[12], 8);
  });
  it("gereken aylık birikim verilince olasılık gerçekten %80 olur", () => {
    const p = makePaths({ r: 0.04, vol: 0.18 }, 120);
    const c = neededMonthly(p, 100_000, 1_000_000, 0.8)!;
    expect(successRate(p, 100_000, c + 0.01, 1_000_000)).toBeGreaterThanOrEqual(0.8);
    expect(successRate(p, 100_000, c * 0.95, 1_000_000)).toBeLessThan(0.8);
  });
  it("aynı girdiler aynı sonucu verir; orta yol beklenen büyümeye yakın", () => {
    const x = { r: 0.05, vol: 0.2 };
    expect(successRate(makePaths(x, 60), 100, 1, 200)).toBe(successRate(makePaths(x, 60), 100, 1, 200));
    const f = fan(makePaths(x, 120), 100, 0).at(-1)!;
    expect(f.mid / (100 * 1.05 ** 10)).toBeGreaterThan(0.93);
    expect(f.mid / (100 * 1.05 ** 10)).toBeLessThan(1.07);
    expect(f.low).toBeLessThan(f.mid);
    expect(f.high).toBeGreaterThan(f.mid);
  });
  it("dağılım karması: çeşitlendirme dalgalanmayı azaltır", () => {
    const m = mixOf({ stock: 50, gold: 50 });
    expect(m.r).toBeCloseTo((mixOf({ stock: 1 }).r + mixOf({ gold: 1 }).r) / 2, 10);
    expect(m.vol).toBeLessThan((mixOf({ stock: 1 }).vol + mixOf({ gold: 1 }).vol) / 2);
    expect(mixOf({}).r).toBeGreaterThan(0);
  });
  it("ay sayısı", () => {
    expect(monthsUntil("2026-12-26", "2027-12-26")).toBe(12);
    expect(monthsUntil("2026-12-26", "2027-01-01")).toBe(1);
    expect(monthsUntil("2026-12-26", "2026-01-01")).toBe(0);
    expect(neededMonthly(makePaths({ r: 0, vol: 0 }, 0, 2), 5, 10, 0.8)).toBeNull();
  });
});

describe("hedef kayıtları", () => {
  const form = { name: "Üniversite", icon: "school" as const, target: "2.500.000", currency: "TRY" as const, targetDate: "2036-09-01", scope: "family", basis: "all" as const, sharePct: 60, monthly: "15.000,5" };
  it("ekle, düzenle, tempo, sil", () => {
    const db = emptyLedger();
    const id = addGoal(db, form);
    let v = goalViews(db, "2026-12-26")[0];
    expect([v.target, v.monthly, v.current]).toEqual([2_500_000, 15000.5, null]);
    updateGoal(db, id, { ...form, name: "Okul", sharePct: 50 });
    setGoalMonthly(db, id, 20_000);
    v = goalViews(db, "2026-12-26")[0];
    expect([v.goal.name, v.goal.sharePct, v.monthly]).toEqual(["Okul", 50, 20_000]);
    expect(overbooked(goalViews(db)).size).toBe(0);
    addGoal(db, form);
    expect([...overbooked(goalViews(db))]).toEqual(["family|all"]);
    deleteGoal(db, id);
    expect(goalViews(db)).toHaveLength(1);
  });
  it("hatalı girişler Türkçe iletiyle reddedilir", () => {
    const db = emptyLedger();
    expect(() => addGoal(db, { ...form, targetDate: "2020-01-01" })).toThrow("ileride");
    expect(() => addGoal(db, { ...form, target: "abc" })).toThrow("Sayı girin");
    expect(() => addGoal(db, { ...form, target: "0" })).toThrow("Hedef tutarı");
    expect(() => addGoal(db, { ...form, scope: "owner:yok" })).toThrow("Kişi");
    expect(() => addGoal(db, { ...form, sharePct: 0 })).toThrow("Pay");
  });
});
