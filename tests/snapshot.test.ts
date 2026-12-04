import { describe, expect, it } from "vitest";
import {
  D,
  computeAccountSnapshots,
  depositCashOn,
  depositOn,
  isTradingDay,
  nextTradingDay,
  periodFromSeries,
  snapshotDueAt,
  trTime,
  type DepositRow,
  type PriceBook,
  type ScopePoint,
  type TxInput,
  type CashInput,
} from "@/lib/engine";
import { lastDueTradingDay } from "@/lib/snapshots";

const book = (prices: Record<string, Record<string, number>>): PriceBook => ({
  priceOn(t, date) {
    const s = Object.entries(prices[t] ?? {}).filter(([d]) => d <= date).sort();
    const last = s[s.length - 1];
    return last ? { price: D(last[1]), date: last[0] } : null;
  },
});

const A = { id: "a", currency: "USD" as const };
const tx = (date: string, seq: number, type: TxInput["type"], qty: number, price: number, ticker = "X"): TxInput => ({
  accountId: "a",
  date,
  seq,
  ticker,
  type,
  qty,
  price,
  pocketId: "P1",
});

describe("takvim ve kayıt zamanı (§4.5)", () => {
  it("2026-08-29 cumartesi; ilk işlem günü 31 Ağustos", () => {
    expect(isTradingDay("2026-08-29")).toBe(false);
    expect(nextTradingDay("2026-08-29")).toBe("2026-08-31");
    expect(isTradingDay("2026-11-26")).toBe(false); // Şükran Günü
  });

  it("16:15 New York: yazın 23:15 TSİ, kışın 00:15 TSİ", () => {
    expect(snapshotDueAt("2026-07-15").toISOString()).toBe("2026-07-15T20:15:00.000Z");
    expect(trTime(snapshotDueAt("2026-07-15"))).toBe("23:15");
    expect(snapshotDueAt("2026-12-03").toISOString()).toBe("2026-12-03T21:15:00.000Z");
    expect(trTime(snapshotDueAt("2026-12-03"))).toBe("00:15");
  });

  it("yaz/kış saati geçiş günlerinde doğru an", () => {
    expect(snapshotDueAt("2026-03-09").toISOString()).toBe("2026-03-09T20:15:00.000Z"); // geçişten sonraki pazartesi
    expect(snapshotDueAt("2026-11-02").toISOString()).toBe("2026-11-02T21:15:00.000Z");
  });

  it("kayıt yazılabilecek son gün: 16:15'ten önce bir önceki işlem günü", () => {
    expect(lastDueTradingDay(new Date("2026-12-03T21:00:00Z"))).toBe("2026-12-02");
    expect(lastDueTradingDay(new Date("2026-12-03T21:20:00Z"))).toBe("2026-12-03");
    expect(lastDueTradingDay(new Date("2026-12-06T12:00:00Z"))).toBe("2026-12-04"); // pazar
  });
});

