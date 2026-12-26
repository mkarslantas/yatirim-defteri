import { and, eq, gte, inArray } from "drizzle-orm";
import { CHANDELIER, LONG_TERM } from "../config/technical";
import { BIG_MOVE_4W, SECTOR_ETF } from "../config/trend";
import type { DB } from "./db/client";
import { instruments, priceBars, sectorOverrides } from "./db/schema";
import { SYMBOLS } from "./data/provider";
import { addDays, atrSeries, chandelierSeries, longTerm, macdSeries, pivots, rsiSeries, smaSeries, swingLevels, trendScore, weeklyCloses, weinstein, type Currency, type DayBar, type LongTerm, type Scope, type Stage, type TrendScore } from "./engine";
import { getPortfolio, type Portfolio } from "./portfolio";

/** Porttech (§9.10): hisselerin teknik durumu, kapanış verisiyle. */
export interface TechRow {
  ticker: string;
  sector: string;
  sectorEtf: string | null;
  weight: number;
  price: number | null;
  todayPct: number | null;
  trend: TrendScore | null;
  stage: Stage | null;
  change4w: number | null;
  bigMove: boolean;
  exit: { price: number; date: string; dist: number } | null;
  resistance: { price: number; date: string | null; dist: number } | null;
  pivot: ReturnType<typeof pivots> | null;
  long: LongTerm;
  /** İz süren stop (Chandelier 22/3), son kapanışla; broken: kapanış stopun altında */
  stop: { price: number; dist: number; broken: boolean } | null;
  /** Tipik günlük aralık (ATR 22) / fiyat */
  atrPct: number | null;
  lastBar: string | null;
}

export interface Porttech {
  portfolio: Portfolio;
  rows: TechRow[];
  summary: string;
  asOf: string | null;
}

/** Günlük barlar, eskiden yeniye; gün içi aralığı olmayan barda yüksek/düşük = kapanış. */
function loadBars(db: DB, tickers: string[], days: number): Map<string, DayBar[]> {
  const byT = new Map<string, DayBar[]>();
  if (!tickers.length) return byT;
  const since = addDays(new Date().toISOString().slice(0, 10), -days);
  const rows = db
    .select()
    .from(priceBars)
    .where(and(inArray(priceBars.ticker, tickers), gte(priceBars.date, since)))
    .orderBy(priceBars.date)
    .all();
  for (const r of rows) {
    const close = Number(r.close);
    const list = byT.get(r.ticker) ?? [];
    list.push({ date: r.date, close, high: r.high != null ? Number(r.high) : close, low: r.low != null ? Number(r.low) : close, volume: r.volume != null ? Number(r.volume) : null });
    byT.set(r.ticker, list);
  }
  return byT;
}

const indexCloses = (db: DB, days: number) => new Map((loadBars(db, [SYMBOLS.spx], days).get(SYMBOLS.spx) ?? []).map((b) => [b.date, b.close]));

/** Uzun vade göstergeleri ve iz süren stop: hepsi son kapanışla. */
function longView(bars: DayBar[], index: Map<string, number>): Pick<TechRow, "long" | "stop" | "atrPct"> {
  const last = bars.at(-1);
  const stop = chandelierSeries(bars).at(-1) ?? null;
  const atr = atrSeries(bars, CHANDELIER.days).at(-1) ?? null;
  return {
    long: longTerm(bars, index),
    stop: last && stop != null && stop > 0 ? { price: stop, dist: stop / last.close - 1, broken: last.close < stop } : null,
    atrPct: last && atr != null ? atr / last.close : null,
  };
}

