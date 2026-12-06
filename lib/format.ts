import type { Decimal } from "./engine/decimal";

type N = Decimal | number;
const toNum = (v: N) => (typeof v === "number" ? v : v.toNumber());

/** `156,67 $` — tr-TR biçimi, sembol sonda (§0). */
export function money(v: N, currency: "USD" | "TRY" = "USD", digits = 2, signed = false): string {
  const n = toNum(v);
  const s = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Math.abs(n));
  const sign = n < 0 && s.replace(/[0,.]/g, "") !== "" ? "−" : signed && n > 0 ? "+" : "";
  return `${sign}${s} ${currency === "USD" ? "$" : "₺"}`;
}

/**
 * Büyük tutar için kısa yazım: 1 milyon ve üstü `18,73 M ₺`, 10 bin ve üstü TL'de `367,6 B ₺` (bin), dolarda
 * `367,6 K $` (thousand); altı tam.
 * Dar kutulara sığmayan toplamlar içindir; tam tutar yanında ayrıca gösterilmeli.
 */
export function moneyShort(v: N, currency: "USD" | "TRY" = "USD"): string {
  const n = toNum(v);
  const a = Math.abs(n);
  if (a < 1e4) return money(n, currency, 0);
  const [div, d, unit] = a >= 1e6 ? [1e6, 2, "M"] : [1e3, 1, currency === "USD" ? "K" : "B"];
  const s = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d }).format(a / div);
  return `${n < 0 ? "−" : ""}${s} ${unit} ${currency === "USD" ? "$" : "₺"}`;
}

/** Değerin işaretine göre renk sınıfı */
export const tone = (v: N | null | undefined) => (v == null ? "" : toNum(v) < 0 ? "text-down" : toNum(v) > 0 ? "text-up" : "");

/** `%35,3` */
export function pct(v: N, digits = 1, signed = false): string {
  const n = toNum(v) * 100;
  const s = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Math.abs(n));
  const sign = n < 0 ? "−" : signed && n > 0 ? "+" : "";
  return `${sign}%${s}`;
}

export function qty(v: N): string {
  return new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 4 }).format(toNum(v));
}

/** "2026-10-29" → "29.10.2026" (kısa: "29.10.26") */
/** "4 Ara" biçiminde gün */
export const trDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("tr-TR", { day: "numeric", month: "short", timeZone: "UTC" });

export function trDate(iso: string, short = false): string {
  const [y, m, d] = iso.split("-");
  return y && m && d ? `${d}.${m}.${short ? y.slice(2) : y}` : iso;
}
