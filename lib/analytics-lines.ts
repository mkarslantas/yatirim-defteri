/** Analitik çizgileri: sunucu (lib/analytics) ve istemci (components/Analitik) birlikte kullanır. */
export type LineKey = "pTRY" | "pUSD" | "usd" | "gold" | "spx" | "ndx";

export const LINES: {
  key: LineKey;
  label: string;
  color: string;
  unit: "₺" | "$";
}[] = [
  { key: "pTRY", label: "Portföy (₺)", color: "var(--accent)", unit: "₺" },
  { key: "pUSD", label: "Portföy ($)", color: "#4cd3e0", unit: "$" },
  { key: "usd", label: "Dolar", color: "var(--up)", unit: "₺" },
  { key: "gold", label: "Gram altın", color: "var(--amber)", unit: "₺" },
  { key: "spx", label: "S&P 500", color: "var(--seafoam)", unit: "$" },
  { key: "ndx", label: "Nasdaq-100", color: "#e46fd8", unit: "$" },
];
