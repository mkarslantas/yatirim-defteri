import { BreakForm, DepositForm, OwnerChips, RenewForm } from "@/components/FamilyForms";
import { getDb } from "@/lib/db/client";
import { D, sum, type Decimal } from "@/lib/engine";
import { accountChoices, depositsView } from "@/lib/family";
import { istanbulToday } from "@/lib/family-write";
import { money, pct } from "@/lib/format";
import { getPrefs } from "@/lib/prefs";

export const metadata = { title: "Mevduat" };

export const dynamic = "force-dynamic";

const trDate = (d: string) => `${d.slice(8)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
const pctText = (v: Decimal) => v.times(100).toDecimalPlaces(2).toString().replace(".", ",");

/** Mevduat (§9.17). Tutarlar TL hesaplarda TL; kişi kapsamında ortak hesaplar pay oranıyla. */
export default async function DepositsPage() {
  const { scope } = await getPrefs();
  const db = getDb();
  const today = istanbulToday();
  const { rows } = depositsView(db, scope, today);
  const tryRows = rows.filter((r) => r.currency === "TRY");
  const w = (r: (typeof rows)[number], v: Decimal) => v.times(r.weight);
  const total = sum(tryRows.map((r) => w(r, r.value)));
  const accrued = sum(tryRows.map((r) => w(r, r.value.minus(r.daily ? r.firstPrincipal : r.principal))));
  const monthly = sum(tryRows.map((r) => w(r, r.principal.times(r.rate).times(D(1).minus(r.withholding)).div(12))));
  // Günlük hesapta "bugüne kadar faiz" ilk yatırılandan bu yana birikendir
  const earned = (r: (typeof rows)[number]) => (r.daily ? r.value.minus(r.firstPrincipal) : r.netInterest);
  const termed = rows.filter((r) => !r.daily);
  const next = termed.find((r) => r.daysLeft >= 0) ?? termed[0];

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Mevduat (TL)" value={money(total, "TRY", 0)} />
        <Stat label="Bugüne kadar net faiz" value={money(accrued, "TRY", 0)} cls="text-up" />
        <Stat label="Aylık ortalama net getiri" value={money(monthly, "TRY", 0)} />
        <Stat label="En yakın vade" value={next ? trDate(next.maturityDate) : "—"} sub={next ? (next.daysLeft <= 0 ? "doldu" : `${next.daysLeft} gün`) : undefined} />
      </section>

      {termed.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-medium">Vade takvimi</h2>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {termed.map((r) => (
              <div key={r.id} className={`shrink-0 rounded-lg border px-3 py-2 text-xs ${r.daysLeft <= 0 ? "border-amber-500/50 text-amber-300" : r.daysLeft <= 7 ? "border-seafoam/50" : "border-border"}`}>
                <div className="num font-medium">{trDate(r.maturityDate)}</div>
                <div className="text-muted">{r.accountName}</div>
                <div className="num">{money(w(r, r.maturityNet), r.currency, 0)}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-3">
        <h2 className="font-medium">Aktif mevduatlar ({rows.length})</h2>
        {rows.length === 0 && <p className="rounded-lg border border-border bg-surface p-4 text-sm text-muted">Bu kapsamda mevduat yok. Aşağıdan ekleyebilirsin.</p>}
        <div className="grid gap-3 md:grid-cols-2">
          {rows.map((r) => (
            <div key={r.id} className={`space-y-3 rounded-xl border bg-surface p-4 ${r.daysLeft <= 0 && !r.daily ? "border-amber-500/50" : "border-border"}`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-medium">{r.accountName}</div>
                  <div className="mt-0.5 flex items-center gap-2 text-xs text-muted">
                    <OwnerChips owners={r.owners} />
                    {r.daily ? <span>günlük kazandıran hesap</span> : r.autoRenew && <span>otomatik yenilenir</span>}
                    {r.isOpening && <span>zaten vardı</span>}
                  </div>
                </div>
                <div className="num text-right">
                  <div className="text-lg">{money(w(r, r.value), r.currency, 0)}</div>
                  {r.weight.lt(1) && <div className="text-xs text-muted">payın {pct(r.weight, 0)}</div>}
                </div>
              </div>
              {r.daily ? (
                <dl className="num grid grid-cols-3 gap-2 text-xs">
                  <Item k="Yatırılan" v={money(w(r, r.firstPrincipal), r.currency, 0)} />
                  <Item k="Brüt faiz" v={`%${pctText(r.rate)}`} />
                  <Item k="Stopaj" v={`%${pctText(r.withholding)}`} />
                  <Item k="Başlangıç" v={trDate(r.firstStart)} />
                  <Item k="Net kazanç (bugüne)" v={money(w(r, earned(r)), r.currency, 0)} cls="text-up" />
                  <Item k="Günlük net" v={money(w(r, r.maturityNet.minus(r.principal)), r.currency, 2)} />
                </dl>
              ) : (
                <dl className="num grid grid-cols-3 gap-2 text-xs">
                  <Item k="Anapara" v={money(w(r, r.principal), r.currency, 0)} />
                  <Item k="Brüt faiz" v={`%${pctText(r.rate)}`} />
                  <Item k="Stopaj" v={`%${pctText(r.withholding)}`} />
                  <Item k="Başlangıç" v={trDate(r.startDate)} />
                  <Item k="Vade" v={trDate(r.maturityDate)} />
                  <Item k="Kalan" v={r.daysLeft <= 0 ? "doldu" : `${r.daysLeft} gün`} />
                  <Item k="Net faiz (bugüne)" v={money(w(r, r.netInterest), r.currency, 0)} cls="text-up" />
                  <Item k="Vade sonu net" v={money(w(r, r.maturityNet), r.currency, 0)} />
                  <Item k="Süre" v={`${r.termDays} gün`} />
                </dl>
              )}
              <div className="flex flex-wrap gap-2 text-sm">
                <details className="group w-full rounded-lg border border-border p-3" open={r.daysLeft <= 0 && !r.daily}>
                  <summary className="cursor-pointer text-seafoam">{r.daily ? "Faizi değiştir / kapat" : "Vade doldu / yenile"}</summary>
                  <div className="pt-3">
                    <RenewForm
                      id={r.id}
                      ratePct={pctText(r.rate)}
                      withholdingPct={pctText(r.withholding)}
                      termDays={r.termDays}
                      autoRenew={r.autoRenew}
                    />
                  </div>
                </details>
                {r.daysLeft > 0 && !r.daily && (
                  <details className="w-full rounded-lg border border-border p-3">
                    <summary className="cursor-pointer text-muted">Bozdur</summary>
                    <div className="pt-3">
                      <BreakForm id={r.id} today={today} suggested={r.principal.toDecimalPlaces(0).toString()} />
                    </div>
                  </details>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      <DepositForm accounts={accountChoices(db, scope, ["BANK_DEPOSIT", "CASH"])} today={today} />

      <details className="rounded-lg border border-border p-4 text-sm text-muted">
        <summary className="cursor-pointer">Nasıl hesaplanır?</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Net faiz = anapara × brüt oran × geçen gün / 365 × (1 − stopaj). Değer = anapara + bugüne kadar işleyen net faiz.</li>
          <li>Otomatik yenilemede vade sonu net tutar yeni anapara olur. Oran değiştiyse &quot;Vade doldu / yenile&quot; ile son vadeden itibaren yeni oranı gir.</li>
          <li>&quot;Kapat&quot;: net tutar hesabın nakdine geçer. &quot;Bozdur&quot;: bankadan eline geçen tutar nakde geçer, kaybedilen faiz değere yansır.</li>
          <li>Stopaj oranı her mevduatta ayrı tutulur; boş bırakılırsa vadeye göre varsayılan gelir. Bankanın dekontundaki oran esastır.</li>
        </ul>
      </details>
    </div>
  );
}

function Stat({ label, value, sub, cls = "" }: { label: string; value: string; sub?: string; cls?: string }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <div className="text-sm text-muted">{label}</div>
      <div className={`num text-lg ${cls}`}>{value}</div>
      {sub && <div className="num text-xs text-muted">{sub}</div>}
    </div>
  );
}

const Item = ({ k, v, cls = "" }: { k: string; v: string; cls?: string }) => (
  <div>
    <dt className="text-muted">{k}</dt>
    <dd className={cls}>{v}</dd>
  </div>
);
