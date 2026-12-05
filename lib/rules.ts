import { and, eq } from "drizzle-orm";
import type { DB } from "./db/client";
import { rules } from "./db/schema";
import type { Scope } from "./engine";
import type { Risk } from "./risk";
import { sectorLabel } from "./sectors";

/** Kurallarım (§9.7): kapsam başına sınırlar. Değerler oran (0,2 = %20) ya da beta sayısıdır. */
export const RULES = [
  { key: "maxPosition", group: "Portföy dağılımı", label: "Tek hissede en çok", unit: "pct", min: 0.05, max: 0.6, step: 0.01, def: 0.2 },
  { key: "maxSector", group: "Portföy dağılımı", label: "Tek sektörde en çok", unit: "pct", min: 0.1, max: 1, step: 0.05, def: 0.5 },
  { key: "minCash", group: "Portföy dağılımı", label: "Nakitte en az", unit: "pct", min: 0, max: 0.5, step: 0.01, def: 0.05 },
  { key: "maxBeta", group: "Piyasa hassasiyeti", label: "Beta en çok", unit: "num", min: 0.5, max: 2.5, step: 0.05, def: 1.3 },
  { key: "stopLoss", group: "Her pozisyon için (maliyetten bugüne)", label: "Zarar sınırım", unit: "pct", min: 0.05, max: 0.6, step: 0.01, def: 0.2 },
  { key: "takeProfit", group: "Her pozisyon için (maliyetten bugüne)", label: "Kâr sınırım", unit: "pct", min: 0.1, max: 3, step: 0.05, def: 1 },
  { key: "maxStockClass", group: "Varlık sınıfları (aile)", label: "Hisse en çok", unit: "pct", min: 0.1, max: 1, step: 0.05, def: 0.7, family: true },
  { key: "minGold", group: "Varlık sınıfları (aile)", label: "Altın en az", unit: "pct", min: 0, max: 0.5, step: 0.01, def: 0.1, family: true },
  { key: "minTlLiquidity", group: "Varlık sınıfları (aile)", label: "Mevduat + fon (TL likidite) en az", unit: "pct", min: 0, max: 0.5, step: 0.01, def: 0.1, family: true },
] as const;

export type RuleKey = (typeof RULES)[number]["key"];
export type RuleSet = Partial<Record<RuleKey, number>>;

export const ruleScope = (s: Scope) => (s.kind === "family" ? "family" : `owner:${s.ownerId}`);
export const rulesFor = (s: Scope) => RULES.filter((r) => !("family" in r) || s.kind === "family");

/** Açık kurallar (kapalı ya da değersiz olanlar yok sayılır). */
export function getRules(db: DB, scope: Scope): RuleSet {
  const out: RuleSet = {};
  for (const r of db.select().from(rules).where(eq(rules.scope, ruleScope(scope))).all()) {
    if (r.enabled && r.value != null && RULES.some((x) => x.key === r.key)) out[r.key as RuleKey] = Number(r.value);
  }
  return out;
}

/** Tüm kuralları yazar: verilmeyen anahtar "kural yok" olur. */
export function saveRules(db: DB, scope: Scope, set: RuleSet) {
  const sc = ruleScope(scope);
  db.transaction((tx) => {
    for (const r of rulesFor(scope)) {
      const v = set[r.key];
      const ok = v != null && Number.isFinite(v) && v >= r.min && v <= r.max;
      const row = { scope: sc, key: r.key, value: ok ? String(v) : null, enabled: ok };
      tx.insert(rules).values(row).onConflictDoUpdate({ target: [rules.scope, rules.key], set: { value: row.value, enabled: row.enabled } }).run();
    }
  });
  return getRules(db, scope);
}

export const removeRule = (db: DB, scope: Scope, key: RuleKey) =>
  db.update(rules).set({ enabled: false }).where(and(eq(rules.scope, ruleScope(scope)), eq(rules.key, key))).run();

export interface Violation {
  key: RuleKey;
  label: string;
  /** "NVDA %33,7 > sınır %20" gibi kısa açıklama */
  detail: string;
  ticker?: string;
}

const p = (v: number, d = 1) => `${v < 0 ? "−" : ""}%${new Intl.NumberFormat("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d }).format(Math.abs(v) * 100)}`;
const n2 = (v: number) => new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);

export interface ClassShares {
  stock: number;
  gold: number;
  tlLiquidity: number;
}

