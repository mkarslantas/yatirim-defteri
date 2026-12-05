import { describe, expect, it } from "vitest";
import { pivots, rsi, sma, swingLevels, trendScore, tradingDays, weeklyCloses, weinstein, type DayBar } from "@/lib/engine";

const days = tradingDays("2025-01-02", "2026-12-04");
const make = (f: (i: number) => number, vol = (i: number) => 1000 + (i % 3)): DayBar[] =>
  days.map((date, i) => {
    const c = f(i);
    return { date, close: c, high: c * 1.01, low: c * 0.99, volume: vol(i) };
  });

describe("teknik göstergeler (§4.9–4.11)", () => {
  it("SMA ve RSI", () => {
    expect(sma([1, 2, 3, 4], 2)).toBe(3.5);
    expect(sma([1, 2, 3, 4], 2, 1)).toBe(2.5);
    expect(sma([1], 2)).toBeNull();
    expect(rsi(Array.from({ length: 30 }, (_, i) => 100 + i))).toBe(100);
    expect(rsi(Array.from({ length: 30 }, () => 100))).toBe(50);
  });

  it("istikrarlı yükselen hisse: Güçlü, Evre 2", () => {
    // Hafif dalgalı yükseliş: RSI 50–70 bandında kalsın
    const bars = make((i) => 100 * Math.pow(1.0015, i) * (1 + 0.01 * Math.sin(i)), (i) => (Math.sin(i + 0.5) > 0 ? 1500 : 1000));
    const t = trendScore(bars)!;
    expect(t.score).toBeGreaterThanOrEqual(85);
    expect(t.label).toBe("Güçlü");
    expect(t.short).toBe(false);
    expect(weinstein(weeklyCloses(bars).map((w) => w.close))).toBe(2);
  });

  it("düşen hisse: Bitti, Evre 4", () => {
    const bars = make((i) => 100 * Math.pow(0.998, i) * (1 + 0.01 * Math.sin(i)));
    const t = trendScore(bars)!;
    expect(t.score).toBeLessThan(40);
    expect(t.label).toBe("Bitti");
    expect(weinstein(weeklyCloses(bars).map((w) => w.close))).toBe(4);
  });

  it("yükselişten sonra yatay: Evre 3; kısa geçmişte 200 gün eksik ve Weinstein boş", () => {
    const bars = make((i) => (i < 300 ? 100 * Math.pow(1.003, i) : 100 * Math.pow(1.003, 300)) * (1 + 0.002 * Math.sin(i)));
    expect(weinstein(weeklyCloses(bars).map((w) => w.close))).toBe(3);
    const short = bars.slice(-120);
    expect(trendScore(short)!.short).toBe(true);
    expect(weinstein(weeklyCloses(short).map((w) => w.close))).toBeNull();
    expect(trendScore(bars.slice(-10))).toBeNull();
  });

  it("swing dibi / tepesi ve pivot", () => {
    const closes = [10, 9, 8, 9, 10, 11, 12, 11, 10, 11, 12, 13];
    const bars = closes.map((c, i) => ({ date: `2026-11-${String(i + 1).padStart(2, "0")}`, close: c, high: c, low: c, volume: 1 }));
    const s = swingLevels(bars, 12.5);
    expect(s.exit).toEqual({ price: 10, date: "2026-11-09" });
    expect(s.resistance).toBeNull();
    expect(swingLevels(bars, 11.5).resistance).toEqual({ price: 12, date: "2026-11-07" });
    const p = pivots(12, 8, 10);
    expect(p).toEqual({ p: 10, r1: 12, s1: 8, r2: 14, s2: 6 });
  });
});
