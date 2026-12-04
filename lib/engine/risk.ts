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
