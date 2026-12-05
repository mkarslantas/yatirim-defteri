import { addDays } from "./calendar";
import { D, Decimal, ZERO, sum } from "./decimal";
import { periodReturn, type PeriodResult } from "./performance";

/** Kapsam serisinin bir günü, gösterim biriminde. */
export interface ScopePoint {
  date: string;
  value: Decimal;
  /** O günün kaydına düşen net dış akış */
  flow: Decimal;
  /** O günün kaydına düşen açılış eklenen değer */
  opening: Decimal;
  /** Varlık sınıfı dağılımı, gösterim biriminde (kayıtta varsa) */
  parts?: Record<"stock" | "gold" | "fund" | "bes" | "crypto" | "deposit" | "cash", Decimal>;
}

export type PeriodKey = "1H" | "MTD" | "1A" | "3A" | "YTD" | "ALL";

export const PERIOD_LABELS: Record<PeriodKey, string> = {
  "1H": "Hafta",
  MTD: "Ay başından",
  "1A": "Son 1 ay",
  "3A": "Son 3 ay",
  YTD: "Yıl başından",
  ALL: "Kayıttan beri",
};

export interface PeriodOutcome extends PeriodResult {
  key: PeriodKey;
  startDate: string;
  vStart: Decimal;
  vEnd: Decimal;
  netFlow: Decimal;
  openingAdded: Decimal;
}

/**
 * Dönem için başlangıç indeksini bulur: dönemin ilk gününden önceki son kayıt.
 * Seri başlangıcından önceye düşerse ilk kayıt (kayıt başlangıcı) baz olur.
 */
function baseIndex(series: ScopePoint[], key: PeriodKey): number {
  const last = series[series.length - 1].date;
  if (key === "ALL") return 0;
  if (key === "1H") return Math.max(0, series.length - 1 - 5); // son 5 işlem günü
  const start =
    key === "MTD" ? `${last.slice(0, 7)}-01` :
    key === "YTD" ? `${last.slice(0, 4)}-01-01` :
    key === "1A" ? addDays(last, -30) :
    addDays(last, -91);
  let idx = 0;
  for (let i = 0; i < series.length; i++) if (series[i].date < start) idx = i;
  return idx;
}

/** Dönem performansı (§4.4) kapsam serisinden. */
export function periodFromSeries(series: ScopePoint[], key: PeriodKey): PeriodOutcome | null {
  if (series.length < 2) return null;
  const b = baseIndex(series, key);
  const rows = series.slice(b + 1);
  const vStart = series[b].value;
  const vEnd = series[series.length - 1].value;
  const netFlow = sum(rows.map((r) => r.flow));
  const openingAdded = sum(rows.map((r) => r.opening));
  return {
    key,
    startDate: series[b].date,
    vStart,
    vEnd,
    netFlow,
    openingAdded,
    ...periodReturn({ vStart, vEnd, netFlow, openingAdded }),
  };
}

/** YTD ve Kayıttan beri aynı dönemi ölçüyorsa tek kart gösterilir (§4.4). */
export const sameAsAll = (series: ScopePoint[]): boolean =>
  series.length > 0 && series[0].date.slice(0, 4) === series[series.length - 1].date.slice(0, 4);

/** Bir kıyas serisinin aynı penceredeki kapanıştan kapanışa değişimi. */
export function benchmarkChange(closes: { date: string; close: Decimal.Value }[], startDate: string, endDate: string): Decimal | null {
  const at = (d: string) => {
    let v: Decimal | null = null;
    for (const c of closes) if (c.date <= d) v = D(c.close);
    return v;
  };
  const a = at(startDate);
  const b = at(endDate);
  return a && b && !a.isZero() ? b.div(a).minus(1) : null;
}

export const emptyPoint = (date: string): ScopePoint => ({ date, value: ZERO, flow: ZERO, opening: ZERO });
