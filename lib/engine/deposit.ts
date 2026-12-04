import { D, Decimal } from "./decimal";

export interface DepositInput {
  principal: Decimal.Value;
  /** Brüt yıllık oran, ör. 0.40 */
  rateAnnual: Decimal.Value;
  /** Stopaj oranı, ör. 0.15. Sabit kodlanmaz; config/tax.ts'den varsayılan gelir. */
  withholdingRate: Decimal.Value;
  dayCount?: number;
  startDate: string;
  maturityDate: string;
}

const DAY_MS = 86_400_000;
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

export interface DepositValue {
  days: number;
  grossInterest: Decimal;
  netInterest: Decimal;
  /** anapara + tahakkuk eden net faiz */
  value: Decimal;
  /** vade sonunda alınacak net tutar */
  maturityNet: Decimal;
}

/** Mevduat değerlemesi (§4.15). */
export function valueDeposit(d: DepositInput, asOf: string): DepositValue {
  const basis = d.dayCount ?? 365;
  const end = asOf < d.maturityDate ? asOf : d.maturityDate;
  const days = Math.max(0, daysBetween(d.startDate, end));
  const termDays = daysBetween(d.startDate, d.maturityDate);
  const p = D(d.principal);
  const keep = D(1).minus(d.withholdingRate);
  const grossInterest = p.times(d.rateAnnual).times(days).div(basis);
  const netInterest = grossInterest.times(keep);
  const maturityNet = p.plus(p.times(d.rateAnnual).times(termDays).div(basis).times(keep));
  return { days, grossInterest, netInterest, value: p.plus(netInterest), maturityNet };
}

/**
 * Otomatik yenileme: yeni dönem aynı oranla, vade sonu NET tutar yeni anapara olarak açılır
 * (konsey kararı; şartname anapara konusunda sessiz).
 */
export function renewDeposit(d: DepositInput): DepositInput {
  const term = daysBetween(d.startDate, d.maturityDate);
  const next = new Date(Date.parse(`${d.maturityDate}T00:00:00Z`) + term * DAY_MS).toISOString().slice(0, 10);
  return { ...d, principal: valueDeposit(d, d.maturityDate).maturityNet, startDate: d.maturityDate, maturityDate: next };
}
