import { HEALTH_BANDS, type HealthBands } from "../../config/health";
import { D, Decimal, ZERO, sum } from "./decimal";

type Band = HealthBands[keyof HealthBands];

const penalty = (v: Decimal.Value, b: Band): number => {
  const x = D(v);
  if (x.lte(b.green)) return 0;
  if (x.lte(b.red)) return b.yellowPenalty;
  return b.redPenalty;
};

export interface HealthInput {
  maxPositionShare: Decimal.Value;
  maxSectorShare: Decimal.Value;
  beta: Decimal.Value;
}

/** Sağlık skoru 0–100 (§4.8). */
export function healthScore(h: HealthInput, bands: HealthBands = HEALTH_BANDS) {
  const parts = {
    position: penalty(h.maxPositionShare, bands.position),
    sector: penalty(h.maxSectorShare, bands.sector),
    beta: penalty(h.beta, bands.beta),
  };
  return { score: Math.max(0, 100 - parts.position - parts.sector - parts.beta), parts };
}

/** Etkin hisse sayısı effN = 1 / Σ wᵢ² (§4.7). */
export function effectiveN(values: Decimal.Value[]): Decimal {
  const total = sum(values);
  if (total.isZero()) return ZERO;
  const hhi = sum(values.map((v) => D(v).div(total).pow(2)));
  return D(1).div(hhi);
}

/** Tipik gün stresi = V × (VIX/100)/√252 × β (§4.7). */
export const typicalDayStress = (v: Decimal.Value, vix: Decimal.Value, beta: Decimal.Value): Decimal =>
  D(v).times(D(vix).div(100)).div(D(252).sqrt()).times(beta);

/** Sert gün senaryosu = V × 0,02 × β (§4.7). */
export const hardDayScenario = (v: Decimal.Value, beta: Decimal.Value, drop: Decimal.Value = "0.02"): Decimal =>
  D(v).times(drop).times(beta);

/** Paylar: en büyük, ilk 3 (§4.7). Değerler toplam (nakit dahil) üzerinden. */
export function concentration(values: Decimal.Value[], total: Decimal.Value) {
  const sorted = values.map((v) => D(v)).sort((a, b) => b.comparedTo(a));
  const t = D(total);
  if (t.isZero()) return { max: ZERO, top3: ZERO };
  return { max: (sorted[0] ?? ZERO).div(t), top3: sum(sorted.slice(0, 3)).div(t) };
}

/** Ardışık kapanışlardan günlük getiriler. */
export function dailyReturns(closes: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < closes.length; i++) if (closes[i - 1] > 0) out.push(closes[i] / closes[i - 1] - 1);
  return out;
}

const mean = (x: number[]) => x.reduce((a, v) => a + v, 0) / x.length;

/** Regresyon eğimi (beta) ve R² (uyum): y = α + β·x (§4.7). */
export function regressionBeta(y: number[], x: number[]): { beta: number; r2: number } | null {
  const n = Math.min(y.length, x.length);
  if (n < 20) return null;
  const ys = y.slice(-n);
  const xs = x.slice(-n);
  const mx = mean(xs);
  const my = mean(ys);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  if (sxx === 0) return null;
  return { beta: sxy / sxx, r2: syy === 0 ? 0 : (sxy * sxy) / (sxx * syy) };
}

/** Yıllık oynaklık = günlük getirilerin std'si (örneklem) × √252 (§4.7). */
export function annualVol(returns: number[]): number | null {
  if (returns.length < 10) return null;
  const m = mean(returns);
  const v = returns.reduce((a, r) => a + (r - m) ** 2, 0) / (returns.length - 1);
  return Math.sqrt(v) * Math.sqrt(252);
}

/** 52 hafta zirvesinden uzaklık d = close/max − 1 ve geri dönüş ihtiyacı 1/(1+d) − 1 (§4.7). */
export function fromHigh(close: number, highs: number[]): { high: number; d: number; recover: number } | null {
  const high = Math.max(close, ...highs.filter((h) => Number.isFinite(h)));
  if (!(high > 0)) return null;
  const d = close / high - 1;
  return { high, d, recover: 1 / (1 + d) - 1 };
}

/**
 * Sabit ağırlıklı portföy getirisi (§4.7): bugünkü ağırlıklarla geriye doğru.
 * Bir günde verisi olmayan hisse o gün dışarıda kalır, kalan ağırlıklar yeniden ölçeklenir.
 */
export function weightedReturns(dates: string[], series: { weight: number; returns: Map<string, number> }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const d of dates) {
    let w = 0;
    let r = 0;
    for (const s of series) {
      const x = s.returns.get(d);
      if (x == null) continue;
      w += s.weight;
      r += s.weight * x;
    }
    if (w > 0) out.set(d, r / w);
  }
  return out;
}
