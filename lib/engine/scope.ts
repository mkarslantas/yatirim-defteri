import { D, Decimal, ZERO, sum } from "./decimal";
import type { ShareInput } from "./types";

/** Kapsam: tek sahip ya da aile (§4.16). */
export type Scope = { kind: "family" } | { kind: "owner"; ownerId: string };

export const FULL_BP = 10_000;

export class ShareError extends Error {
  name = "ShareError";
}

/**
 * Her hesap ve her geçerlilik tarihi için payların toplamı tam %100 (10.000 bp) olmalı.
 * Aksi halde kayıt reddedilir (§12).
 */
export function validateShares(shares: ShareInput[]): void {
  const groups = new Map<string, number>();
  for (const s of shares) {
    if (!Number.isInteger(s.shareBp) || s.shareBp <= 0 || s.shareBp > FULL_BP)
      throw new ShareError(`${s.accountId}: pay 1–10.000 baz puan arasında tam sayı olmalı`);
    const k = `${s.accountId}|${s.effectiveFrom}`;
    groups.set(k, (groups.get(k) ?? 0) + s.shareBp);
  }
  for (const [k, total] of groups)
    if (total !== FULL_BP)
      throw new ShareError(`${k.split("|")[0]}: sahip payları toplamı %${total / 100}, %100 olmalı`);
}

/** Hesabın verilen tarihte kapsamdaki ağırlığı (0–1). */
export function weightOf(scope: Scope, accountId: string, date: string, shares: ShareInput[]): Decimal {
  if (scope.kind === "family") return D(1);
  const all = shares.filter((s) => s.accountId === accountId);
  if (!all.length) return ZERO;
  const rows = all.filter((s) => s.effectiveFrom <= date);
  // İlk pay kaydından önceki günler: hesabın açılışı sonradan geriye alınmış olabilir (BES geçmişi,
  // tarihi düzeltilen altın). O günler için ilk pay dağılımı geçerli sayılır.
  const latest = rows.length
    ? rows.reduce((m, s) => (s.effectiveFrom > m ? s.effectiveFrom : m), rows[0].effectiveFrom)
    : all.reduce((m, s) => (s.effectiveFrom < m ? s.effectiveFrom : m), all[0].effectiveFrom);
  const mine = all.filter((s) => s.effectiveFrom === latest && s.ownerId === scope.ownerId);
  return D(sum(mine.map((s) => s.shareBp))).div(FULL_BP);
}

/** Hesap düzeyindeki değerleri (zaten gösterim biriminde) kapsam için ağırlıklı toplar. */
export function aggregate(
  scope: Scope,
  date: string,
  perAccount: { accountId: string; amount: Decimal.Value }[],
  shares: ShareInput[],
): Decimal {
  return sum(perAccount.map((a) => weightOf(scope, a.accountId, date, shares).times(a.amount)));
}

/**
 * Aile içi transfer dahil dış akış (§4.16): her bacak, hesabının kapsamdaki ağırlığıyla sayılır.
 * Aile kapsamında iki bacak birbirini götürür; kişi kapsamında sahipler farklıysa dış akış olur.
 */
export const scopeFlow = aggregate;

/**
 * Kapsamdaki birleşik hisse pozisyonları (§4.16): aynı sembol farklı hesaplarda ise
 * değerler (paylarıyla) toplanır. Dönüş: sembol → değer.
 */
export function combinedHoldings(
  scope: Scope,
  date: string,
  holdings: { accountId: string; ticker: string; value: Decimal.Value }[],
  shares: ShareInput[],
): Map<string, Decimal> {
  const m = new Map<string, Decimal>();
  for (const h of holdings) {
    const w = weightOf(scope, h.accountId, date, shares);
    if (w.isZero()) continue;
    m.set(h.ticker, (m.get(h.ticker) ?? ZERO).plus(w.times(h.value)));
  }
  return m;
}
