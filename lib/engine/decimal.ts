import Decimal from "decimal.js";

/**
 * Tüm para ve adet hesapları Decimal ile yapılır; yuvarlama yalnız
 * gösterimde ve satış başına gerçekleşen K/Z'de (kuruş) yapılır.
 */
Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export { Decimal };
export type Num = Decimal.Value;

/** Adet karşılaştırmalarında tolerans (§4.1). */
export const EPS = new Decimal("1e-6");

export const D = (v: Num): Decimal => new Decimal(v);
export const ZERO = new Decimal(0);

/** Kuruşa yuvarla (2 hane, yarım yukarı). */
export const round2 = (v: Num): Decimal => D(v).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

export const isZero = (v: Num): boolean => D(v).abs().lte(EPS);

export const sum = (vals: Num[]): Decimal => vals.reduce<Decimal>((a, v) => a.plus(v), ZERO);
