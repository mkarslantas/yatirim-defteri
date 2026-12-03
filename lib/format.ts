import type { Decimal } from "./engine/decimal";

type N = Decimal | number;
const toNum = (v: N) => (typeof v === "number" ? v : v.toNumber());

/** `156,67 $` — tr-TR biçimi, sembol sonda (§0). */
export function money(v: N, currency: "USD" | "TRY" = "USD", digits = 2): string {
  const s = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(toNum(v));
  return `${s} ${currency === "USD" ? "$" : "₺"}`;
}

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