export async function getPorttech(db: DB, scope: Scope, currency: Currency): Promise<Porttech> {
  const p = await getPortfolio(db, scope, currency);
  const held = p.positions.filter((x) => x.qty.gt("0.000001"));
  const tickers = held.map((x) => x.ticker);
  const byT = loadBars(db, tickers, 460);
  const index = indexCloses(db, 460);
  const meta = new Map(db.select().from(instruments).all().map((i) => [i.ticker, i]));
  const overrides = new Map(db.select().from(sectorOverrides).all().map((o) => [o.ticker, o.sector]));

  const out: TechRow[] = held.map((x) => {
    const bars = byT.get(x.ticker) ?? [];
    const last = bars.at(-1);
    const price = x.price?.toNumber() ?? last?.close ?? null;
    const sector = overrides.get(x.ticker) ?? meta.get(x.ticker)?.sector ?? "Bilinmiyor";
    const trend = trendScore(bars);
    const stage = weinstein(weeklyCloses(bars).map((w) => w.close));
    const ago = bars.length > 20 ? bars[bars.length - 21].close : null;
    const change4w = ago && last ? last.close / ago - 1 : null;
    const sw = price ? swingLevels(bars, price) : { exit: null, resistance: null };
    const high52 = bars.slice(-252).reduce((m, b) => Math.max(m, b.high), 0);
    const res = sw.resistance ?? (price && high52 > price ? { price: high52, date: null } : null);
    return {
      ticker: x.ticker,
      sector,
      sectorEtf: SECTOR_ETF[sector] ?? null,
      weight: x.weight.toNumber(),
      price,
      todayPct: x.todayPct?.toNumber() ?? null,
      trend,
      stage,
      change4w,
      bigMove: change4w != null && Math.abs(change4w) > BIG_MOVE_4W,
      exit: sw.exit && price ? { ...sw.exit, dist: sw.exit.price / price - 1 } : null,
      resistance: res && price ? { ...res, dist: res.price / price - 1 } : null,
      // Gün içi aralık yoksa (yalnız kapanış verisi) pivot anlamsız
      pivot: last && last.high > last.low ? pivots(last.high, last.low, last.close) : null,
      ...longView(bars, index),
      lastBar: last?.date ?? null,
    };
  });

  const scored = out.filter((r) => r.trend);
  const count = (lbl: string) => scored.filter((r) => r.trend!.label === lbl).length;
  const strong = count("Güçlü") + count("Sağlıklı");
  const summary = scored.length
    ? `${scored.length} hisse: ${strong} güçlü ya da sağlıklı, ${count("Kırılgan")} kırılgan, ${count("Bitti")} hissede trend bitmiş görünüyor.`
    : "Trend puanı için en az 21 günlük fiyat geçmişi gerekir.";
  const asOf = out.map((r) => r.lastBar).filter(Boolean).sort().pop() ?? null;
  return { portfolio: p, rows: out, summary, asOf };
}

/** Hisse grafiği noktası: fiyat ve göstergeler. */
export interface ChartPoint {
  date: string;
  close: number;
  sma50: number | null;
  sma200: number | null;
  stop: number | null;
  rsi: number | null;
  macd: number | null;
  signal: number | null;
}

export interface TickerTech extends Pick<TechRow, "long" | "stop" | "atrPct"> {
  ticker: string;
  name: string | null;
  last: DayBar;
  dayPct: number | null;
  trend: TrendScore | null;
  stage: Stage | null;
  points: ChartPoint[];
}

/** Grafikte en çok bu kadar gün geriye gidilir; ortalamalar için öncesinden pay okunur. */
const CHART_DAYS = 3 * 366;

/** Tek hissenin teknik görünümü (/porttech/SEMBOL). Fiyat geçmişi yoksa null. */
export function getTickerTech(db: DB, ticker: string): TickerTech | null {
  const span = CHART_DAYS + 2 * LONG_TERM.smaDays;
  const bars = loadBars(db, [ticker], span).get(ticker) ?? [];
  const last = bars.at(-1);
  if (!last) return null;
  const c = bars.map((b) => b.close);
  const s50 = smaSeries(c, 50);
  const s200 = smaSeries(c, LONG_TERM.smaDays);
  const stop = chandelierSeries(bars);
  const rsi = rsiSeries(c);
  const { macd, signal } = macdSeries(c);
  const from = addDays(last.date, -CHART_DAYS);
  const points = bars
    .map((b, i) => ({ date: b.date, close: b.close, sma50: s50[i], sma200: s200[i], stop: stop[i], rsi: rsi[i], macd: macd[i], signal: signal[i] }))
    .filter((x) => x.date >= from);
  const prev = bars.at(-2);
  return {
    ticker,
    name: db.select().from(instruments).where(eq(instruments.ticker, ticker)).get()?.name ?? null,
    last,
    dayPct: prev ? last.close / prev.close - 1 : null,
    trend: trendScore(bars),
    stage: weinstein(weeklyCloses(bars).map((w) => w.close)),
    ...longView(bars, indexCloses(db, span)),
    points,
  };
}
