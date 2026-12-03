import { D, Decimal } from "./decimal";

export const GRAMS_PER_TROY_OUNCE = "31.1035";

/**
 * Gram altın TL fiyatı (§4.15): ons USD × USDTRY / 31,1035, isteğe bağlı makas düzeltmesiyle.
 * `spreadPct` 0.02 → fiyat %2 aşağı (fiziki/banka alış farkı).
 */
export function gramGoldTry(ounceUsd: Decimal.Value, usdTry: Decimal.Value, spreadPct: Decimal.Value = 0): Decimal {
  return D(ounceUsd).times(usdTry).div(GRAMS_PER_TROY_OUNCE).times(D(1).minus(spreadPct));
}

/**
 * Ziynet altınların has altın içeriği (gram, 24 ayar karşılığı) — fiziki altın için
 * esnek birim. Çeyrek 1,754 g / yarım 3,508 g / tam 7,016 g × 0,916 (22 ayar). Yaklaşıktır.
 */
export const GOLD_UNITS: Record<string, { label: string; fineGrams: string }> = {
  XAU_GRAM: { label: "Gram (24 ayar)", fineGrams: "1" },
  XAU_CEYREK: { label: "Çeyrek altın", fineGrams: "1.6067" },
  XAU_YARIM: { label: "Yarım altın", fineGrams: "3.2133" },
  XAU_TAM: { label: "Tam altın", fineGrams: "6.4267" },
  XAU_22K_GRAM: { label: "22 ayar (gram)", fineGrams: "0.9160" },
};

/** Bir altın biriminin TL değeri. */
export function goldUnitTry(unit: string, gramTry: Decimal.Value): Decimal {
  const u = GOLD_UNITS[unit];
  if (!u) throw new Error(`Bilinmeyen altın birimi: ${unit}`);
  return D(gramTry).times(u.fineGrams);
}
