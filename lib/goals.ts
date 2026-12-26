import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import type { DB } from "./db/client";
import { goals, owners } from "./db/schema";
import { ASSET_CLASSES, ZERO, addDays, sum, type AssetClass, type Scope } from "./engine";
import { mixOf, monthsUntil, type Mix } from "./goal-math";
import { LedgerError, audit, date, istanbulToday, plainDecimal } from "./ledger-write";
import { parseScope, scopeKey } from "./prefs";
import { scopeSeries } from "./snapshots";

export type Goal = typeof goals.$inferSelect;

export const GOAL_ICONS = ["target", "home", "school", "car", "plane", "umbrella"] as const;

export const goalSchema = z.object({
  name: z.string().trim().min(1, "Hedefe bir ad ver").max(60, "Ad en çok 60 karakter"),
  icon: z.enum(GOAL_ICONS).catch("target"),
  target: plainDecimal.refine((v) => Number(v) > 0, "Hedef tutarı yaz"),
  currency: z.enum(["TRY", "USD"]),
  targetDate: date,
  scope: z.string().regex(/^(family|owner:.+)$/, "Kimin hedefi olduğunu seç"),
  basis: z.enum(["all", ...ASSET_CLASSES]),
  sharePct: z.coerce.number().int("Pay tam sayı olmalı").min(1, "Pay en az %1").max(100, "Pay en çok %100"),
  monthly: plainDecimal.refine((v) => Number(v) >= 0, "Aylık birikim eksi olamaz"),
});
export type GoalForm = z.input<typeof goalSchema>;

function parse(db: DB, form: GoalForm) {
  const r = goalSchema.safeParse(form);
  if (!r.success) throw new LedgerError(r.error.issues[0].message);
  if (r.data.targetDate <= istanbulToday()) throw new LedgerError("Hedef tarihi ileride olmalı");
  const sc = parseScope(r.data.scope);
  if (sc.kind === "owner" && !db.select().from(owners).where(eq(owners.id, sc.ownerId)).get()) throw new LedgerError("Kişi bulunamadı");
  return r.data;
}

export function addGoal(db: DB, form: GoalForm, source = "form"): number {
  const row = db.insert(goals).values(parse(db, form)).returning().get();
  audit(db, "goals", row.id, "INSERT", null, row, source);
  return row.id;
}

const find = (db: DB, id: number) => {
  const g = db.select().from(goals).where(eq(goals.id, id)).get();
  if (!g) throw new LedgerError("Hedef bulunamadı");
  return g;
};

export function updateGoal(db: DB, id: number, form: GoalForm, source = "form") {
  const before = find(db, id);
  const after = db.update(goals).set(parse(db, form)).where(eq(goals.id, id)).returning().get();
  audit(db, "goals", id, "UPDATE", before, after, source);
}

/** Kaydırıcıdan yalnız aylık birikim. */
export function setGoalMonthly(db: DB, id: number, monthly: number, source = "form") {
  const before = find(db, id);
  if (!Number.isFinite(monthly) || monthly < 0) throw new LedgerError("Aylık birikim geçersiz");
  const after = db.update(goals).set({ monthly: String(Math.round(monthly)) }).where(eq(goals.id, id)).returning().get();
  audit(db, "goals", id, "UPDATE", before, after, source);
}

export function deleteGoal(db: DB, id: number, source = "form") {
  const before = find(db, id);
  db.delete(goals).where(eq(goals.id, id)).run();
  audit(db, "goals", id, "DELETE", before, null, source);
}

export interface GoalView {
  goal: Goal;
  owner: { short: string; color: string } | null;
  /** Hedefe sayılan bugünkü birikim (son değer kaydı), hedefin para biriminde. Değer kaydı yoksa null. */
  current: number | null;
  target: number;
  monthly: number;
  months: number;
  mix: Mix;
  /** Son 12 ayda (kayıt daha kısaysa o sürede) ayda ortalama eklenen; yalnız "tüm birikim" hedeflerinde */
  pace: number | null;
}

const scopeOfGoal = (g: Goal): Scope => parseScope(g.scope);

export function goalViews(db: DB, today = istanbulToday()): GoalView[] {
  const os = new Map(db.select().from(owners).all().map((o) => [o.id, o]));
  return db
    .select()
    .from(goals)
    .orderBy(asc(goals.targetDate), asc(goals.id))
    .all()
    .map((goal) => {
      const scope = scopeOfGoal(goal);
      const o = scope.kind === "owner" ? os.get(scope.ownerId) : undefined;
      const s = scopeSeries(db, scope, goal.currency);
      const last = s.at(-1);
      const basis = goal.basis as AssetClass | "all";
      const parts = Object.fromEntries(ASSET_CLASSES.map((k) => [k, last?.parts?.[k].toNumber() ?? 0])) as Record<AssetClass, number>;
      const value = basis === "all" ? last?.value : last?.parts?.[basis];
      const share = goal.sharePct / 100;
      return {
        goal,
        owner: o ? { short: o.short, color: o.color } : null,
        current: last ? Math.max(0, (value ?? ZERO).toNumber()) * share : null,
        target: Number(goal.target),
        monthly: Number(goal.monthly),
        months: monthsUntil(today, goal.targetDate),
        mix: basis === "all" ? mixOf(parts) : mixOf({ [basis]: 1 }),
        pace: basis === "all" ? pace(s, today, share) : null,
      };
    });
}

/** Ayda ortalama eklenen para. "Zaten vardı" kayıtları birikim temposu değildir, sayılmaz. */
function pace(s: ReturnType<typeof scopeSeries>, today: string, share: number): number | null {
  if (s.length < 2) return null;
  const from = addDays(today, -365);
  const rows = s.slice(1).filter((p) => p.date > from);
  const start = s[0].date > from ? s[0].date : from;
  const months = (Date.parse(today) - Date.parse(start)) / (86_400_000 * 30.44);
  if (months < 1 || !rows.length) return null;
  return (sum(rows.map((p) => p.flow)).toNumber() / months) * share;
}

/** Aynı birikimin %100'ünden fazlası hedeflere bölünmüşse bu birikimlerin anahtarları (aynı para iki kez sayılıyor). */
export function overbooked(views: { goal: Pick<Goal, "scope" | "basis" | "sharePct"> }[]): Set<string> {
  const m = new Map<string, number>();
  for (const { goal: g } of views) m.set(`${g.scope}|${g.basis}`, (m.get(`${g.scope}|${g.basis}`) ?? 0) + g.sharePct);
  return new Set([...m].filter(([, v]) => v > 100).map(([k]) => k));
}

/** Seçili kapsamda gösterilecek hedefler: ailede hepsi, kişide yalnız onunkiler. */
export const inScope = (v: GoalView, scope: Scope) => scope.kind === "family" || v.goal.scope === scopeKey(scope);
