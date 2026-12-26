import { HedefFormu, HedefKarti, type GoalCardData } from "@/components/Hedefler";
import { getDb } from "@/lib/db/client";
import { ASSET_CLASSES, addDays, type AssetClass } from "@/lib/engine";
import { CLASS_LABELS } from "@/lib/family";
import { goalViews, inScope, overbooked } from "@/lib/goals";
import { istanbulToday } from "@/lib/ledger-write";
import { listOwners } from "@/lib/portfolio";
import { getPrefs } from "@/lib/prefs";

export const metadata = { title: "Hedefler" };

export const dynamic = "force-dynamic";

/** Birikim hedefleri: ilerleme, ulaşma olasılığı ve gereken aylık birikim. */
export default async function GoalsPage({ searchParams }: { searchParams: Promise<{ duzenle?: string }> }) {
  const { duzenle } = await searchParams;
  const { scope } = await getPrefs();
  const db = getDb();
  const today = istanbulToday();
  const all = goalViews(db, today);
  const views = all.filter((v) => inScope(v, scope));
  const over = overbooked(all);
  const edit = all.find((v) => String(v.goal.id) === duzenle)?.goal ?? null;

  return (
    <div className="space-y-4">
      {views.length === 0 && !edit && (
        <p className="max-w-3xl text-muted">
          Birikimin neye doğru gittiğini görün: ev, çocukların okulu, emeklilik. Tutarı ve tarihi yaz; uygulama yüzlerce olası geleceği dener, ulaşma olasılığını ve ayda ne kadar gerektiğini söyler.
        </p>
      )}
      {edit && <HedefFormu key={edit.id} edit={edit} {...formProps(db, today)} />}
      {views.map((v) => (
        <HedefKarti
          key={`${v.goal.id}-${v.goal.monthly}`}
          d={
            {
              id: v.goal.id,
              name: v.goal.name,
              icon: v.goal.icon,
              currency: v.goal.currency,
              target: v.target,
              current: v.current,
              monthly: v.monthly,
              months: v.months,
              today,
              targetDate: v.goal.targetDate,
              mix: v.mix,
              pace: v.pace,
              source: [v.owner?.short ?? "Aile", v.goal.basis === "all" ? null : CLASS_LABELS[v.goal.basis as AssetClass]?.label, v.goal.sharePct < 100 ? `%${v.goal.sharePct} pay` : null].filter(Boolean).join(" · "),
              color: v.owner?.color ?? null,
              shared: over.has(`${v.goal.scope}|${v.goal.basis}`),
            } satisfies GoalCardData
          }
        />
      ))}
      {!edit && <HedefFormu key={`yeni-${all.length}`} edit={null} {...formProps(db, today)} />}
      <p className="max-w-3xl text-xs text-muted">
        Tutarlar bugünün parasıyladır: getiriden enflasyon düşülmüş, aylık birikimin de enflasyonla arttığı varsayılmıştır. Olasılık, birikimin bugünkü dağılımına göre 800 olası gidişten hesaplanır.
        Getiri varsayımları temkinli yuvarlak sayılardır (ör. hisse yılda enflasyonun %5 üstü); söz değil, plan yapmaya yarayan bir tahmindir.
      </p>
    </div>
  );
}

function formProps(db: ReturnType<typeof getDb>, today: string) {
  return {
    owners: listOwners(db).map((o) => ({ id: o.id, short: o.short })),
    classes: ASSET_CLASSES.map((k) => ({ key: k, label: CLASS_LABELS[k].label })),
    minDate: addDays(today, 1),
  };
}
