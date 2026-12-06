import Link from "next/link";
import { PerformanceChart } from "@/components/PerformanceChart";
import { Flip } from "@/components/Flip";
import { OwnerChips } from "@/components/FamilyForms";
import { getDb } from "@/lib/db/client";
import { ASSET_CLASSES, ZERO, trTime, type Decimal } from "@/lib/engine";
import { CLASS_LABELS, KIND_HREF, getOverview } from "@/lib/family";
import { money, pct, tone, trDay } from "@/lib/format";
import { getPrefs } from "@/lib/prefs";
import { RuleAlerts } from "@/components/RuleAlerts";
import { Ticker } from "@/components/Ticker";
import { liveQuotes } from "@/lib/quotes";
import { tickerItems, tickerSymbols } from "@/lib/ticker";
import { getRisk } from "@/lib/risk";
import { classShares, evaluateRules, getRules } from "@/lib/rules";
import { liveBook } from "@/lib/family";
import { notifiedToday, todayBrief, writeNotifications, writeRuleNotifications } from "@/lib/today";

export const metadata = { title: "Genel Bakış" };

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
  // "Bugün": en çok hareket eden varlıklar; bildirimler günde bir kez burada da yazılır (worker kapalıysa)
  const brief = todayBrief(db, scope, (await liveBook(db, o.today)).book, o.today);
  try {
    if (!notifiedToday(db)) writeNotifications(db);
    if (scope.kind === "family") writeRuleNotifications(db, violations);
  } catch (e) {
    console.error("bildirim yazılamadı:", e);
  }
  // Kayan bant: piyasa göstergeleri ve elindeki varlıklar (aynı 60 sn'lik fiyat önbelleği)
  const sym = tickerSymbols(db);
  const bandLive = await liveQuotes(db, [...sym.market, ...sym.held]);
  const band = tickerItems(db, bandLive);
  const main = o.currency;
  const other = main === "TRY" ? "USD" : "TRY";
  const m = (v: Decimal | null, c: "TRY" | "USD", signed = false) => (v ? money(v, c, 0, signed) : "kur yok");
  // Hareket tutarları TL hesaplanır; dolar görünümünde bugünkü kurla çevrilir
  const usd = (v: Decimal) => (main === "USD" && o.usdTry ? v.div(o.usdTry) : v);
  const allocTotal = o.allocation.reduce((t, a) => t + Math.max(0, a.value), 0) || 1;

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
    <div className="space-y-4">
      <Ticker initial={band} delayed={bandLive.delayed} />
      <RuleAlerts violations={violations} compact />
      {o.missing.length > 0 && (
        <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-300">Fiyatı bulunamayan: {o.missing.join(", ")}. Bu varlıklar toplama 0 olarak katıldı.</p>
      )}

      <section className="rounded-xl border border-border bg-surface">
        <div className="grid gap-5 p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,380px)] lg:gap-8">
          <div className="min-w-0">
            <div className="text-xs uppercase tracking-wide text-muted">Toplam birikim</div>
            <Flip
              className="num text-3xl font-semibold sm:text-4xl"
              primary={m(o.total[main], main)}
              secondary={m(o.total[other], other)}
              primaryLabel={SYM[main]}
              secondaryLabel={SYM[other]}
            />
            <div className="num mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm">
              {!brief.isToday && o.lastDay ? (
                // Hafta sonu, tatil ya da piyasa açılmadan önce: "0 ₺" yerine son işlem gününün hareketi
                // (Hisse sayfasındaki kutu da aynı günü gösterir).
                <span className={tone(o.lastDay.TRY)}>
                  Son işlem günü ({trDay(o.lastDay.date)}) {m(main === "USD" ? o.lastDay.USD : o.lastDay.TRY, main, true)}{" "}
                  {o.lastDay.pct ? `(${pct(o.lastDay.pct, 2, true)})` : ""}
                </span>
              ) : (
                <span className={tone(o.change.TRY)}>
                  Bugün {m(o.change[main], main, true)} {o.change.pct ? `(${pct(o.change.pct, 2, true)})` : ""}
                </span>
              )}
              <span className="text-xs text-muted">
                {o.usdTry ? `USD/TRY ${o.usdTry.toDecimalPlaces(4).toString().replace(".", ",")}` : "Kur yok"} · {o.delayed ? (
                  // Kayan bantta da "Gecikmeli" yazar; ayrı sarı kutu yerine burada hangi kapanış olduğu söylenir
                  <span className="text-amber-300">canlı fiyat alınamadı · {o.asOf ? `${trDay(o.asOf.slice(0, 10))} kapanışı` : "son bilinen kapanış"}</span>
                ) : (
                  `canlı ${o.asOf ? trTime(new Date(o.asOf)) : ""}`
                )}
              </span>
            </div>
          </div>
          <div className="min-w-0 space-y-3">
            <Bar title="Varlık dağılımı" items={o.allocation.map((a) => ({ key: a.key, label: a.label, color: a.color, share: a.value / allocTotal }))} />
            {scope.kind === "family" && o.byOwner.length > 1 && (
              <Bar title="Kişiler" items={o.byOwner.map((w) => ({ key: w.id, label: w.short, color: w.color, share: w.pct.toNumber() }))} />
            )}
          </div>
        </div>

        {brief.movers.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-border px-5 py-3 text-sm">
            <span className="text-xs uppercase tracking-wide text-muted">{brief.isToday ? "Bugün" : `Son işlem günü · ${trDay(brief.date)}`}</span>
            {brief.movers.slice(0, 5).map((mv) => (
              <Link key={mv.ticker} href={mv.href} className="num flex items-baseline gap-1.5 hover:underline" title={`Değer ${money(mv.valueTry, "TRY", 0)}`}>
                <span>{mv.label}</span>
                <span className={tone(mv.pct)}>{pct(mv.pct, 1, true)}</span>
                <span className="text-xs text-muted">{money(usd(mv.changeTry), main, 0, true)}</span>
              </Link>
            ))}
          </div>
        )}

        <div className="border-t border-border">
          {o.periods.length === 0 ? (
            <p className="px-5 py-3 text-sm text-muted">Dönem getirileri en az iki günlük değer kaydı oluşunca dolacak (fiyatlar her akşam eşitlenir).</p>
          ) : (
            <div className="grid divide-y divide-border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              {o.periods.map((p) => {
                const a = p[main];
                const b = p[other];
                return (
                  <div key={p.key} className="min-w-0 px-5 py-3">
                    <div className="text-xs text-muted">{p.label}</div>
                    <Flip
                      hint={false}
                      className={`num font-medium ${tone(a?.profit)}`}
                      subClassName="num"
                      primary={a ? `${pct(a.pct, 2, true)} · ${money(a.profit, main, 0, true)}` : "—"}
                      secondary={b ? `${pct(b.pct, 2, true)} · ${money(b.profit, other, 0, true)}` : "—"}
                      primaryLabel={SYM[main]}
                      secondaryLabel={SYM[other]}
                    />
                    <div className="num mt-1 flex flex-wrap gap-x-2 text-[11px] text-muted" title="Aynı dönemde karşılaştırma">
                      <span>Dolar {p.bench.usdtry ? pct(p.bench.usdtry, 1, true) : "—"}</span>
                      <span>Altın {p.bench.gold ? pct(p.bench.gold, 1, true) : "—"}</span>
                      <span>NDX {p.bench.ndx ? pct(p.bench.ndx, 1, true) : "—"}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <section className="rounded-xl border border-border bg-surface p-4">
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
          showNow={false}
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
          {accountTree(o.accounts, scope.kind === "family").map((n) => (
            <li key={isNode(n) ? n.key : n.account.id}>
              <Node n={n} main={main} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/** Tek satırlık yüzde çubuğu ve altında renkli etiketler (halka grafiğin yerine, daha az yer kaplar). */
function Bar({ title, items }: { title: string; items: { key: string; label: string; color: string; share: number }[] }) {
  const f = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 });
  return (
    <div className="space-y-1.5">
      <div className="text-xs uppercase tracking-wide text-muted">{title}</div>
      <div className="flex h-2.5 gap-px overflow-hidden rounded-full bg-background">
        {items.map((x) => (
          <div key={x.key} title={`${x.label} %${f.format(x.share * 100)}`} style={{ width: `${Math.max(0, x.share) * 100}%`, background: x.color }} />
        ))}
      </div>
      <ul className="num flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
        {items.map((x) => (
          <li key={x.key} className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ background: x.color }} />
            <span>{x.label}</span>
            <span className="text-muted">%{f.format(x.share * 100)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

type AccountItem = Awaited<ReturnType<typeof getOverview>>["accounts"][number];

type TreeNode = { key: string; title: string; owners: AccountItem["owners"]; detail: string; items: AccountItem[]; children: (TreeNode | AccountItem)[] };

const isNode = (x: TreeNode | AccountItem): x is TreeNode => "children" in x;
const flat = (xs: (TreeNode | AccountItem)[]): AccountItem[] => xs.flatMap((x) => (isNode(x) ? x.items : [x]));

/** Bir kişinin birden çok BES sözleşmesi tek satır; tek sözleşme olduğu gibi. */
function withBesGroup(items: AccountItem[], key: string, short: string): (TreeNode | AccountItem)[] {
  const bes = items.filter((a) => a.account.kind === "BES");
  if (bes.length < 2) return items;
  const out: (TreeNode | AccountItem)[] = [];
  for (const a of items) {
    if (a.account.kind !== "BES") out.push(a);
    else if (a === bes[0]) out.push({ key: `${key}-bes`, title: `${short} · BES`, owners: a.owners, detail: `${bes.length} sözleşme`, items: bes, children: bes });
  }
  return out;
}

/**
 * Hesaplar ağacı: aile görünümünde her kişi tek satır (dokununca hesapları açılır), ortak hesaplar
 * "Ortak" altında; kişinin BES sözleşmeleri ayrıca tek satırda toplanır.
 */
function accountTree(accounts: AccountItem[], byPerson: boolean): (TreeNode | AccountItem)[] {
  const people = new Map<string, { owner: AccountItem["owners"][number]; items: AccountItem[] }>();
  const shared: AccountItem[] = [];
  for (const a of accounts) {
    const solo = a.owners.length === 1 ? a.owners[0] : null;
    if (!solo) shared.push(a);
    else {
      const p = people.get(solo.short) ?? { owner: solo, items: [] };
      p.items.push(a);
      people.set(solo.short, p);
    }
  }
  if (!byPerson) return [...people.values()].flatMap((p) => withBesGroup(p.items, p.owner.short, p.owner.short)).concat(shared);
  const out: (TreeNode | AccountItem)[] = [];
  for (const { owner, items } of people.values()) {
    const children = withBesGroup(items, owner.short, owner.short);
    const only = children.length === 1 ? children[0] : null;
    if (only && !isNode(only)) out.push(only);
    // Yalnızca BES'i olan kişi (çocuklar): kişi satırı doğrudan sözleşmelere açılır
    else if (only && isNode(only)) out.push({ ...only, key: `kisi-${owner.short}`, title: owner.short, detail: `${items.length} BES sözleşmesi` });
    else out.push({ key: `kisi-${owner.short}`, title: owner.short, owners: [owner], detail: `${items.length} hesap`, items, children });
  }
  if (shared.length === 1) out.push(shared[0]);
  else if (shared.length) out.push({ key: "ortak", title: "Ortak", owners: [], detail: `${shared.length} hesap`, items: shared, children: shared });
  // Büyükten küçüğe
  const v = (x: TreeNode | AccountItem) => (isNode(x) ? x.items : [x]).reduce((t, a) => t + (a.display?.toNumber() ?? 0), 0);
  return out.sort((x, y) => v(y) - v(x));
}

function Node({ n, main, depth = 0, inPerson = false }: { n: TreeNode | AccountItem; main: "TRY" | "USD"; depth?: number; inPerson?: boolean }) {
  if (!isNode(n)) return <AccountRow a={n} main={main} hideOwners={inPerson} />;
  const items = flat(n.children);
  const total = items.every((a) => a.display) ? sumOf(items, (a) => a.display!) : null;
  // Kişi satırı: ad kişinin renginde, ayrıca etiket yok
  const person = n.owners.length === 1 && n.owners[0].short === n.title ? n.owners[0] : null;
  return (
    <details className={depth ? "group/i" : "group/o"}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 hover:bg-background/40 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 space-y-0.5">
          <span className="flex items-center gap-1.5 truncate font-medium" style={person ? { color: person.color } : undefined}>
            <span aria-hidden className={`text-xs text-muted transition-transform ${depth ? "group-open/i:rotate-90" : "group-open/o:rotate-90"}`}>
              ▸
            </span>
            {n.title}
          </span>
          <span className="flex items-center gap-2 text-xs text-muted">
            {n.owners.length > 0 && !person && !inPerson && <OwnerChips owners={n.owners} />}
            <span>{n.detail}</span>
          </span>
        </span>
        <span className="num shrink-0 text-right">{total ? money(total, main, 0) : "kur yok"}</span>
      </summary>
      <ul className="divide-y divide-border border-t border-border bg-background/30">
        {n.children.map((c) => (
          <li key={isNode(c) ? c.key : c.account.id} className="pl-5">
            <Node n={c} main={main} depth={depth + 1} inPerson={inPerson || !!person} />
          </li>
        ))}
      </ul>
    </details>
  );
}

const sumOf = (xs: AccountItem[], pick: (a: AccountItem) => Decimal) => xs.reduce<Decimal>((t, a) => t.plus(pick(a)), ZERO);

function AccountRow({ a, main, hideOwners = false }: { a: AccountItem; main: "TRY" | "USD"; hideOwners?: boolean }) {
  return (
    <Link href={KIND_HREF[a.account.kind]} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-background/40">
      <span className="min-w-0 space-y-0.5">
        <span className="block truncate">{a.account.name}</span>
        <span className="flex items-center gap-2 text-xs text-muted">
          {!hideOwners && <OwnerChips owners={a.owners} />}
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
