import { CHANDELIER, LONG_TERM, MACD, RSI_DAYS } from "../../config/technical";
import { TREND_LABELS, TREND_WEIGHTS, WEINSTEIN } from "../../config/trend";

/** Teknik göstergeler (§4.9–4.11). Girdi: eskiden yeniye günlük barlar. */
export interface DayBar {
  date: string;
  close: number;
  high: number;
  low: number;
  volume: number | null;
}

/** Son `n` değerin ortalaması; `offset` kadar geriden başlar (0 = bugün). */
export function sma(x: number[], n: number, offset = 0): number | null {
  const end = x.length - offset;
  if (end < n || n <= 0) return null;
  let s = 0;
  for (let i = end - n; i < end; i++) s += x[i];
  return s / n;
}

/** RSI(14), Wilder yumuşatması. */
export function rsi(closes: number[], n = 14): number | null {
  if (closes.length < n + 1) return null;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) gain += d;
    else loss -= d;
  }
  gain /= n;
  loss /= n;
  for (let i = n + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    gain = (gain * (n - 1) + Math.max(d, 0)) / n;
    loss = (loss * (n - 1) + Math.max(-d, 0)) / n;
  }
  if (loss === 0) return gain === 0 ? 50 : 100;
  return 100 - 100 / (1 + gain / loss);
}

export interface TrendScore {
  score: number;
  label: string;
  arrow: string;
  parts: Partial<Record<keyof typeof TREND_WEIGHTS, number>>;
  sma20: number | null;
  sma50: number | null;
  sma200: number | null;
  rsi: number | null;
  /** 200 günlük bileşenler hesaplanamadı (kısa geçmiş): puan kalanlar üzerinden ölçeklendi */
  short: boolean;
}

export const trendLabel = (score: number) => TREND_LABELS.find((l) => score >= l.min)!;

/** Trend puanı 0–100 (§4.9). Eksik bileşenler ölçeklenir. */
export function trendScore(bars: DayBar[]): TrendScore | null {
  if (bars.length < 21) return null;
  const c = bars.map((b) => b.close);
  const close = c[c.length - 1];
  const W = TREND_WEIGHTS;
  const s20 = sma(c, 20);
  const s50 = sma(c, 50);
  const s200 = sma(c, 200);
  const s50ago = sma(c, 50, 10);
  const s200ago = sma(c, 200, 20);
  const r = rsi(c.slice(-250));
  const parts: TrendScore["parts"] = {};
  let max = 0;
  const add = (k: keyof typeof W, ok: boolean | null, partial?: number) => {
    if (ok == null && partial == null) return;
    max += W[k];
    parts[k] = partial ?? (ok ? W[k] : 0);
  };
  add("aboveSma20", s20 == null ? null : close > s20);
  add("aboveSma50", s50 == null ? null : close > s50);
  add("aboveSma200", s200 == null ? null : close > s200);
  add("sma50OverSma200", s50 == null || s200 == null ? null : s50 > s200);
  add("sma50Rising", s50 == null || s50ago == null ? null : s50 > s50ago);
  add("sma200Rising", s200 == null || s200ago == null ? null : s200 > s200ago);
  if (r != null) add("rsi", null, r >= 50 && r <= 70 ? W.rsi : (r >= 40 && r < 50) || (r > 70 && r <= 80) ? W.rsi / 2 : 0);
  const year = bars.slice(-252);
  const high = Math.max(...year.map((b) => b.high));
  const d = close / high - 1;
  add("nearHigh", null, d >= -0.1 ? W.nearHigh : d >= -0.2 ? W.nearHigh / 2 : 0);
  // Hacim: son 20 günde yükselen günlerin hacmi / düşen günlerin hacmi
  let up = 0;
  let down = 0;
  const last = bars.slice(-21);
  for (let i = 1; i < last.length; i++) {
    const v = last[i].volume ?? 0;
    if (last[i].close > last[i - 1].close) up += v;
    else if (last[i].close < last[i - 1].close) down += v;
  }
  if (up + down > 0) {
    const ratio = down === 0 ? Infinity : up / down;
    add("volume", null, ratio > 1 ? W.volume : ratio < 0.8 ? 0 : W.volume / 2);
  }
  const raw = Object.values(parts).reduce((a, x) => a + (x ?? 0), 0);
  const score = max > 0 ? Math.round((raw / max) * 100) : 0;
  const l = trendLabel(score);
  return { score, label: l.label, arrow: l.arrow, parts, sma20: s20, sma50: s50, sma200: s200, rsi: r, short: s200 == null || s200ago == null };
}

