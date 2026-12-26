import { describe, expect, it } from "vitest";
import { atrSeries, chandelierSeries, emaSeries, longTerm, macdSeries, pivots, rsi, rsiSeries, sma, smaSeries, swingLevels, trendScore, tradingDays, weeklyCloses, weinstein, type DayBar } from "@/lib/engine";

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

describe("uzun vade göstergeleri", () => {
  const wave = make((i) => 100 + i * 0.1 + 8 * Math.sin(i / 7));
  const c = wave.map((b) => b.close);

  it("seriler tek değerli hesapla aynı; EMA ve MACD elle hesapla tutar", () => {
    expect(smaSeries(c, 200).at(-1)).toBeCloseTo(sma(c, 200)!, 8);
    expect(smaSeries(c, 200)[198]).toBeNull();
    expect(rsiSeries(c).at(-1)).toBeCloseTo(rsi(c)!, 8);
    expect(rsiSeries(c)[13]).toBeNull();
    expect(rsiSeries(c)[14]).toBeCloseTo(rsi(c.slice(0, 15))!, 8);
    // SMA(1,2,3)=2 ile başlar, k=0,5: 4→3, 8→5,5
    expect(emaSeries([null, 1, 2, 3, 4, 8], 3)).toEqual([null, null, null, 2, 3, 5.5]);
    expect(emaSeries([1, 2], 3)).toEqual([null, null]);
    const m = macdSeries(c);
    expect(m.macd[24]).toBeNull();
    expect(m.macd[25]).not.toBeNull();
    expect(m.signal[32]).toBeNull();
    expect(m.signal[33]).not.toBeNull();
  });

  it("ATR boşlukları sayar; iz süren stop = en yüksek − çarpan × ATR", () => {
    const b = (close: number, high: number, low: number, i: number): DayBar => ({ date: days[i], close, high, low, volume: 1 });
    // Gerçek aralıklar: 2, 5 (dünkü 10'dan 15'e boşluk), 2
    const bars = [b(10, 11, 9, 0), b(10, 11, 9, 1), b(14, 15, 13, 2), b(14, 15, 13, 3)];
    expect(atrSeries(bars, 2)).toEqual([null, null, 3.5, 2.75]);
    expect(chandelierSeries(bars, 2, 3)).toEqual([null, null, 15 - 10.5, 15 - 8.25]);
  });

  it("sert düşüşte kapanış iz süren stopun altına iner", () => {
    const bars = make((i) => (i < days.length - 1 ? 100 : 80));
    expect(chandelierSeries(bars).at(-1)!).toBeGreaterThan(80);
    expect(chandelierSeries(bars).at(-2)!).toBeLessThan(100);
  });

  it("12-1 momentum son ayı saymaz ve endeksle aynı günleri kıyaslar", () => {
    const n = days.length;
    // 12 ay önce 100, 1 ay önce 150, son ay çöküş
    const bars = make((i) => (i <= n - 1 - 252 ? 100 : i <= n - 1 - 21 ? 150 : 90));
    const l = longTerm(bars, new Map(days.map((d, i) => [d, i <= n - 1 - 252 ? 1000 : 1200])));
    expect(l.momentum).toBeCloseTo(0.5, 10);
    expect(l.indexMomentum).toBeCloseTo(0.2, 10);
    expect(l.checks).toEqual({ sma: false, momentum: true, relative: true });
    expect([l.passed, l.known]).toEqual([2, 3]);
  });

  it("kısa geçmişte ve endeks yokken kontrol boş kalır, olumsuz sayılmaz", () => {
    expect(longTerm(wave.slice(-120), new Map())).toMatchObject({ checks: { sma: null, momentum: null, relative: null }, passed: 0, known: 0 });
    expect(longTerm(wave, new Map()).checks.relative).toBeNull();
    expect(longTerm([], new Map()).known).toBe(0);
  });
});
