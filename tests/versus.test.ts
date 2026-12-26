import { afterEach, describe, expect, it } from "vitest";
import { upsertBars } from "@/lib/data/sync";
import type { DB } from "@/lib/db/client";
import { versusSeries, worstErosion } from "@/lib/engine";
import { addCash, addTransaction } from "@/lib/ledger-write";
import { getVersus, versusByOwner } from "@/lib/versus";
import { closeAll, emptyLedger, series, usAccount } from "./helpers";

afterEach(closeAll);

const days = ["2026-11-02", "2026-11-03", "2026-11-04"];

describe("ETF sepeti", () => {
  it("satışta hissenin satılan oranı kadar ETF satılır", () => {
    // 10 × 100 $ alınır; ETF 50'den 20 birim. Ertesi gün yarısı 120'den satılır, ETF 60: 10 birim = 600 $
    const s = versusSeries(
      days,
      [
        { date: days[0], sell: false, qty: 10, price: 100 },
        { date: days[1], sell: true, qty: 5, price: 120 },
      ],
      [100, 120, 80],
      [50, 60, 70],
    );
    expect(s.real).toEqual([0, 200, 0]);
    expect(s.etf).toEqual([0, 200, 300]);
    expect([s.value, s.etfValue, s.qty, s.invested]).toEqual([400, 700, 5, 1000]);
  });
  it("hepsi satılınca sepet boşalır; hafta sonu kaydı sonraki işlem gününe geçer; fiyat yoksa işlem fiyatı", () => {
    const s = versusSeries(
      days,
      [
        { date: "2026-11-01", sell: false, qty: 1, price: 10 },
        { date: days[1], sell: true, qty: 1, price: 12 },
      ],
      [null, null, null],
      [5, 5, 50],
    );
    expect(s.real).toEqual([0, 2, 2]);
    expect(s.etf).toEqual([0, 0, 0]);
    expect(s.qty).toBe(0);
  });
  it("erime kârın zirvesinden, baştan zararda ise sıfırdan ölçülür", () => {
    expect(worstErosion([10, 50, 20, 60, 25])).toEqual({ amount: 35, at: 4 });
    expect(worstErosion([-5, -20, -10])).toEqual({ amount: 20, at: 1 });
    expect(worstErosion([1, 2])).toEqual({ amount: 0, at: null });
  });
});

const [FROM, TO] = ["2026-11-02", "2026-11-30"];
const now = new Date("2026-12-01T05:00:00Z"); // 30 Kasım kapanışından sonra
const put = (db: DB, t: string, f: (d: string) => number, to = TO) => upsertBars(db, t, series(FROM, to, f));

/** AAA ikiye katlanır, BBB yarıya iner, ETF %10 artar; hesapta 1.000 $ nakit kalır. */
function ledger(qqqm = true) {
  const db = emptyLedger();
  put(db, "AAA", (d) => (d < "2026-11-16" ? 100 : 200));
  put(db, "BBB", (d) => (d < "2026-11-16" ? 100 : 50));
  put(db, "^NDX", (d) => (d < "2026-11-16" ? 20000 : 24000));
  if (qqqm) put(db, "QQQM", (d) => (d < "2026-11-16" ? 200 : 220));
  const acc = usAccount(db);
  addCash(db, { accountId: acc, date: FROM, type: "DEPOSIT", amount: "3000" });
  for (const ticker of ["AAA", "BBB"]) addTransaction(db, { accountId: acc, date: FROM, ticker, type: "BUY", qty: "10", price: "100" });
  return db;
}

describe("defterden", () => {
  it("kişi karnesi, hisse karnesi ve yoğunlaşma", () => {
    const v = getVersus(ledger(), { kind: "family" }, now)!;
    expect([v.bench, v.from, v.to]).toEqual(["QQQM", FROM, TO]);
    expect(v.real.profit).toBeCloseTo(500, 6);
    expect(v.etf.profit).toBeCloseTo(200, 6);
    expect(v.diff).toBeCloseTo(300, 6);
    expect(v.stocks.map((s) => [s.ticker, s.verdict, Math.round(s.diff)])).toEqual([
      ["AAA", "deger", 900],
      ["BBB", "yuk", -600],
    ]);
    // 2.000 + 500 + 1.000 nakit
    expect(v.total).toBeCloseTo(3500, 6);
    expect(v.concentration[0]).toMatchObject({ ticker: "AAA", level: "red" });
    expect(v.concentration[0].share).toBeCloseTo(2000 / 3500, 6);
    expect(v.concentration[0].loss).toBeCloseTo(600, 6);
  });
  it("QQQM yoksa ya da eşitlemesi durduysa Nasdaq 100 endeksi kullanılır", () => {
    const db = ledger(false);
    const v = getVersus(db, { kind: "family" }, now)!;
    expect(v.bench).toBe("NDX");
    expect(v.etf.profit).toBeCloseTo(400, 6);
    put(db, "QQQM", () => 200, "2026-11-10");
    expect(getVersus(db, { kind: "family" }, now)!.bench).toBe("NDX");
  });
  it("kişi görünümünde yalnız o kişi; hissesi olmayan listede yok", () => {
    const db = ledger();
    expect(versusByOwner(db, { kind: "family" }, now).map((o) => o.id)).toEqual(["mustafa"]);
    expect(versusByOwner(db, { kind: "owner", ownerId: "es" }, now)).toEqual([]);
    expect(getVersus(emptyLedger(), { kind: "family" }, now)).toBeNull();
  });
  it("güncel fiyatı gelmeyen elde hisseye hüküm verilmez", () => {
    const db = ledger();
    addTransaction(db, { accountId: usAccount(db, FROM, "İkinci"), date: FROM, ticker: "ESKI", type: "BUY", qty: "1", price: "10" });
    put(db, "ESKI", () => 10, "2026-11-05");
    const v = getVersus(db, { kind: "family" }, now)!;
    expect(v.stale).toEqual(["ESKI"]);
    expect(v.stocks.map((s) => s.ticker)).toEqual(["AAA", "BBB"]);
  });
});