/** Şu anki değerler (kural sayfasında kaydırıcının altında "şu an" olarak gösterilir). */
export function actuals(risk: Risk | null, classes: ClassShares | null): Partial<Record<RuleKey, { value: number; text: string }>> {
  const out: Partial<Record<RuleKey, { value: number; text: string }>> = {};
  if (risk?.maxPosition) out.maxPosition = { value: risk.maxPosition.share, text: `${risk.maxPosition.ticker} ${p(risk.maxPosition.share)}` };
  if (risk?.maxSector) out.maxSector = { value: risk.maxSector.share, text: `${sectorLabel(risk.maxSector.sector)} ${p(risk.maxSector.share)}` };
  if (risk) out.minCash = { value: risk.cashShare, text: p(risk.cashShare) };
  if (risk?.beta) out.maxBeta = { value: risk.beta.value, text: n2(risk.beta.value) };
  const pos = risk?.portfolio.positions ?? [];
  const worst = pos.slice().sort((a, b) => a.unrealizedPct.comparedTo(b.unrealizedPct))[0];
  const best = pos.slice().sort((a, b) => b.unrealizedPct.comparedTo(a.unrealizedPct))[0];
  if (worst) out.stopLoss = { value: -worst.unrealizedPct.toNumber(), text: `en kötü ${worst.ticker} ${p(worst.unrealizedPct.toNumber())}` };
  if (best) out.takeProfit = { value: best.unrealizedPct.toNumber(), text: `en iyi ${best.ticker} +${p(best.unrealizedPct.toNumber())}` };
  if (classes) {
    out.maxStockClass = { value: classes.stock, text: p(classes.stock) };
    out.minGold = { value: classes.gold, text: p(classes.gold) };
    out.minTlLiquidity = { value: classes.tlLiquidity, text: p(classes.tlLiquidity) };
  }
  return out;
}

/** Kural ihlalleri (§9.7). Skoru değiştirmez, ayrıca gösterilir. */
export function evaluateRules(set: RuleSet, risk: Risk | null, classes: ClassShares | null): Violation[] {
  const v: Violation[] = [];
  const label = (k: RuleKey) => RULES.find((r) => r.key === k)!.label;
  if (risk) {
    if (set.maxPosition != null)
      for (const x of risk.positions.filter((x) => x.weight > set.maxPosition!))
        v.push({ key: "maxPosition", label: label("maxPosition"), ticker: x.ticker, detail: `${x.ticker} ${p(x.weight)} > sınır ${p(set.maxPosition, 0)}` });
    if (set.maxSector != null)
      for (const s of risk.sectors.filter((s) => s.sector !== "ETF" && s.sector !== "Bilinmiyor" && s.share > set.maxSector!))
        v.push({ key: "maxSector", label: label("maxSector"), detail: `${sectorLabel(s.sector)} ${p(s.share)} > sınır ${p(set.maxSector, 0)}` });
    if (set.minCash != null && risk.cashShare < set.minCash)
      v.push({ key: "minCash", label: label("minCash"), detail: `Nakit ${p(risk.cashShare)} < en az ${p(set.minCash, 0)}` });
    if (set.maxBeta != null && risk.beta && risk.beta.value > set.maxBeta)
      v.push({ key: "maxBeta", label: label("maxBeta"), detail: `Beta ${n2(risk.beta.value)} > sınır ${n2(set.maxBeta)}` });
    for (const x of risk.portfolio.positions) {
      const u = x.unrealizedPct.toNumber();
      if (set.stopLoss != null && u < -set.stopLoss)
        v.push({ key: "stopLoss", label: label("stopLoss"), ticker: x.ticker, detail: `${x.ticker} maliyetten ${p(u)} (sınır ${p(-set.stopLoss, 0)})` });
      if (set.takeProfit != null && u > set.takeProfit)
        v.push({ key: "takeProfit", label: label("takeProfit"), ticker: x.ticker, detail: `${x.ticker} maliyetten +${p(u)} (sınır +${p(set.takeProfit, 0)})` });
    }
  }
  if (classes) {
    if (set.maxStockClass != null && classes.stock > set.maxStockClass)
      v.push({ key: "maxStockClass", label: label("maxStockClass"), detail: `Hisse ${p(classes.stock)} > sınır ${p(set.maxStockClass, 0)}` });
    if (set.minGold != null && classes.gold < set.minGold) v.push({ key: "minGold", label: label("minGold"), detail: `Altın ${p(classes.gold)} < en az ${p(set.minGold, 0)}` });
    if (set.minTlLiquidity != null && classes.tlLiquidity < set.minTlLiquidity)
      v.push({ key: "minTlLiquidity", label: label("minTlLiquidity"), detail: `Mevduat + fon ${p(classes.tlLiquidity)} < en az ${p(set.minTlLiquidity, 0)}` });
  }
  return v;
}

/** Genel Bakış dağılımından sınıf payları. */
export function classShares(allocation: { key: string; value: number }[]): ClassShares | null {
  const total = allocation.reduce((a, x) => a + x.value, 0);
  if (!(total > 0)) return null;
  const get = (k: string) => allocation.filter((x) => x.key === k).reduce((a, x) => a + x.value, 0) / total;
  return { stock: get("stock"), gold: get("gold"), tlLiquidity: get("deposit") + get("fund") };
}
