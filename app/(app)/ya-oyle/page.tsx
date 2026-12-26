import Link from "next/link";
import { YaOyle } from "@/components/YaOyle";
import { getDb } from "@/lib/db/client";
import { money, pct, qty, trDate } from "@/lib/format";
import { istanbulToday } from "@/lib/ledger-write";
import { getPrefs } from "@/lib/prefs";
import { ALTS, getWhatIf, salesReport, type SaleCheck } from "@/lib/whatif";

export const metadata = { title: "Ya öyle olsaydı?" };

export const dynamic = "force-dynamic";

const VERDICT = {
  iyi: { text: "İyi sattın", cls: "border-up/40 text-up" },
  erken: { text: "Erken sattın", cls: "border-down/40 text-down" },
  notr: { text: "Başa baş", cls: "border-border text-muted" },
} as const;

/** Aynı para başka yerde olsaydı (gölge portföyler) ve satılan hisselerin sonraki seyri. */
export default async function WhatIfPage({ searchParams }: { searchParams: Promise<{ tumu?: string }> }) {
  const { tumu } = await searchParams;
  const { scope, currency } = await getPrefs();
  const db = getDb();
  const w = getWhatIf(db, scope, currency);
  const sales = salesReport(db, scope, istanbulToday());
  const rows = tumu ? sales.rows : sales.rows.slice(0, 15);

  return (
    <div className="space-y-6">
      {w ? (
        <>
          <p className="max-w-3xl text-sm text-muted">
            {trDate(w.from)} tarihindeki birikimin ve o günden beri eklediğin her kuruş, aynı günlerde tek bir araca konsaydı bugün ne kadar olurdu? Birine dokun, karşılaştır.
          </p>
          <YaOyle
            key={w.currency}
            currency={w.currency}
            actual={w.actual.toNumber()}
            points={w.points}
            alts={ALTS.map((a) => {
              const r = w.alts.find((x) => x.key === a.key)!;
              return { ...a, value: r.value.toNumber(), diff: r.diff.toNumber() };
            })}
          />
          <p className="text-xs text-muted">
            Başlangıç {money(w.start, w.currency, 0)}, sonradan eklenen net {money(w.added, w.currency, 0)}. Sonradan kaydedilen eski birikimler, kaydedildikleri gün eklenmiş sayılır. Alım satım makası,
            vergi ve endekslerin temettüsü hesaba katılmaz.
          </p>
        </>
      ) : (
        <p className="rounded-lg border border-border bg-surface p-6 text-sm text-muted">Karşılaştırma için en az iki günlük değer kaydı ile dolar, altın ve endeks fiyatları gerekiyor. Fiyatlar her akşam eşitlenir.</p>
      )}

      <section className="space-y-3">
        <h2>Sattıkların sonra ne yaptı?</h2>
        {sales.rows.length === 0 ? (
          <p className="rounded-lg border border-border bg-surface px-4 py-3 text-sm text-muted">Bu kapsamda karşılaştırılacak hisse ya da kripto satışı yok.</p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-3">
              <div className="col-span-2 bg-surface p-4 sm:col-span-1">
                <div className="etiket">Hiç satmasaydın bugün</div>
                <div className="kpi-val">{money(sales.missed.abs(), "USD", 0)}</div>
                <div className="text-xs text-muted">{sales.missed.gt(0) ? "daha fazlan olurdu" : "daha azın olurdu: satmak işe yaradı"}</div>
              </div>
              <div className="bg-surface p-4">
                <div className="etiket">İyi satış</div>
                <div className="kpi-val text-up">{sales.good}</div>
                <div className="text-xs text-muted">sonra düştü</div>
              </div>
              <div className="bg-surface p-4">
                <div className="etiket">Erken satış</div>
                <div className="kpi-val text-down">{sales.early}</div>
                <div className="text-xs text-muted">sonra yükseldi</div>
              </div>
            </div>
            <ul className="divide-y divide-border rounded-lg border border-border bg-surface text-sm">
              {rows.map((r) => (
                <SaleRow key={`${r.ticker}-${r.date}`} r={r} />
              ))}
            </ul>
            {rows.length < sales.rows.length && (
              <Link href="/ya-oyle?tumu=1" scroll={false} className="inline-block text-sm text-seafoam">
                {sales.rows.length} satışın hepsini göster
              </Link>
            )}
            <p className="text-xs text-muted">
              Satış fiyatı son kapanışla karşılaştırılır; %3&apos;ten az oynayan &quot;başa baş&quot; sayılır. Sattığın parayla ne aldığın bu tabloda yok, bunu yukarıdaki karşılaştırma gösterir.
              {sales.skipped.length > 0 && ` Güncel fiyatı olmadığı için atlanan: ${sales.skipped.join(", ")}.`}
            </p>
          </>
        )}
      </section>
    </div>
  );
}

function SaleRow({ r }: { r: SaleCheck }) {
  const v = VERDICT[r.verdict];
  return (
    <li className="flex items-center justify-between gap-3 px-4 py-3">
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{r.label}</span>
          <span className={`rounded-full border px-2 py-0.5 text-[11px] ${v.cls}`}>{v.text}</span>
        </span>
        <span className="mt-0.5 block text-xs text-muted">
          {trDate(r.date, true)} · {qty(r.qty)} adet · {money(r.price)} → {money(r.now)}
        </span>
      </span>
      <span className="num shrink-0 text-right">
        <span className="block">{pct(r.since, 1, true)}</span>
        <span className="block text-xs text-muted">{r.spx ? `S&P ${pct(r.spx, 1, true)}` : ""}</span>
      </span>
    </li>
  );
}
