import { D, Decimal, ZERO } from "./decimal";

export interface PeriodInput {
  /** Dönem başlangıcından önceki son kapsam değeri */
  vStart: Decimal.Value;
  /** Bugünkü değer */
  vEnd: Decimal.Value;
  /** Dönem içindeki net dış akış (yatırılan − çekilen) */
  netFlow: Decimal.Value;
  /** Dönem içinde OPEN / açılış bakiyesiyle eklenen değer */
  openingAdded: Decimal.Value;
}

export interface PeriodResult {
  profit: Decimal;
  base: Decimal;
  pct: Decimal;
}

/**
 * Dönem performansı (§4.4):
 *   kâr   = V_son − V_başlangıç − NetDışAkış − AçılışEklenen
 *   yüzde = kâr / (V_başlangıç + max(0, NetDışAkış) + AçılışEklenen)
 */
export function periodReturn(p: PeriodInput): PeriodResult {
  const flow = D(p.netFlow);
  const opening = D(p.openingAdded);
  const profit = D(p.vEnd).minus(p.vStart).minus(flow).minus(opening);
  const base = D(p.vStart).plus(Decimal.max(ZERO, flow)).plus(opening);
  return { profit, base, pct: base.isZero() ? ZERO : profit.div(base) };
}

/** Yüzdeyi verilen kâr ve bileşenlerden hesaplar (kaynak doğrulaması için). */
export function pctFromProfit(profit: Decimal.Value, vStart: Decimal.Value, netFlow: Decimal.Value, openingAdded: Decimal.Value): Decimal {
  const base = D(vStart).plus(Decimal.max(ZERO, D(netFlow))).plus(openingAdded);
  return D(profit).div(base);
}

/** ATH'den uzaklık (§4.4). */
export const fromAth = (vNow: Decimal.Value, series: Decimal.Value[]): Decimal => {
  const ath = series.reduce<Decimal>((m, v) => Decimal.max(m, D(v)), D(vNow));
  return D(vNow).div(ath).minus(1);
};
