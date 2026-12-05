/**
 * Mevduat stopajı varsayılanları (§4.15). Oranlar dönem dönem değişir: burada yalnız formun
 * ön-doldurduğu değer var, her mevduatta kullanıcı düzenleyebilir. [VARSAYIM: 2026 sonu için
 * TL mevduatta vadeye göre; bankanın dekontundaki oran esastır.]
 */
export const DEPOSIT_WITHHOLDING_DEFAULTS: { maxDays: number; rate: string; label: string }[] = [
  { maxDays: 182, rate: "0.175", label: "6 aya kadar" },
  { maxDays: 365, rate: "0.15", label: "1 yıla kadar" },
  { maxDays: Infinity, rate: "0.10", label: "1 yıldan uzun" },
];

export const USD_DEPOSIT_WITHHOLDING_DEFAULT = "0.25";

export function defaultWithholding(termDays: number, currency: "TRY" | "USD" = "TRY"): string {
  if (currency === "USD") return USD_DEPOSIT_WITHHOLDING_DEFAULT;
  return DEPOSIT_WITHHOLDING_DEFAULTS.find((r) => termDays <= r.maxDays)!.rate;
}
