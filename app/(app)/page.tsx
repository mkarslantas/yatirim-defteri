import Link from "next/link";
import { PerformanceChart } from "@/components/PerformanceChart";
import { Analitik } from "@/components/Analitik";
import { GunHaberleri } from "@/components/Haberler";
import { readNews } from "@/lib/news";
import { getAnalytics } from "@/lib/analytics";
import { goalViews, inScope } from "@/lib/goals";
import { defaultYear, reviewSeason, reviewYears } from "@/lib/year";
import { Flip } from "@/components/Flip";
import { OwnerChips } from "@/components/FamilyForms";
import { getDb } from "@/lib/db/client";
import { ASSET_CLASSES, ZERO, trTime, type Decimal } from "@/lib/engine";
import { CLASS_LABELS, KIND_HREF, getOverview } from "@/lib/family";
import { money, moneyShort, pct, tone, trDay } from "@/lib/format";
import { getPrefs } from "@/lib/prefs";
import { listOwners } from "@/lib/portfolio";
import { RuleAlerts } from "@/components/RuleAlerts";
import { KorumaSeridi } from "@/components/KorumaSeridi";
import { EtfKarsi } from "@/components/EtfKarsi";
import { versusByOwner } from "@/lib/versus";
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
  const main = o.currency;
  const analitik = getAnalytics(db, scope, main);
  const haberler = readNews(db);
  const hedefler = goalViews(db, o.today).filter((v) => inScope(v, scope));
  const ozetYili = reviewSeason(o.today) ? defaultYear(reviewYears(db, scope), o.today) : null;
  const other = main === "TRY" ? "USD" : "TRY";
  const m = (v: Decimal | null, c: "TRY" | "USD", signed = false) => (v ? money(v, c, 0, signed) : "kur yok");
  // Hareket tutarları TL hesaplanır; dolar görünümünde bugünkü kurla çevrilir
  const usd = (v: Decimal) => (main === "USD" && o.usdTry ? v.div(o.usdTry) : v);
  const owners = listOwners(db);
  const scopeName = scope.kind === "family" ? "Aile" : (owners.find((w) => w.id === scope.ownerId)?.short ?? "");
  const headline = makeHeadline(o, brief.isToday);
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
      <RuleAlerts violations={violations} compact />
      <KorumaSeridi db={db} scope={scope} />
      {o.missing.length > 0 && (
        <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-300">Fiyatı bulunamayan: {o.missing.join(", ")}. Bu varlıklar toplama 0 olarak katıldı.</p>
      )}

      {/* Sayfa başı: bölüm etiketi, tarih ve günü tek cümleyle özetleyen başlık */}
      <header className="space-y-1 pt-1">
        <div className="etiket">Genel bakış · {scopeName}</div>
        <h1>{longDate(o.today)}</h1>
        {headline && <p className="pt-2 text-xl font-bold leading-snug tracking-tight sm:text-2xl md:text-[1.75rem]">{headline}</p>}
        <p className="text-sm text-muted [font-variant-numeric:tabular-nums]">
          {!brief.isToday && o.lastDay ? `Son işlem günü ${trDay(o.lastDay.date)} · ` : ""}
          {o.usdTry ? `USD/TRY ${o.usdTry.toDecimalPlaces(2).toString().replace(".", ",")}` : "Kur yok"} ·{" "}
          {o.delayed ? (
            // Kayan bantta da "Gecikmeli" yazar; ayrı sarı kutu yerine burada hangi kapanış olduğu söylenir
            <span className="text-amber-300">canlı fiyat alınamadı · {o.asOf ? `${trDay(o.asOf.slice(0, 10))} kapanışı` : "son bilinen kapanış"}</span>
          ) : (
            `canlı ${o.asOf ? trTime(new Date(o.asOf)) : ""}`
          )}
        </p>
      </header>

      {/* Özet şeridi: toplam (büyük) + bugün + dönem getirileri */}
      <section
        className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border lg:[grid-template-columns:var(--kpi)]"
        style={{ "--kpi": `minmax(0,1.7fr) repeat(${1 + o.periods.length}, minmax(0,1fr))` } as React.CSSProperties}
      >
        <div className="col-span-2 min-w-0 bg-surface p-4 sm:p-5 lg:col-span-1">
          <div className="etiket">Toplam birikim</div>
          <Flip
            className="num mt-1.5 text-4xl font-extrabold tracking-tight sm:text-[2.75rem] sm:leading-[1.1]"
            subClassName="num mt-1"
            primary={m(o.total[main], main)}
            secondary={m(o.total[other], other)}
            primaryShort={o.total[main] ? moneyShort(o.total[main], main) : undefined}
            secondaryShort={o.total[other] ? moneyShort(o.total[other], other) : undefined}
            primaryLabel={SYM[main]}
            secondaryLabel={SYM[other]}
          />
        </div>
        <Kpi label={brief.isToday || !o.lastDay ? "Bugün" : `Son işlem günü · ${trDay(o.lastDay.date)}`}>
          {!brief.isToday && o.lastDay ? (
            <>
              <div className={`kpi-val ${tone(o.lastDay.TRY)}`}>{m(main === "USD" ? o.lastDay.USD : o.lastDay.TRY, main, true)}</div>
              <div className={`num text-xs ${tone(o.lastDay.TRY)}`}>{o.lastDay.pct ? pct(o.lastDay.pct, 2, true) : ""}</div>
            </>
          ) : (
            <>
              <div className={`kpi-val ${tone(o.change.TRY)}`}>{m(o.change[main], main, true)}</div>
              <div className={`num text-xs ${tone(o.change.TRY)}`}>{o.change.pct ? pct(o.change.pct, 2, true) : ""}</div>
            </>
          )}
        </Kpi>
        {o.periods.map((p, i) => {
          const a = p[main];
          const b = p[other];
          return (
            <Kpi key={p.key} label={p.label} wide={i === o.periods.length - 1 && o.periods.length % 2 === 0}>
              <div className={`kpi-val ${tone(a?.profit)}`}>{a ? pct(a.pct, 2, true) : "—"}</div>
              <div className={`num text-xs ${tone(a?.profit)}`}>{a ? money(a.profit, main, 0, true) : ""}</div>
              {b && <div className="num text-[11px] text-muted">{`${SYM[other]} ${pct(b.pct, 2, true)}`}</div>}
              <div className="num mt-1 flex flex-wrap gap-x-2 text-[11px] text-muted" title="Aynı dönemde karşılaştırma">
                <span>Dolar {p.bench.usdtry ? pct(p.bench.usdtry, 1, true) : "—"}</span>
                <span>Altın {p.bench.gold ? pct(p.bench.gold, 1, true) : "—"}</span>
                <span>NDX {p.bench.ndx ? pct(p.bench.ndx, 1, true) : "—"}</span>
              </div>
            </Kpi>
          );
        })}
      </section>
      {o.periods.length === 0 && (
        <p className="text-sm text-muted">Dönem getirileri en az iki günlük değer kaydı oluşunca dolacak (fiyatlar her akşam eşitlenir).</p>
      )}

      {ozetYili && (
        <Link
          href={`/yil?y=${ozetYili}`}
          className="flex items-center justify-between gap-3 rounded-xl border border-accent/30 bg-[linear-gradient(100deg,color-mix(in_srgb,var(--accent)_22%,var(--surface)),var(--surface)_70%)] px-5 py-4 hover:border-accent/60"
        >
          <span>
            <span className="block font-bold">{ozetYili} özetin hazır</span>
            <span className="block text-sm text-muted">En iyi gün, yılın yıldızı ve yatırımcı karakterin</span>
          </span>
          <span aria-hidden className="text-xl text-accent">
            ›
          </span>
        </Link>
      )}

      {hedefler.length > 0 && (
        <section className="rounded-xl border border-border bg-surface p-5">
          <div className="flex items-baseline justify-between">
            <div className="etiket">Hedefler</div>
            <Link href="/hedefler" className="text-sm text-seafoam">
              Aç
            </Link>
          </div>
          <ul className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-4">
            {hedefler.slice(0, 4).map((h) => {
              const oran = Math.min(1, (h.current ?? 0) / h.target);
              return (
                <li key={h.goal.id} className="min-w-0 space-y-1.5 text-sm">
                  <div className="flex justify-between gap-3">
                    <span className="truncate font-medium">{h.goal.name}</span>
                    <span className="num text-muted">{pct(oran, 0)}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-background">
                    <div className="h-full rounded-full" style={{ width: `${oran * 100}%`, background: h.owner?.color ?? "var(--accent)" }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <EtfKarsi people={versusByOwner(db, scope)} />

      <GunHaberleri items={haberler} />

      {/* Dağılım ve günün öne çıkanları yan yana */}
      <div className={`grid gap-4 ${brief.movers.length > 0 ? "md:grid-cols-2" : ""}`}>
        <section className="space-y-4 rounded-xl border border-border bg-surface p-5">
          <Bar title="Varlık dağılımı" items={o.allocation.map((a) => ({ key: a.key, label: a.label, color: a.color, share: a.value / allocTotal }))} />
          {scope.kind === "family" && o.byOwner.length > 1 && (
            <Bar title="Kişiler" items={o.byOwner.map((w) => ({ key: w.id, label: w.short, color: w.color, share: w.pct.toNumber() }))} />
          )}
        </section>
        {brief.movers.length > 0 && (
          <section className="rounded-xl border border-border bg-surface p-5">
            <div className="etiket">{brief.isToday ? "Bugün öne çıkanlar" : `Son işlem günü · ${trDay(brief.date)}`}</div>
            <div className="mt-3 flex flex-wrap gap-2">
              {brief.movers.slice(0, 8).map((mv) => (
                <Link
                  key={mv.ticker}
                  href={mv.href}
                  className="num flex items-baseline gap-1.5 rounded-lg border border-border bg-background/40 px-2.5 py-1.5 text-sm hover:border-muted/60"
                  title={`Değer ${money(mv.valueTry, "TRY", 0)}`}
                >
                  <span>{mv.label}</span>
                  <span className={tone(mv.pct)}>{pct(mv.pct, 1, true)}</span>
                  <span className="text-xs text-muted">{money(usd(mv.changeTry), main, 0, true)}</span>
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>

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

      {analitik && <Analitik a={analitik} own={main === "USD" ? "pUSD" : "pTRY"} />}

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

/** Özet şeridindeki tek kutu */
function Kpi({ label, children, wide = false }: { label: string; children: React.ReactNode; wide?: boolean }) {
  // Telefonda iki sütun: tek kalan son kutu tüm satırı kaplar
  return (
    <div className={`min-w-0 bg-surface p-4 sm:p-5 ${wide ? "col-span-2 lg:col-span-1" : ""}`}>
      <div className="etiket">{label}</div>
      <div className="mt-1.5">{children}</div>
    </div>
  );
}

/** "6 Aralık 2026, Pazar" */
function longDate(iso: string) {
  const d = new Date(`${iso}T12:00:00Z`);
  const day = d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return `${day}, ${d.toLocaleDateString("tr-TR", { weekday: "long", timeZone: "UTC" })}`;
}

/** Tek satırlık yüzde çubuğu ve altında renkli etiketler (halka grafiğin yerine, daha az yer kaplar). */
function Bar({ title, items }: { title: string; items: { key: string; label: string; color: string; share: number }[] }) {
  const f = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 });
  return (
    <div className="space-y-1.5">
      <div className="etiket">{title}</div>
      <div className="flex h-3 gap-px overflow-hidden rounded-full bg-background">
        {items.map((x) => (
          <div key={x.key} title={`${x.label} %${f.format(x.share * 100)}`} style={{ width: `${Math.max(0, x.share) * 100}%`, background: x.color }} />
        ))}
      </div>
      <ul className="num flex flex-wrap gap-x-4 gap-y-1 text-sm">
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

/**
 * Günün tek cümlelik özeti: bugünkü (ya da son işlem günündeki) değişim ve yıl başından beri getiri.
 * Rakamlar renkli; veri yoksa o yarım cümle atlanır.
 */
function makeHeadline(o: Awaited<ReturnType<typeof getOverview>>, isToday: boolean): React.ReactNode {
  const dayPct = isToday || !o.lastDay ? o.change.pct : o.lastDay.pct;
  const ytd = o.periods.find((p) => p.key === "YTD") ?? o.periods.find((p) => p.key === "ALL");
  const yPct = ytd?.TRY?.pct ?? null;
  const parts: React.ReactNode[] = [];
  if (dayPct && !dayPct.isZero()) {
    const up = dayPct.gt(0);
    parts.push(
      <span key="d">
        Birikim {isToday || !o.lastDay ? "bugün" : "son işlem gününde"} <span className={tone(dayPct)}>{pct(dayPct.abs(), 2)}</span> {up ? "arttı" : "azaldı"}
      </span>,
    );
  } else if (dayPct) parts.push(<span key="d">Birikim bugün yatay</span>);
  if (yPct) {
    const since = ytd!.key === "YTD" ? "yıl başından beri" : "kayıttan beri";
    parts.push(
      <span key="y">
        {parts.length ? "; " : "Birikim "}
        {since} <span className={tone(yPct)}>{pct(yPct.abs(), 2)}</span> {yPct.gte(0) ? "kârda" : "zararda"}
      </span>,
    );
  }
  return parts.length ? <>{parts}.</> : null;
}
