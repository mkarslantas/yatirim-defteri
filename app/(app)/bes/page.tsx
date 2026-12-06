import { BesContractForm, BesPay, BesSettingsForm, BesStateForm, BesValueForm } from "@/components/BesForms";
import { OwnerChips } from "@/components/FamilyForms";
import { besView } from "@/lib/bes";
import { getDb } from "@/lib/db/client";
import { owners } from "@/lib/db/schema";
import { istanbulToday } from "@/lib/family-write";
import { money, pct, tone, trDate } from "@/lib/format";
import { getPrefs } from "@/lib/prefs";
import { asc } from "drizzle-orm";

export const metadata = { title: "BES" };

export const dynamic = "force-dynamic";

const tl = (v: Parameters<typeof money>[0], signed = false) => money(v, "TRY", 0, signed);

/** Bireysel emeklilik: her sözleşme ayrı; kendi katkın ve devlet katkısı ayrı izlenir. */
export default async function BesPage() {
  const { scope } = await getPrefs();
  const db = getDb();
  const today = istanbulToday();
  const { rows, totals, stateRate } = besView(db, scope, today);
  const people = db
    .select()
    .from(owners)
    .orderBy(asc(owners.sort))
    .all()
    .map((o) => ({ id: o.id, name: o.name, color: o.color }));

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="BES birikimi" value={tl(totals.total)} sub={`${rows.length} sözleşme`} />
        <Stat
          label="Cebinden çıkan"
          value={tl(totals.ownPaid)}
          sub={totals.monthly.gt(0) ? `aylık ${tl(totals.monthly)}` : undefined}
        />
        <Stat
          label="Getiri (devlet katkısı dahil)"
          value={tl(totals.totalGain, true)}
          cls={tone(totals.totalGain)}
          sub={totals.totalGainPct ? pct(totals.totalGainPct, 1, true) : undefined}
        />
        <Stat label="Bugün ayrılsan (yaklaşık)" value={tl(totals.exitNet)} sub={`${tl(totals.stateVested)} devlet katkısı hak edildi`} />
      </section>

      {rows.length === 0 && (
        <p className="rounded-lg border border-border bg-surface p-4 text-sm text-muted">
          Bu kapsamda BES sözleşmesi yok. Aşağıdan var olan sözleşmeni ekle: bugünkü birikim ve ödediğin toplam yeter (AgeSA uygulamasında ya da dökümde yazar).
        </p>
      )}

      <section className="grid gap-4 lg:grid-cols-2">
        {rows.map((r) => (
          <article key={r.accountId} className="space-y-4 rounded-xl border border-border bg-surface p-4">
            <header className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="truncate font-medium">{r.name}</div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                  <OwnerChips owners={r.owners} />
                  <span>
                    {r.years} yıldır sistemde · giriş {trDate(r.startDate)}
                  </span>
                </div>
              </div>
              <div className="num shrink-0 text-right">
                <div className="text-lg">{tl(r.total)}</div>
                <div className={`text-xs ${tone(r.totalGain)}`}>
                  {tl(r.totalGain, true)}
                  {r.totalGainPct && ` · ${pct(r.totalGainPct, 1, true)}`}
                </div>
              </div>
            </header>

            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <Item k="Kendi birikimin" v={tl(r.ownValue)} sub={`ödenen ${tl(r.ownPaid)}`} />
              <Item
                k="Birikim getirisi"
                v={tl(r.ownGain, true)}
                cls={tone(r.ownGain)}
                sub={r.ownGainPct ? `${pct(r.ownGainPct, 1, true)} · devlet katkısı hariç` : "devlet katkısı hariç"}
              />
              <Item k="Devlet katkısı" v={tl(r.stateValue)} sub={`yatan ${tl(r.statePaid)}`} />
              <Item
                k={`Hak edilen (%${r.vestRate.times(100).toFixed(0)})`}
                v={tl(r.stateVested)}
                sub={r.nextVest ? `${trDate(r.nextVest.date)}: %${r.nextVest.rate.times(100).toFixed(0)} (${r.nextVest.label})` : r.retired ? "emeklilik hakkı var" : undefined}
              />
              <Item k="Bugün ayrılsan" v={tl(r.exitNet)} sub={`getiriye %${r.exitTaxRate.times(100).toFixed(0)} stopaj, yaklaşık`} />
              {r.lastContribution ? (
                <Item k="Bu yıl ödenen" v={tl(r.paidThisYear)} sub={`son katkı ${trDate(r.lastContribution)}`} />
              ) : (
                <Item k="Yeni katkılar" v="—" sub={`${trDate(r.openedAt)} sonrası burada`} />
              )}
            </dl>

            <BesPay accountId={r.accountId} monthly={r.monthlyAmount?.toNumber() ?? null} today={today} stateRate={stateRate.toNumber()} />

            <details className="group rounded-lg border border-border px-3 py-2">
              <summary className="cursor-pointer text-sm text-muted">
                Birikimi güncelle{r.lastValued ? ` · son ${trDate(r.lastValued)}` : ""}
              </summary>
              <div className="space-y-4 pt-3">
                <p className="text-xs text-muted">AgeSA&apos;nın gösterdiği birikimi gir. Getiri buradan hesaplanır; katkılar ayrı tutulur, kâr sayılmaz.</p>
                <BesValueForm accountId={r.accountId} today={today} />
                <div className="space-y-1">
                  <div className="text-xs text-muted">Dökümde görünen devlet katkısı (tahmini girmediysen)</div>
                  <BesStateForm accountId={r.accountId} today={today} />
                </div>
              </div>
            </details>

            {r.history.length > 0 && (
              <details className="rounded-lg border border-border px-3 py-2">
                <summary className="cursor-pointer text-sm text-muted">Son hareketler</summary>
                <ul className="num divide-y divide-border pt-2 text-sm">
                  {r.history.map((h, i) => (
                    <li key={i} className="flex justify-between gap-3 py-1.5">
                      <span className="text-muted">
                        {trDate(h.date)} · {h.what}
                      </span>
                      <span>{money(h.amount, "TRY", 2)}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}

            <details className="rounded-lg border border-border px-3 py-2">
              <summary className="cursor-pointer text-sm text-muted">Sözleşme bilgileri</summary>
              <div className="pt-3">
                <BesSettingsForm
                  accountId={r.accountId}
                  startDate={r.startDate}
                  monthly={r.monthlyAmount?.toString() ?? null}
                  birthYear={r.age !== null ? Number(today.slice(0, 4)) - r.age : null}
                  contractNo={r.contractNo}
                />
              </div>
            </details>
          </article>
        ))}
      </section>

      <details className="rounded-xl border border-border bg-surface p-5" open={rows.length === 0}>
        <summary className="cursor-pointer font-medium">Sözleşme ekle</summary>
        <p className="mt-2 text-sm text-muted">Bir kişinin birden fazla sözleşmesi olabilir: her biri ayrı eklenir.</p>
        <div className="pt-4">
          <BesContractForm people={people} today={today} initialOwner={scope.kind === "owner" ? scope.ownerId : undefined} />
        </div>
      </details>

      <p className="text-xs text-muted">
        Devlet katkısı 1 Ocak 2026&apos;dan beri %20 (öncesi %30). Hak ediş: 3 yıl %15, 6 yıl %35, 10 yıl %60, 10 yıl + 56 yaş %100. Ayrılış stopajı yaklaşıktır; kesin tutar
        şirketin hesabıdır.
      </p>
    </div>
  );
}

function Stat({ label, value, sub, cls = "" }: { label: string; value: string; sub?: string; cls?: string }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <div className="text-sm text-muted">{label}</div>
      <div className={`num text-lg ${cls}`}>{value}</div>
      {sub && <div className="text-xs text-muted">{sub}</div>}
    </div>
  );
}

function Item({ k, v, sub, cls = "" }: { k: string; v: string; sub?: string; cls?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted">{k}</dt>
      <dd className={`num ${cls}`}>{v}</dd>
      {sub && <dd className="text-xs text-muted">{sub}</dd>}
    </div>
  );
}
