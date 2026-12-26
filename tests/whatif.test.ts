import { afterAll, describe, expect, it } from "vitest";
import { FixtureProvider } from "@/lib/data/fixture";
import { syncPrices } from "@/lib/data/sync";
import { D } from "@/lib/engine";
import { addCash, addTransaction } from "@/lib/ledger-write";
import { rebuildSnapshots } from "@/lib/snapshots";
import { getWhatIf, salesReport, shadow } from "@/lib/whatif";
import { tickerYears, yearReview, yearWindow, defaultYear, personaOf, reviewSeason } from "@/lib/year";
import { closeAll, emptyLedger, series, usAccount } from "./helpers";

afterAll(closeAll);

const p = (value: number, flow = 0, opening = 0) => ({ value: D(value), flow: D(flow), opening: D(opening) });
const n = (xs: { toNumber(): number }[]) => xs.map((x) => x.toNumber());

describe("gölge portföy", () => {
  it("başlangıç ve sonraki girişler o günün fiyatından çevrilir", () => {
    // 100'le 10 birim; fiyat 20 iken 100 daha → 5 birim; son fiyat 30 → 15 × 30
    expect(n(shadow([p(100), p(180, 100), p(200)], [D(10), D(20), D(30)]))).toEqual([100, 300, 450]);
  });
  it("sonradan kaydedilen eski birikim de o gün eklenmiş sayılır", () => {
    expect(n(shadow([p(100), p(200, 0, 100)], [D(1), D(1)]))).toEqual([100, 200]);
  });
  it("çekilen para karşılanamazsa sıfırda kalır, eksiye düşmez", () => {
    expect(n(shadow([p(100), p(50, -100), p(50)], [D(10), D(5), D(20)]))).toEqual([100, 0, 0]);
  });
});

/** 2.000 $ yatırılır, 10 hisse 100 $'dan alınır; ay ortasında 5'i 120'den satılır; fiyat sonra 60'a iner. */
async function ledger() {
  const db = emptyLedger();
  const [from, to] = ["2026-11-02", "2026-11-30"];
  const aaa = series(from, to, (d) => (d < "2026-11-10" ? 100 : d < "2026-11-20" ? 120 : 60));
  const bars = {
    AAA: aaa,
    "^GSPC": series(from, to, (d) => (d < "2026-11-20" ? 5000 : 5500)),
    "^NDX": series(from, to, () => 20000),
    "^IXIC": series(from, to, () => 20000),
    "^VIX": series(from, to, () => 15),
    "GC=F": series(from, to, (d) => (d < "2026-11-20" ? 4000 : 8000)),
    "USDTRY=X": series(from, to, () => 40),
  };
  const acc = usAccount(db);
  addCash(db, { accountId: acc, date: from, type: "DEPOSIT", amount: "2000" });
  addTransaction(db, { accountId: acc, date: from, ticker: "AAA", type: "BUY", qty: "10", price: "100" });
  addTransaction(db, { accountId: acc, date: "2026-11-12", ticker: "AAA", type: "SELL", qty: "5", price: "120" });
  await syncPrices(db, new FixtureProvider(bars), { from });
  rebuildSnapshots(db, { to });
  return db;
}
const family = { kind: "family" } as const;

describe("defterden", () => {
  it("aynı para altında ikiye katlanır, dolarda aynı kalır", async () => {
    const w = getWhatIf(await ledger(), family, "USD")!;
    const alt = (k: string) => w.alts.find((a) => a.key === k)!;
    // Gerçek: 1.000 nakit + 600 satış + 5 × 60 = 1.900
    expect(w.actual.toNumber()).toBeCloseTo(1900, 6);
    expect(alt("gold").value.toNumber()).toBeCloseTo(4000, 6);
    expect(alt("spx").value.toNumber()).toBeCloseTo(2200, 6);
    expect(alt("usd").diff.toNumber()).toBeCloseTo(-100, 6);
    const t = getWhatIf(await ledger(), family, "TRY")!;
    expect(t.actual.toNumber()).toBeCloseTo(1900 * 40, 4);
  });
  it("satış karnesi: 120'den satılan 60'a indi, iyi satış", async () => {
    const s = salesReport(await ledger(), family, "2026-12-01");
    expect(s.rows).toHaveLength(1);
    expect(s.rows[0].verdict).toBe("iyi");
    expect(s.rows[0].since.toNumber()).toBeCloseTo(-0.5, 10);
    expect(s.missed.toNumber()).toBeCloseTo(-300, 6);
  });
  it("fiyatı gelmeyen sembol hükme katılmaz, atlananlarda görünür", async () => {
    const s = salesReport(await ledger(), family, "2027-02-01");
    expect(s.rows).toHaveLength(0);
    expect(s.skipped).toEqual(["AAA"]);
  });
  it("yıl özeti: varlık kazançlarının toplamı yılın kazancına eşit", async () => {
    const db = await ledger();
    const r = yearReview(db, family, "USD", "2026", "2026-12-26")!;
    expect(r.result.profit.toNumber()).toBeCloseTo(-100, 6);
    const t = tickerYears(db, family, "USD", r.startDate, r.endDate);
    expect(t.map((x) => x.profit.toNumber())).toEqual([-100]);
    expect(r.bestDay!.change.toNumber()).toBeCloseTo(200, 6);
    expect(r.worstDay!.change.toNumber()).toBeCloseTo(-300, 6);
    expect(r.activity.sells.n).toBe(1);
    expect(r.complete).toBe(false);
  });
});

describe("yıl seçimi", () => {
  const s = ["2025-12-30", "2026-01-05", "2026-12-24"].map((date) => ({ date, value: D(1) }));
  it("pencere önceki yılın son kaydından başlar; tek kayıtlı yıl özetlenmez", () => {
    expect(yearWindow(s, "2026")).toEqual({ base: 0, end: 2 });
    expect(yearWindow(s, "2025")).toBeNull();
  });
  it("ocakta biten yıl, aralıkta bu yıl", () => {
    expect(defaultYear(["2027", "2026"], "2027-01-10")).toBe("2026");
    expect(defaultYear(["2026", "2025"], "2026-12-26")).toBe("2026");
    expect([reviewSeason("2026-12-26"), reviewSeason("2027-01-31"), reviewSeason("2026-07-01")]).toEqual([true, true, false]);
  });
  it("karakter davranıştan okunur", () => {
    const x = { trades: 5, buys: 4, sells: 1, savingMonths: 2, months: 12 };
    expect(personaOf({ ...x, parts: { gold: 60, stock: 40 } }).title).toBe("Altın bekçisi");
    expect(personaOf({ ...x, parts: { stock: 100 }, savingMonths: 11 }).title).toBe("Karınca");
    expect(personaOf({ ...x, parts: {} }).title).toBeTruthy();
  });
});
