import { and, gte, inArray } from "drizzle-orm";
import { BIG_MOVE_4W, SECTOR_ETF } from "../config/trend";
import type { DB } from "./db/client";
import { instruments, priceBars, sectorOverrides } from "./db/schema";
import { addDays, pivots, swingLevels, trendScore, weeklyCloses, weinstein, type Currency, type DayBar, type Scope, type Stage, type TrendScore } from "./engine";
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
  lastBar: string | null;
}

export interface Porttech {
  portfolio: Portfolio;
  rows: TechRow[];
  summary: string;
  asOf: string | null;
}

export async function getPorttech(db: DB, scope: Scope, currency: Currency): Promise<Porttech> {
  const p = await getPortfolio(db, scope, currency);
  const held = p.positions.filter((x) => x.qty.gt("0.000001"));
  const tickers = held.map((x) => x.ticker);
  const since = addDays(new Date().toISOString().slice(0, 10), -460);
  const rows = tickers.length
    ? db
        .select()
        .from(priceBars)
        .where(and(inArray(priceBars.ticker, tickers), gte(priceBars.date, since)))
        .orderBy(priceBars.date)
        .all()
    : [];
  const byT = new Map<string, DayBar[]>();
  for (const r of rows) {
    const close = Number(r.close);
    const list = byT.get(r.ticker) ?? [];
    list.push({ date: r.date, close, high: r.high != null ? Number(r.high) : close, low: r.low != null ? Number(r.low) : close, volume: r.volume != null ? Number(r.volume) : null });
    byT.set(r.ticker, list);
  }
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
