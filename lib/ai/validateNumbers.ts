/**
 * Sayı doğrulayıcı (§7 altın kural): modelin yazdığı her sayı girdide geçmeli.
 * Türkçe biçim beklenir ("1.234,56", "%12,3", "−%6,6"); ondalık basamak sayısına
 * göre yuvarlanmış eşleşme kabul edilir. Kesirler yüzde olarak da (×100) aranır.
 */

const SMALL_INT = 12; // "3 hisse", "2 bölüm" gibi küçük sayımlar serbest
/** Yöntem adlarında geçen sabitler: 52 haftalık, SMA20/50/200, 30 haftalık, RSI 14, 60/120/252 gün */
const METHOD_CONSTANTS = new Set([14, 20, 26, 30, 50, 52, 60, 120, 200, 252]);

/** Metindeki sayı jetonlarını (değer, ondalık basamak) olarak çıkarır. */
export function extractNumbers(text: string): { raw: string; value: number; decimals: number }[] {
  const out: { raw: string; value: number; decimals: number }[] = [];
  for (const m of text.matchAll(/\d+(?:[.,]\d+)*/g)) {
    const raw = m[0];
    let s = raw;
    let decimals = 0;
    const lastComma = s.lastIndexOf(",");
    if (lastComma >= 0) {
      // Türkçe: virgül ondalık, nokta binlik
      decimals = s.length - lastComma - 1;
      s = s.slice(0, lastComma).replace(/[.,]/g, "") + "." + s.slice(lastComma + 1);
    } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
      s = s.replace(/\./g, ""); // 1.234 → 1234
    } else if (s.includes(".")) {
      // İngilizce ondalık (model kaçırırsa) ya da tarih parçaları: noktalarla böl
      const parts = s.split(".");
      if (parts.length === 2) decimals = parts[1].length;
      else {
        for (const p of parts) out.push({ raw: p, value: Number(p), decimals: 0 });
        continue;
      }
    }
    out.push({ raw, value: Number(s), decimals });
  }
  return out;
}

/** Girdideki tüm sayılar: sayısal yapraklar ve metin içindeki rakam dizileri. */
export function payloadNumbers(payload: unknown): number[] {
  const set = new Set<number>();
  const add = (n: number) => {
    if (!Number.isFinite(n)) return;
    set.add(Math.abs(n));
    set.add(Math.abs(n * 100));
  };
  const walk = (v: unknown) => {
    if (typeof v === "number") add(v);
    else if (typeof v === "string") {
      if (/^-?\d+(\.\d+)?$/.test(v.trim())) add(Number(v));
      for (const m of v.matchAll(/\d+(?:\.\d+)?/g)) set.add(Number(m[0]));
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(payload);
  return [...set];
}

const roundTo = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;

/** Girdide karşılığı olmayan sayılar (boşsa yanıt geçer). */
export function unknownNumbers(text: string, payload: unknown, known: number[] = payloadNumbers(payload)): string[] {
  const bad: string[] = [];
  for (const t of extractNumbers(text)) {
    if (t.decimals === 0 && (t.value <= SMALL_INT || METHOD_CONSTANTS.has(t.value))) continue;
    const ok = known.some((p) => {
      if (Math.abs(roundTo(p, t.decimals) - t.value) < 1e-9) return true;
      // binlik yuvarlama: "12 bin", "1,2 milyon" yerine kabaca eşleşme
      return Math.abs(p - t.value) <= Math.max(Math.abs(p) * 0.005, 0.5 * 10 ** -t.decimals);
    });
    if (!ok) bad.push(t.raw);
  }
  return [...new Set(bad)];
}

/** Yanıt nesnesindeki tüm metinleri birleştirir. */
export function textsOf(v: unknown): string {
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return v.map(textsOf).join("\n");
  if (v && typeof v === "object") return Object.values(v).map(textsOf).join("\n");
  return "";
}
