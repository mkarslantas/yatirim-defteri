import { D, Decimal } from "./decimal";
import type { Currency } from "./types";

/** Tarih → USDTRY kuru. */
export type FxSeries = { date: string; rate: Decimal.Value }[];

/** O gün ya da öncesindeki son kur (hafta sonu/tatilde son iş günü, §4.14). */
export function rateOn(series: FxSeries, date: string): Decimal {
  let best: FxSeries[number] | undefined;
  for (const r of series) if (r.date <= date && (!best || r.date > best.date)) best = r;
  if (!best) throw new Error(`${date} için USDTRY kuru yok`);
  return D(best.rate);
}

/** Tutarı gösterim para birimine çevirir (§4.14 toDisplay). */
export function toDisplay(amount: Decimal.Value, from: Currency, to: Currency, date: string, fx: FxSeries): Decimal {
  if (from === to) return D(amount);
  const r = rateOn(fx, date);
  return from === "USD" ? D(amount).times(r) : D(amount).div(r);
}
