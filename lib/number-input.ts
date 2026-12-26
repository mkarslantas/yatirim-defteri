/**
 * Elle yazılan sayıların okunması (tr-TR). Sunucu ve tarayıcı aynı kuralı kullanır.
 *
 * - "1.234,56", "1234,56" → 1234.56 (virgül ondalık)
 * - "250.000", "1.234.567" → binlik nokta. "0.125" binlik olamaz (binlik grup 0 ile başlamaz): ondalık okunur.
 * - "12.5", "1.912345" → ondalık nokta
 * - "1,234.56" (ABD biçimi) ve "1.2.3" gibi belirsiz yazımlar okunmaz (null).
 */
const TR_DECIMAL = /^(?:[1-9]\d{0,2}(?:\.\d{3})+|\d+),\d+$/;
const GROUPED = /^[1-9]\d{0,2}(?:\.\d{3})+$/;
const PLAIN = /^\d+(?:\.\d+)?$/;

/** Yazılan sayıyı noktalı ondalık metne çevirir ("1.234,56" → "1234.56"). Okunamazsa null. İşaret kabul etmez. */
export function parseTrNumber(raw: string): string | null {
  const v = raw.trim();
  if (TR_DECIMAL.test(v)) return v.replace(/\./g, "").replace(",", ".");
  if (GROUPED.test(v)) return v.replace(/\./g, "");
  return PLAIN.test(v) ? v : null;
}

/** Hesaplanmış / okunmuş ondalık metni ("4472.024") yeniden okunabilecek biçime çevirir ("4472,024"): nokta binlik sanılmaz. */
export const toTrInput = (v: string | number) => String(v).replace(".", ",");