/** Günlük barlardan haftalık kapanışlar (hafta = pazartesi başlangıçlı, son işlem gününün kapanışı). */
export function weeklyCloses(bars: DayBar[]): { week: string; close: number }[] {
  const out = new Map<string, number>();
  for (const b of bars) {
    const d = new Date(`${b.date}T12:00:00Z`);
    const monday = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10);
    out.set(monday, b.close);
  }
  return [...out].map(([week, close]) => ({ week, close }));
}

export type Stage = 1 | 2 | 3 | 4;
export const STAGE_LABEL: Record<Stage, string> = { 1: "Evre 1 · taban", 2: "Evre 2 · yükseliş", 3: "Evre 3 · tepe", 4: "Evre 4 · düşüş" };

/** Weinstein evresi (§4.10), haftalık SMA30 ve 4 haftalık eğim. Yetersiz veri → null. */
export function weinstein(weekly: number[]): Stage | null {
  const W = WEINSTEIN;
  if (weekly.length < W.minWeeks) return null;
  const at = (offset: number): 2 | 4 | "flat" | null => {
    const s = sma(weekly, W.smaWeeks, offset);
    const prev = sma(weekly, W.smaWeeks, offset + W.slopeWeeks);
    if (s == null || prev == null || prev <= 0) return null;
    const slope = s / prev - 1;
    const price = weekly[weekly.length - 1 - offset];
    if (price > s && slope > W.flat) return 2;
    if (price < s && slope < -W.flat) return 4;
    return "flat";
  };
  const now = at(0);
  if (now === 2 || now === 4) return now;
  // Yatay ya da kararsız: önceki 26 haftada en son görülen belirgin evreye göre tepe (3) / taban (1)
  for (let o = 1; o <= W.lookbackWeeks; o++) {
    const st = at(o);
    if (st === 2) return 3;
    if (st === 4) return 1;
  }
  return weekly[weekly.length - 1] >= sma(weekly, W.smaWeeks)! ? 3 : 1;
}

/** Son 60 seansta swing dibi / tepesi (iki yanındaki 2'şer bardan düşük / yüksek), fiyatın altında/üstünde en yakın tarihli. */
export function swingLevels(bars: DayBar[], price: number, window = 60, side = 2) {
  const b = bars.slice(-window);
  let low: { price: number; date: string } | null = null;
  let high: { price: number; date: string } | null = null;
  for (let i = side; i < b.length - side; i++) {
    const nb = [...b.slice(i - side, i), ...b.slice(i + 1, i + 1 + side)];
    if (b[i].low < price && nb.every((x) => b[i].low < x.low)) low = { price: b[i].low, date: b[i].date };
    if (b[i].high > price && nb.every((x) => b[i].high > x.high)) high = { price: b[i].high, date: b[i].date };
  }
  return { exit: low, resistance: high };
}

/** Klasik günlük pivot (§4.11), son barın H/L/C'sinden. */
export function pivots(h: number, l: number, c: number) {
  const p = (h + l + c) / 3;
  return { p, r1: 2 * p - l, s1: 2 * p - h, r2: p + (h - l), s2: p - (h - l) };
}

type Series = (number | null)[];

/** Her gün için son `n` değerin ortalaması. */
export function smaSeries(x: number[], n: number): Series {
  let s = 0;
  return x.map((v, i) => {
    s += v;
    if (i >= n) s -= x[i - n];
    return i >= n - 1 ? s / n : null;
  });
}

/** Üstel ortalama; ilk değer ilk `n` günün düz ortalaması. Baştaki boşluklar atlanır. */
export function emaSeries(x: Series, n: number): Series {
  const start = x.findIndex((v) => v != null);
  const out: Series = x.map(() => null);
  if (start < 0 || x.length - start < n) return out;
  let e = 0;
  for (let i = start; i < start + n; i++) e += x[i]!;
  e /= n;
  out[start + n - 1] = e;
  const k = 2 / (n + 1);
  for (let i = start + n; i < x.length; i++) {
    e += (x[i]! - e) * k;
    out[i] = e;
  }
  return out;
}

