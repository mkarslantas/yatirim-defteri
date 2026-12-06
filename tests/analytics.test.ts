import { describe, expect, it } from "vitest";
import {
  drawdownOf,
  monthly,
  returnIndex,
  type LevelRow,
} from "@/lib/analytics";
import { D, ZERO } from "@/lib/engine";

const pt = (date: string, value: number, flow = 0, opening = 0) => ({
  date,
  value: D(value),
  flow: D(flow),
  opening: D(opening),
});

describe("returnIndex", () => {
  it("para girişini getiri saymaz", () => {
    // 100 → 110 (+%10), sonra 50 eklenip 165 (+%3,125 = 5/160)
    const r = returnIndex([
      pt("2026-01-01", 100),
      pt("2026-01-02", 110),
      pt("2026-01-03", 165, 50),
    ]);
    expect(r[1].idx).toBeCloseTo(1.1, 10);
    expect(r[2].idx).toBeCloseTo(1.1 * (1 + 5 / 160), 10);
  });
  it("'zaten vardı' eklenen değer de getiri değildir", () => {
    const r = returnIndex([
      pt("2026-01-01", 100),
      { date: "2026-01-02", value: D(300), flow: ZERO, opening: D(200) },
    ]);
    expect(r[1].idx).toBeCloseTo(1, 10);
  });
});

describe("monthly", () => {
  const row = (date: string, v: number): LevelRow => ({
    date,
    pTRY: v,
    pUSD: v,
    usd: v * 2,
    gold: null,
    spx: v,
    ndx: v,
  });
  it("ay sonundan ay sonuna; ilk ay kayıt başından", () => {
    const m = monthly([
      row("2026-01-10", 1),
      row("2026-01-31", 1.1),
      row("2026-02-15", 1.0),
      row("2026-02-27", 1.21),
    ]);
    expect(m.map((x) => x.month)).toEqual(["2026-01", "2026-02"]);
    expect(m[0].values.pTRY).toBeCloseTo(0.1, 10);
    expect(m[0].partial).toBe(true);
    expect(m[1].values.pTRY).toBeCloseTo(0.1, 10);
    expect(m[1].values.gold).toBeNull();
  });
});

describe("drawdownOf", () => {
  it("en derin düşüş ve şimdiki uzaklık", () => {
    const d = drawdownOf([
      { date: "a", v: 1 },
      { date: "b", v: 1.2 },
      { date: "c", v: 0.9 },
      { date: "d", v: 1.08 },
    ]);
    expect(d.deepest?.dd).toBeCloseTo(-0.25, 10);
    expect(d.deepest?.peak).toBe("b");
    expect(d.deepest?.trough).toBe("c");
    expect(d.current?.dd).toBeCloseTo(-0.1, 10);
    expect(d.current?.peakDate).toBe("b");
  });
  it("hiç düşüş yoksa en derin yok", () => {
    expect(
      drawdownOf([
        { date: "a", v: 1 },
        { date: "b", v: 2 },
      ]).deepest,
    ).toBeNull();
  });
});

describe("monthly ilk ay", () => {
  it("ilk ayda yalnız kayıt günü varsa o ay atlanır", () => {
    const row = (date: string, v: number): LevelRow => ({
      date,
      pTRY: v,
      pUSD: v,
      usd: v,
      gold: v,
      spx: v,
      ndx: v,
    });
    const m = monthly([row("2026-08-31", 1), row("2026-09-30", 1.05)]);
    expect(m.map((x) => x.month)).toEqual(["2026-09"]);
    expect(m[0].values.pTRY).toBeCloseTo(0.05, 10);
  });
});
