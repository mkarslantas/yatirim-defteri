import Link from "next/link";
import { Donut } from "@/components/Charts";
import { PerformanceChart } from "@/components/PerformanceChart";
import { Flip } from "@/components/Flip";
import { OwnerChips } from "@/components/FamilyForms";
import { getDb } from "@/lib/db/client";
import { ASSET_CLASSES, ZERO, trTime, type Decimal } from "@/lib/engine";
import { CLASS_LABELS, KIND_HREF, getOverview } from "@/lib/family";
import { money, pct, tone } from "@/lib/format";
import { getPrefs } from "@/lib/prefs";
import { RuleAlerts } from "@/components/RuleAlerts";
import { getRisk } from "@/lib/risk";
import { classShares, evaluateRules, getRules } from "@/lib/rules";

export const dynamic = "force-dynamic";

const SYM = { TRY: "₺", USD: "$" } as const;

/** Genel Bakış (§9.0): ailenin tüm birikimi. Toplam TL, dokununca USD. */
export default async function OverviewPage() {
  const { scope, currency } = await getPrefs();
  const db = getDb();
  const o = await getOverview(db, scope, currency);
  const rules = getRules(db, scope);
  const violations = Object.keys(rules).length
    ? evaluateRules(rules, await getRisk(db, scope, currency).catch(() => null), scope.kind === "family" ? classShares(o.allocation) : null)
    : [];
  const main = o.currency;
  const other = main === "TRY" ? "USD" : "TRY";
  const m = (v: Decimal | null, c: "TRY" | "USD", signed = false) => (v ? money(v, c, 0, signed) : "kur yok");

  if (!o.accounts.length)
    return (
      <div className="space-y-3 rounded-lg border border-border bg-surface p-6 text-sm">
        <p>Bu kapsamda henüz hesap yok.</p>
        <Link href="/hesaplar" className="inline-block rounded-md bg-accent px-4 py-2 font-medium text-accent-fg">
          Hesap ekle
        </Link>
      </div>
    );

  return (
    <div className="space-y-6">
      <RuleAlerts violations={violations} compact />
      {o.delayed && (
        <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-300">
          Canlı fiyat alınamadı: hisse ve altın fiyatları {o.asOf ? o.asOf.slice(0, 10) : "son bilinen"} kapanışı itibarıyla (gecikmeli).
        </p>
      )}
      {o.missing.length > 0 && (
        <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-300">Fiyatı bulunamayan: {o.missing.join(", ")}. Bu varlıklar toplama 0 olarak katıldı.</p>
      )}

      <section className="grid gap-3 lg:grid-cols-3">
        <div className="rounded-xl border border-border bg-surface p-5 lg:col-span-2">
          <div className="text-xs uppercase tracking-wide text-muted">Toplam birikim</div>
          <Flip
            className="num text-3xl font-semibold sm:text-4xl"
            primary={m(o.total[main], main)}
            secondary={m(o.total[other], other)}
            primaryLabel={SYM[main]}
            secondaryLabel={SYM[other]}
          />
          <div className={`num mt-3 text-sm ${tone(o.change.TRY)}`}>
            Son kapanıştan beri {m(o.change[main], main, true)} {o.change.pct ? `(${pct(o.change.pct, 2, true)})` : ""}
          </div>
          <div className="mt-1 text-xs text-muted">
            {o.usdTry ? `USD/TRY ${o.usdTry.toDecimalPlaces(4).toString().replace(".", ",")}` : "Kur yok"} · {o.delayed ? "gecikmeli" : `canlı ${o.asOf ? trTime(new Date(o.asOf)) : ""}`}
          </div>
        </div>
        <div className="rounded-xl border border-border bg-surface p-5">
          <h2 className="mb-3 text-xs uppercase tracking-wide text-muted">Varlık dağılımı</h2>
          <Donut data={o.allocation.map(({ display: _d, ...a }) => (void _d, a))} />
          {scope.kind === "family" && o.byOwner.length > 1 && (
            <div className="mt-4 space-y-1">
              <div className="flex h-2 overflow-hidden rounded-full">
                {o.byOwner.map((w) => (
                  <div key={w.id} style={{ width: `${w.pct.times(100).toNumber()}%`, background: w.color }} />
                ))}
              </div>
              <div className="num flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
                {o.byOwner.map((w) => (
                  <span key={w.id} style={{ color: w.color }}>
                    {w.short} {pct(w.pct, 0)}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Dönem getirisi</h2>
        {o.periods.length === 0 ? (
          <p className="rounded-lg border border-border bg-surface p-4 text-sm text-muted">En az iki günlük değer kaydı oluşunca dolacak (fiyatlar her akşam eşitlenir).</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-3">
            {o.periods.map((p) => {
              const a = p[main];
              const b = p[other];
              return (
                <div key={p.key} className="space-y-1 rounded-lg border border-border bg-surface p-4">
                  <div className="text-sm text-muted">{p.label}</div>
                  <Flip
                    className={`num text-lg ${tone(a?.profit)}`}
                    subClassName="num"
                    primary={a ? `${SYM[main]} ${pct(a.pct, 2, true)} · ${money(a.profit, main, 0, true)}` : "—"}
                    secondary={b ? `${SYM[other]} ${pct(b.pct, 2, true)} · ${money(b.profit, other, 0, true)}` : "—"}
                    primaryLabel={SYM[main]}
                    secondaryLabel={SYM[other]}
                  />
                  <div className="num space-x-2 pt-1 text-xs text-muted">
                    <span>Dolar {p.bench.usdtry ? pct(p.bench.usdtry, 1, true) : "—"}</span>
                    <span>Gram altın {p.bench.gold ? pct(p.bench.gold, 1, true) : "—"}</span>
                    <span>NDX {p.bench.ndx ? pct(p.bench.ndx, 1, true) : "—"}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="rounded-lg border border-border bg-surface p-4">
        <PerformanceChart
          data={o.series.map((r) => ({
            date: String(r.date),
            value: Number(r.value),
            f: Number(r.f),
            o: Number(r.o),
            live: r.live === 1,
            parts: Object.fromEntries(ASSET_CLASSES.map((k) => [k, Number(r[k] ?? 0)])),
          }))}
          series={ASSET_CLASSES.map((k) => ({ key: k, label: CLASS_LABELS[k].label, color: CLASS_LABELS[k].color }))}
          currency={main}
          title={`Toplam birikim (${SYM[main]})`}
        />
      </section>

      {o.upcoming.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-medium">Yaklaşanlar</h2>
          <ul className="divide-y divide-border rounded-lg border border-border bg-surface text-sm">
            {o.upcoming.map((u, i) => (
              <li key={i}>
                <Link href={u.href} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-background/40">
                  <span>
                    <span aria-hidden>{u.kind === "deposit" ? "🏦 " : "📈 "}</span>
                    {u.title}
                  </span>
                  <span className="text-muted">{u.detail}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-2">
        <div className="flex items-baseline justify-between">
          <h2 className="font-medium">Hesaplar ({o.accounts.length})</h2>
          <Link href="/hesaplar" className="text-sm text-seafoam">
            Yönet
          </Link>
        </div>
        <ul className="divide-y divide-border rounded-lg border border-border bg-surface text-sm">
          {accountRows(o.accounts).map((g) =>
            g.items.length === 1 ? (
              <li key={g.key}>
                <AccountRow a={g.items[0]} main={main} />
              </li>
            ) : (
              <li key={g.key}>
                <details className="group">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 hover:bg-background/40 [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0 space-y-0.5">
                      <span className="flex items-center gap-1.5 truncate">
                        <span aria-hidden className="text-xs text-muted transition-transform group-open:rotate-90">
                          ▸
                        </span>
                        {g.title}
                      </span>
                      <span className="flex items-center gap-2 text-xs text-muted">
                        <OwnerChips owners={g.items[0].owners} />
                        <span>{g.items.length} sözleşme</span>
                      </span>
                    </span>
                    <span className="num shrink-0 text-right">
                      <span className="block">{money(sumOf(g.items, (a) => a.value), "TRY", 0)}</span>
                      {main !== "TRY" && g.items.every((a) => a.display) && (
                        <span className="block text-xs text-muted">{money(sumOf(g.items, (a) => a.display!), main, 0)}</span>
                      )}
                    </span>
                  </summary>
                  <ul className="divide-y divide-border border-t border-border bg-background/30">
                    {g.items.map((a) => (
                      <li key={a.account.id} className="pl-5">
                        <AccountRow a={a} main={main} />
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ),
          )}
        </ul>
      </section>
    </div>
  );
}

type AccountItem = Awaited<ReturnType<typeof getOverview>>["accounts"][number];

const sumOf = (xs: AccountItem[], pick: (a: AccountItem) => Decimal) => xs.reduce<Decimal>((t, a) => t.plus(pick(a)), ZERO);

/** Bir kişinin birden çok BES sözleşmesi tek satırda (dokununca açılır); diğer hesaplar olduğu gibi. */
function accountRows(accounts: AccountItem[]) {
  const out: { key: string; title: string; items: AccountItem[] }[] = [];
  const bes = new Map<string, { key: string; title: string; items: AccountItem[] }>();
  for (const a of accounts) {
    const solo = a.owners.length === 1 ? a.owners[0] : null;
    if (a.account.kind === "BES" && solo) {
      let g = bes.get(solo.id);
      if (!g) {
        g = { key: `bes-${solo.id}`, title: `${solo.short} · BES`, items: [] };
        bes.set(solo.id, g);
        out.push(g);
      }
      g.items.push(a);
    } else out.push({ key: a.account.id, title: a.account.name, items: [a] });
  }
  return out;
}

function AccountRow({ a, main }: { a: AccountItem; main: "TRY" | "USD" }) {
  return (
    <Link href={KIND_HREF[a.account.kind]} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-background/40">
      <span className="min-w-0 space-y-0.5">
        <span className="block truncate">{a.account.name}</span>
        <span className="flex items-center gap-2 text-xs text-muted">
          <OwnerChips owners={a.owners} />
          {a.weight.lt(1) && <span>payın {pct(a.weight, 0)}</span>}
          {a.lastSnapshot && <span title="Son değer kaydı">son kayıt {a.lastSnapshot.slice(8)}.{a.lastSnapshot.slice(5, 7)}</span>}
        </span>
      </span>
      <span className="num shrink-0 text-right">
        <span className="block">{money(a.value, a.account.currency, 0)}</span>
        {a.account.currency !== main && a.display && <span className="block text-xs text-muted">{money(a.display, main, 0)}</span>}
      </span>
    </Link>
  );
}
