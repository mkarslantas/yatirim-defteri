/**
 * Genel Bakış · Analitik: portföyün getirisini diğer yatırım araçlarıyla aynı bazdan karşılaştırır.
 *
 * Portföy getirisi para giriş/çıkışından arındırılır: her günün getirisi
 * (bugün − dün − dış akış − "zaten vardı" eklenen) / (dün + girişler) ile hesaplanır ve günler zincirlenir
 * (zaman ağırlıklı getiri). Kıyaslar (dolar, gram altın, S&P 500, Nasdaq-100) kapanıştan kapanışa değişimdir.
 */
import { asc } from "drizzle-orm";
import type { DB } from "@/lib/db/client";
import { benchmarks } from "@/lib/db/schema";
import { memo } from "@/lib/db/memo";
import {
  D,
  Decimal,
  GRAMS_PER_TROY_OUNCE,
  type Scope,
  type ScopePoint,
} from "@/lib/engine";
import { scopeSeries } from "@/lib/snapshots";
import { LINES, type LineKey } from "@/lib/analytics-lines";

export { LINES, type LineKey };

/** Bir günün endeks düzeyleri (ilk gün 1); veri yoksa null. */
export type LevelRow = { date: string } & Record<LineKey, number | null>;

export interface MonthCell {
  /** YYYY-MM */
  month: string;
  /** Ay başından (ya da kayıt başından) ay sonuna değişim; o ay veri yoksa null */
  values: Record<LineKey, number | null>;
  /** Kayıt ayın ortasında başladıysa true (ay tam değil) */
  partial: boolean;
}

export interface Analytics {
  levels: LevelRow[];
  months: MonthCell[];
  /** Seçilen yıl başından bugüne (tablonun son sütunu) */
  ytd: Record<LineKey, number | null>;
  year: string;
  /** Portföyün (gösterim birimi) zirveden uzaklığı, her gün */
  drawdown: { date: string; dd: number }[];
  deepest: { dd: number; peak: string; trough: string } | null;
  current: { dd: number; peakDate: string } | null;
}

/** Para akışından arındırılmış günlük getirilerin zinciri (ilk gün 1). */
export function returnIndex(
  series: ScopePoint[],
): { date: string; idx: number }[] {
  const out: { date: string; idx: number }[] = [];
  let idx = 1;
  for (let i = 0; i < series.length; i++) {
    const p = series[i];
    if (i > 0) {
      const prev = series[i - 1].value;
      const ch = p.value.minus(prev).minus(p.flow).minus(p.opening);
      const base = prev.plus(Decimal.max(p.flow, 0)).plus(p.opening);
      if (base.gt(0)) idx *= 1 + ch.div(base).toNumber();
    }
    out.push({ date: p.date, idx });
  }
  return out;
}

/** Endeks düzeyleri serisinin zirveden uzaklığı. */
export function drawdownOf(levels: { date: string; v: number }[]) {
  let peak = -Infinity;
  let peakDate = "";
  const en: { v: Analytics["deepest"] } = { v: null };
  const dd = levels.map(({ date, v }) => {
    if (v >= peak) {
      peak = v;
      peakDate = date;
    }
    const d = peak > 0 ? v / peak - 1 : 0;
    if (!en.v || d < en.v.dd) en.v = { dd: d, peak: peakDate, trough: date };
    return { date, dd: d, peakDate };
  });
  const last = dd[dd.length - 1];
  return {
    drawdown: dd.map(({ date, dd }) => ({ date, dd })),
    deepest: en.v && en.v.dd < 0 ? en.v : null,
    current: last ? { dd: last.dd, peakDate: last.peakDate } : null,
  };
}

