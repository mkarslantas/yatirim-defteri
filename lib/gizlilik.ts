/**
 * Rakamları gizle (banka uygulamalarındaki göz düğmesi). Seçim cihazda bir çerezde tutulur; ekrandaki
 * tutarlar `lib/gizlilik-dom.ts` ile, telefona giden bildirimler `lib/push.ts` ile bu modülden maskelenir.
 *
 * Neyi gizler: para tutarları (₺, $, TL, USD, dolar, lira; "1,2M ₺", "$12B", "12 bin TL" gibi kısaltmalar
 * dahil), adetler ("12 adet", "444 g", "12 × 230 $") ve `data-gizle` işaretli alanlardaki tüm sayılar.
 * Neyi gizlemez: yüzdeler (%12,3), tarihler, saatler, skorlar. Yüzdeler servetin büyüklüğünü söylemez,
 * ama gidişatı görmek için gerekir; banka uygulamaları da yalnız bakiyeyi gizler.
 */

export const GIZLI_COOKIE = "yd_gizli";
export const MASK = "****";

const NUM = String.raw`[−+-]?\d(?:[\d.,]*\d)?`;
const SCALE = String.raw`(?:[\s ]?(?:milyar|milyon|bin|mn|mr|[MBK])(?![\p{L}\d]))?`;
const CUR_AFTER = String.raw`(?:₺|\$|TL|USDT|USD|TRY|dolar\p{L}*|lira\p{L}*)(?![\p{L}\d])`;
const CUR_BEFORE = String.raw`(?:\$|₺|USD|TL)`;
const UNIT = String.raw`(?:adet|lot|gram|gr|g|ons)(?![\p{L}\d])`;

/** Eşleşmede yalnız sayı kısmı (işaret ve kısaltma dahil) maskelenir; para birimi ve birim kalır. */
const AMOUNT = new RegExp(
  [
    // "1.234,56 $", "−12 ₺", "1,2M ₺", "12 bin TL", "3.200 dolar"
    String.raw`(?<![%\p{L}\d.,])(?<n>${NUM}${SCALE})[\s ]?${CUR_AFTER}`,
    // "$1.234", "$1,2M", "₺12 bin", "USD 1.200"
    String.raw`(?<![\p{L}\d])${CUR_BEFORE}[\s ]?(?<p>${NUM}${SCALE})(?![\d%])`,
    // "12 adet", "444 g", "0,5 ons"
    String.raw`(?<![%\p{L}\d.,])(?<u>${NUM})[\s ]?${UNIT}`,
    // "12 × 230 $", "12 @ 230 $" (adet × fiyat)
    String.raw`(?<![%\p{L}\d.,])(?<x>${NUM})(?=[\s ]?[×@])`,
  ].join("|"),
  "gu",
);

const ANY_NUMBER = new RegExp(String.raw`${NUM}`, "gu");

/** Maskelenecek [başlangıç, bitiş) aralıkları. `all`: metindeki her sayı. */
export function maskRanges(text: string, all = false): [number, number][] {
  const out: [number, number][] = [];
  if (!/\d/.test(text)) return out;
  if (all) {
    for (const m of text.matchAll(ANY_NUMBER)) out.push([m.index, m.index + m[0].length]);
    return out;
  }
  for (const m of text.matchAll(AMOUNT)) {
    const g = m.groups ?? {};
    const part = g.n ?? g.p ?? g.u ?? g.x;
    if (part == null) continue;
    const start = m.index + m[0].indexOf(part);
    out.push([start, start + part.length]);
  }
  return out;
}

/** Tutarları `****` yapar: "1.234,56 $" → "**** $", "%12,3" olduğu gibi kalır. */
export function maskText(text: string, all = false): string {
  const r = maskRanges(text, all);
  if (!r.length) return text;
  let s = "";
  let last = 0;
  for (const [a, b] of r) {
    s += text.slice(last, a) + MASK;
    last = b;
  }
  return s + text.slice(last);
}

/**
 * Yan yana duran metin parçalarını (React `{adet} @ {fiyat}` gibi yazınca ayrı düğümler oluşur) birlikte
 * okuyup her parçanın maskeli hâlini döndürür. Bir tutar iki parçaya bölünmüşse yıldızlar ilk parçaya yazılır.
 */
export function maskPieces(pieces: string[], all = false): string[] {
  const joined = pieces.join("");
  const ranges = maskRanges(joined, all);
  if (!ranges.length) return pieces;
  // Aralıklar UTF-16 indeksi; bu yüzden kod noktasına değil UTF-16 birimine bölünür.
  const rep = joined.split("");
  for (const [a, b] of ranges) {
    rep[a] = MASK;
    for (let i = a + 1; i < b; i++) rep[i] = "";
  }
  const out: string[] = [];
  let pos = 0;
  for (const p of pieces) {
    out.push(rep.slice(pos, pos + p.length).join(""));
    pos += p.length;
  }
  return out;
}

// ── Telefon bildirimleri ─────────────────────────────────────────────────────────────────────

/** Rakamları gizli olan cihazların Web Push adresleri (app_settings). */
export const PUSH_GIZLI_KEY = "push_gizli";
