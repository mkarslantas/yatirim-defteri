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
 * Fiziki altın birimlerinin has altın içeriği (gram, 24 ayar karşılığı). Ziynet: çeyrek 1,754 g,
 * yarım 3,508 g, tam 7,016 g, ikibuçukluk 17,54 g, beşli 35,08 g × 0,916 (22 ayar).
 * Ata/Reşat (Cumhuriyet) lirası 7,216 g × 0,9166. Yaklaşıktır; kuyumcu fiyatı farklıysa
 * Altın sayfasından birim fiyatı elle girilir (gold_price_overrides).
 */
export const GOLD_UNITS: Record<string, { label: string; fineGrams: string }> = {
  XAU_GRAM: { label: "Gram altın (24 ayar)", fineGrams: "1" },
  /** Külçe ve paketli gram altın (995/1000): 100 g, 20 g, 1 g… adet yerine gram girilir. */
  XAU_995_GRAM: { label: "Külçe / gram altın (995)", fineGrams: "0.995" },
  XAU_CEYREK: { label: "Çeyrek altın", fineGrams: "1.6067" },
  XAU_YARIM: { label: "Yarım altın", fineGrams: "3.2133" },
  XAU_TAM: { label: "Tam altın", fineGrams: "6.4267" },
  XAU_IKIBUCUK: { label: "İkibuçukluk (gremse)", fineGrams: "16.0666" },
  XAU_BESLI: { label: "Beşli altın", fineGrams: "32.1333" },
  XAU_ATA: { label: "Ata / Reşat lira", fineGrams: "6.6142" },
  XAU_ATA_BESLI: { label: "Ata beşli", fineGrams: "33.0709" },
  XAU_22K_GRAM: { label: "22 ayar (gram, bilezik)", fineGrams: "0.9160" },
  XAU_18K_GRAM: { label: "18 ayar (gram)", fineGrams: "0.7500" },
  XAU_14K_GRAM: { label: "14 ayar (gram)", fineGrams: "0.5850" },
};

/** Bir altın biriminin TL değeri. */
export function goldUnitTry(unit: string, gramTry: Decimal.Value): Decimal {
  const u = GOLD_UNITS[unit];
  if (!u) throw new Error(`Bilinmeyen altın birimi: ${unit}`);
  return D(gramTry).times(u.fineGrams);
}
