import { RulesForm } from "@/components/RulesForm";
import { getDb } from "@/lib/db/client";
import { getOverview } from "@/lib/family";
import { getPrefs } from "@/lib/prefs";
import { getRisk } from "@/lib/risk";
import { actuals, classShares, evaluateRules, getRules, rulesFor } from "@/lib/rules";
import { saveRulesAction } from "@/app/rules-actions";

export const metadata = { title: "Kurallarım" };

export const dynamic = "force-dynamic";

/** Kurallarım (§9.7): kapsam başına (Ben / Eşim / Aile) ayrı sınırlar. */
export default async function RulesPage({ searchParams }: { searchParams: Promise<{ kaydedildi?: string }> }) {
  const { kaydedildi } = await searchParams;
  const { scope, currency } = await getPrefs();
  const db = getDb();
  const [risk, overview] = await Promise.all([getRisk(db, scope, currency).catch(() => null), scope.kind === "family" ? getOverview(db, scope, currency) : null]);
  const classes = overview ? classShares(overview.allocation) : null;
  const set = getRules(db, scope);
  const act = actuals(risk && risk.count ? risk : null, classes);
  const violated = new Set(evaluateRules(set, risk, classes).map((v) => v.key));

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <h1 className="text-lg font-bold">Kurallarım</h1>
        <p className="text-xs text-muted">
          {scope.kind === "family" ? "Aile" : "Seçili kişi"} için kendi sınırların. Üstteki Ben / Eşim / Aile seçimine göre ayrı kural setleri tutulur.
        </p>
      </div>
      {kaydedildi && <div className="rounded-md border border-[var(--up)]/40 bg-[var(--up)]/10 px-3 py-2 text-sm text-up">Kurallar kaydedildi.</div>}
      <RulesForm
        action={saveRulesAction}
        rows={rulesFor(scope).map((r) => ({
          key: r.key,
          group: r.group,
          label: r.label,
          unit: r.unit,
          min: r.min,
          max: r.max,
          step: r.step,
          def: r.def,
          value: set[r.key] ?? null,
          actual: act[r.key]?.text ?? null,
          violated: violated.has(r.key),
        }))}
      />
    </div>
  );
}