/** Her gün için RSI (Wilder). Son değer `rsi` ile aynıdır. */
export function rsiSeries(closes: number[], n: number = RSI_DAYS): Series {
  let gain = 0;
  let loss = 0;
  return closes.map((c, i) => {
    if (i === 0) return null;
    const d = c - closes[i - 1];
    const g = Math.max(d, 0);
    const l = Math.max(-d, 0);
    if (i <= n) {
      gain += g / n;
      loss += l / n;
      if (i < n) return null;
    } else {
      gain = (gain * (n - 1) + g) / n;
      loss = (loss * (n - 1) + l) / n;
    }
    if (loss === 0) return gain === 0 ? 50 : 100;
    return 100 - 100 / (1 + gain / loss);
  });
}

export function macdSeries(closes: number[], p = MACD): { macd: Series; signal: Series } {
  const f = emaSeries(closes, p.fast);
  const s = emaSeries(closes, p.slow);
  const macd = closes.map((_, i) => (f[i] == null || s[i] == null ? null : f[i]! - s[i]!));
  return { macd, signal: emaSeries(macd, p.signal) };
}

/** ATR(n), Wilder: günlük gerçek aralığın (dünkü kapanış dahil) yumuşatılmış ortalaması. */
export function atrSeries(bars: DayBar[], n: number): Series {
  let a = 0;
  return bars.map((b, i) => {
    if (i === 0) return null;
    const prev = bars[i - 1].close;
    const tr = Math.max(b.high, prev) - Math.min(b.low, prev);
    if (i <= n) {
      a += tr / n;
      return i === n ? a : null;
    }
    a = (a * (n - 1) + tr) / n;
    return a;
  });
}

/** İz süren stop (Chandelier Exit): son n günün en yükseği − k × ATR(n). */
export function chandelierSeries(bars: DayBar[], n: number = CHANDELIER.days, k: number = CHANDELIER.multiplier): Series {
  return atrSeries(bars, n).map((a, i) => {
    if (a == null) return null;
    let hi = -Infinity;
    for (let j = i - n + 1; j <= i; j++) hi = Math.max(hi, bars[j].high);
    return hi - k * a;
  });
}

/** Uzun vade sinyali: üç kontrol. Geçmiş yetmezse ilgili kontrol null kalır. */
export interface LongTerm {
  /** Fiyatın 200 günlük ortalamaya uzaklığı (0,05 = %5 üstünde) */
  vsSma: number | null;
  /** 12-1 momentum: 12 ay öncesinden 1 ay öncesine getiri */
  momentum: number | null;
  /** Aynı iki gün arasında S&P 500 getirisi */
  indexMomentum: number | null;
  checks: { sma: boolean | null; momentum: boolean | null; relative: boolean | null };
  passed: number;
  /** Hesaplanabilen kontrol sayısı (en çok 3) */
  known: number;
}

/** `index`: tarih → endeks kapanışı. Hissenin olduğu günde endeks yoksa göreli güç hesaplanmaz. */
export function longTerm(bars: DayBar[], index: Map<string, number>): LongTerm {
  const c = bars.map((b) => b.close);
  const L = LONG_TERM;
  const avg = sma(c, L.smaDays);
  const vsSma = avg ? c[c.length - 1] / avg - 1 : null;
  const from = bars[bars.length - 1 - L.momentumFrom];
  const to = bars[bars.length - 1 - L.momentumSkip];
  const momentum = from && to && from.close > 0 ? to.close / from.close - 1 : null;
  const i0 = from && index.get(from.date);
  const i1 = to && index.get(to.date);
  const indexMomentum = momentum != null && i0 && i1 ? i1 / i0 - 1 : null;
  const checks = {
    sma: vsSma == null ? null : vsSma > 0,
    momentum: momentum == null ? null : momentum > 0,
    relative: momentum == null || indexMomentum == null ? null : momentum > indexMomentum,
  };
  const v = Object.values(checks);
  return { vsSma, momentum, indexMomentum, checks, passed: v.filter((x) => x === true).length, known: v.filter((x) => x != null).length };
}