/** Ay ay değişim: her ayın son düzeyi / bir önceki ayın son düzeyi − 1 (ilk ay kayıt başından). */
export function monthly(levels: LevelRow[]): MonthCell[] {
  const keys = LINES.map((l) => l.key);
  const lastOfMonth = new Map<string, LevelRow>();
  for (const r of levels) lastOfMonth.set(r.date.slice(0, 7), r);
  const months = [...lastOfMonth.keys()].sort();
  const first = levels[0];
  return months
    .map((m, i) => {
      const end = lastOfMonth.get(m)!;
      const start = i === 0 ? first : lastOfMonth.get(months[i - 1])!;
      const values = Object.fromEntries(
        keys.map((k) => {
          const a = start[k];
          const b = end[k];
          return [k, a != null && b != null && a > 0 ? b / a - 1 : null];
        }),
      ) as Record<LineKey, number | null>;
      return {
        month: m,
        values,
        partial: i === 0 && first.date.slice(8) > "05",
      };
    })
    .filter((_, i) => i > 0 || lastOfMonth.get(months[0])!.date !== first.date); // ilk ayda tek gün varsa sütun yok
}

function asOfLevel(rows: { date: string; v: number }[]) {
  let i = 0;
  let last: number | null = null;
  return (date: string) => {
    while (i < rows.length && rows[i].date <= date) last = rows[i++].v;
    return last;
  };
}

export function getAnalytics(
  db: DB,
  scope: Scope,
  display: "TRY" | "USD",
): Analytics | null {
  return memo(db, `analitik:${JSON.stringify(scope)}:${display}`, () =>
    build(db, scope, display),
  );
}

function build(db: DB, scope: Scope, display: "TRY" | "USD"): Analytics | null {
  const sT = scopeSeries(db, scope, "TRY");
  const sU = scopeSeries(db, scope, "USD");
  if (sT.length < 2) return null;
  const iT = returnIndex(sT);
  const iU = new Map(returnIndex(sU).map((r) => [r.date, r.idx]));

  const bench = db
    .select()
    .from(benchmarks)
    .orderBy(asc(benchmarks.date))
    .all();
  const col = (pick: (b: (typeof bench)[number]) => Decimal | null) =>
    bench.flatMap((b) => {
      const v = pick(b);
      return v && v.gt(0) ? [{ date: b.date, v: v.toNumber() }] : [];
    });
  const at = {
    usd: asOfLevel(col((b) => (b.usdtry ? D(b.usdtry) : null))),
    gold: asOfLevel(
      col((b) =>
        b.usdtry && b.xauUsd
          ? D(b.xauUsd).times(b.usdtry).div(GRAMS_PER_TROY_OUNCE)
          : null,
      ),
    ),
    spx: asOfLevel(col((b) => (b.spxClose ? D(b.spxClose) : null))),
    ndx: asOfLevel(col((b) => (b.ndxClose ? D(b.ndxClose) : null))),
  };

  const levels: LevelRow[] = iT.map(({ date, idx }) => ({
    date,
    pTRY: idx,
    pUSD: iU.get(date) ?? null,
    usd: at.usd(date),
    gold: at.gold(date),
    spx: at.spx(date),
    ndx: at.ndx(date),
  }));
  // Kıyasların ilk değeri olmayan günler (kayıt kıyas verisinden önce başladıysa) için düzeyler olduğu gibi kalır;
  // grafikte her çizgi kendi ilk değerinden itibaren yeniden bazlanır.

  const months = monthly(levels);
  const lastDate = levels[levels.length - 1].date;
  const year = lastDate.slice(0, 4);
  const startOfYear =
    [...levels].reverse().find((r) => r.date < `${year}-01-01`) ?? levels[0];
  const end = levels[levels.length - 1];
  const ytd = Object.fromEntries(
    LINES.map(({ key }) => {
      const a = startOfYear[key];
      const b = end[key];
      return [key, a != null && b != null && a > 0 ? b / a - 1 : null];
    }),
  ) as Record<LineKey, number | null>;

  const own = display === "USD" ? "pUSD" : "pTRY";
  const dd = drawdownOf(
    levels.flatMap((r) =>
      r[own] != null ? [{ date: r.date, v: r[own]! }] : [],
    ),
  );
  return { levels, months, ytd, year, ...dd };
}