describe("hesap değer kaydı", () => {
  const prices = book({ X: { "2026-08-28": 9, "2026-08-31": 10, "2026-09-01": 12, "2026-09-02": 11 } });

  it("OPEN cumartesi girildi: ilk kayıt baz, sonraki OPEN kapanış fiyatıyla açılış eklenen", () => {
    const txs = [tx("2026-08-29", 1, "OPEN", 100, 8), tx("2026-09-01", 1, "OPEN", 10, 50)];
    const rows = computeAccountSnapshots(A, ["2026-08-31", "2026-09-01", "2026-09-02"], { txs, cash: [], deposits: [], prices });
    expect(rows.map((r) => r.value.toNumber())).toEqual([1000, 1320, 1210]);
    expect(rows.map((r) => r.openingAdded.toNumber())).toEqual([1000, 120, 0]);
  });

  it("giriş fiyatı modu", () => {
    const txs = [tx("2026-08-29", 1, "OPEN", 100, 8), tx("2026-09-01", 1, "OPEN", 10, 50)];
    const rows = computeAccountSnapshots(A, ["2026-08-31", "2026-09-01"], { txs, cash: [], deposits: [], prices, openingMode: "entry" });
    expect(rows[1].openingAdded.toNumber()).toBe(500);
  });

  it("dış akış pencereye göre; temettü akış değil", () => {
    const cash: CashInput[] = [
      { accountId: "a", date: "2026-08-30", type: "DEPOSIT", amount: 100, currency: "USD" },
      { accountId: "a", date: "2026-09-01", type: "DEPOSIT", amount: 50, currency: "USD" },
      { accountId: "a", date: "2026-09-01", type: "DIVIDEND", amount: 5, currency: "USD" },
    ];
    const rows = computeAccountSnapshots(A, ["2026-08-31", "2026-09-01"], { txs: [], cash, deposits: [], prices });
    expect(rows.map((r) => r.netFlow.toNumber())).toEqual([100, 50]);
    expect(rows[1].value.toNumber()).toBe(155);
  });

  it("fiyatı eski olan gün işaretlenir", () => {
    const rows = computeAccountSnapshots(A, ["2026-09-03"], { txs: [tx("2026-08-29", 1, "OPEN", 1, 1)], cash: [], deposits: [], prices });
    expect(rows[0].stale).toBe(true);
    expect(rows[0].value.toNumber()).toBe(11);
  });

  it("geri tarihli işlem: yeniden hesaplama sıfırdan hesaplamayla aynı", () => {
    const base = [tx("2026-08-29", 1, "OPEN", 100, 8)];
    const late = tx("2026-09-01", 1, "SELL", 50, 12);
    const days = ["2026-08-31", "2026-09-01", "2026-09-02"];
    const full = computeAccountSnapshots(A, days, { txs: [...base, late], cash: [], deposits: [], prices });
    const before = computeAccountSnapshots(A, days.slice(0, 1), { txs: base, cash: [], deposits: [], prices });
    const partial = computeAccountSnapshots(A, days.slice(1), { txs: [...base, late], cash: [], deposits: [], prices }, before[0].date);
    expect([...before, ...partial].map((r) => r.value.toString())).toEqual(full.map((r) => r.value.toString()));
    expect(full[2].value.toNumber()).toBe(50 * 11 + 600);
  });
});

describe("mevduat değeri ve nakit etkisi", () => {
  const dep: DepositRow = {
    id: 1,
    accountId: "a",
    principal: 100_000,
    rateAnnual: "0.40",
    withholdingRate: "0.15",
    startDate: "2026-01-01",
    maturityDate: "2026-02-02",
    autoRenew: false,
    status: "ACTIVE",
    isOpening: false,
  };

  it("yenilemesiz: vadede net tutar nakde geçer", () => {
    expect(depositCashOn([dep], "a", "2026-01-10").toNumber()).toBe(-100_000);
    expect(depositCashOn([dep], "a", "2026-02-02").toDecimalPlaces(2).toNumber()).toBe(2980.82);
    expect(depositOn(dep, "2026-02-02").active).toBe(false);
  });

  it("otomatik yenileme: değer zincirlenir, nakde dokunmaz", () => {
    const r = { ...dep, autoRenew: true };
    expect(depositCashOn([r], "a", "2026-03-01").toNumber()).toBe(-100_000);
    const v = depositOn(r, "2026-02-02");
    expect(v.active).toBe(true);
    expect(v.value.toDecimalPlaces(2).toNumber()).toBe(102_980.82);
  });

  it("açılış mevduatı nakitten düşmez", () => {
    expect(depositCashOn([{ ...dep, isOpening: true }], "a", "2026-01-10").toNumber()).toBe(0);
  });
});

describe("dönem serisi", () => {
  const p = (date: string, value: number, flow = 0, opening = 0): ScopePoint => ({ date, value: D(value), flow: D(flow), opening: D(opening) });
  const series = [
    p("2026-08-31", 220_786, 0, 220_786),
    p("2026-09-22", 225_000, 0, 1_000),
    p("2026-11-23", 220_786 + 9_696 - 47_975, 0, 8_696),
  ];

  it("Kayıttan beri: ilk kayıt baz, sonraki açılışlar eklenir → −%20,82", () => {
    const r = periodFromSeries(series, "ALL")!;
    expect(r.openingAdded.toNumber()).toBe(9_696);
    expect(r.profit.toNumber()).toBe(-47_975);
    expect(r.pct.times(100).toDecimalPlaces(2).toNumber()).toBe(-20.82);
  });

  it("MTD: ay başından önceki son kayıt baz", () => {
    const r = periodFromSeries(series, "MTD")!;
    expect(r.startDate).toBe("2026-09-22");
    expect(r.openingAdded.toNumber()).toBe(8_696);
  });
});
