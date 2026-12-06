import Link from "next/link";
import { PerformanceChart } from "@/components/PerformanceChart";
import { AllocationCard, PositionsTable } from "@/components/PortfolioTables";
import { getDb } from "@/lib/db/client";
import { trTime, type Decimal } from "@/lib/engine";
import { money, pct, qty, tone, trDate, trDay } from "@/lib/format";
import { istanbulToday } from "@/lib/family-write";
import { getPortfolio } from "@/lib/portfolio";
import { getPrefs } from "@/lib/prefs";

export const metadata = { title: "Hisse" };

export const dynamic = "force-dynamic";

const TX_LABEL = { BUY: "Alış", SELL: "Satış", OPEN: "Vardı" } as const;

/** Hisse Portföyü: özet ve dönemler, dağılım + performans grafiği, son işlemler, pozisyonlar. */
export default async function PortfolioPage() {
  const { scope, currency } = await getPrefs();
  const p = await getPortfolio(getDb(), scope, currency);

  if (!p.hasStockAccounts)
    return (
      <div className="rounded-lg border border-border bg-surface p-6 text-sm text-muted">
        <p>Bu kişinin henüz hissesi yok.</p>
        <Link href="/islem-ekle?tur=hisse" className="mt-3 inline-block rounded-md bg-accent px-4 py-2 font-medium text-accent-fg">
          Hisse ekle
        </Link>
      </div>
    );

  // Hisse tarafı USD; gösterim TL ise canlı kurla çevrilir.
  const conv = (v: Decimal) => (currency === "USD" || !p.usdTry ? v : v.times(p.usdTry));
  const ccy = currency === "TRY" && p.usdTry ? "TRY" : "USD";
  const other = (v: Decimal) => (ccy === "TRY" ? money(v, "USD", 0) : p.usdTry ? money(v.times(p.usdTry), "TRY", 0) : "");
  // Fiyatların ait olduğu seans günü: hafta sonu ve piyasa açılmadan önce "Bugün" yerine o gün yazılır
  const session = p.session;
  const n = (v: Decimal | null) => (v == null ? null : v.toNumber());

  return (
    <div className="space-y-5">
      {/* Kısayollar */}
      <nav className="flex gap-2 overflow-x-auto pb-1 text-sm">
        <Link href="/islem-ekle?tur=hisse" className="shrink-0 rounded-md bg-accent px-3 py-1.5 font-medium text-accent-fg hover:bg-accent-strong">
          + İşlem ekle
        </Link>
        <Link href="/islem-ekle?tur=nakit" className="shrink-0 rounded-md border border-border px-3 py-1.5 text-muted hover:text-foreground">
          Nakit işlemi
        </Link>
        <Link href="/islemler" className="shrink-0 rounded-md border border-border px-3 py-1.5 text-muted hover:text-foreground">
          İşlemlerim ({p.recent.count})
        </Link>
        <Link href="/kapananlar" className="shrink-0 rounded-md border border-border px-3 py-1.5 text-muted hover:text-foreground">
          Kapananlar
        </Link>
        <Link href="/vergi" className="shrink-0 rounded-md border border-border px-3 py-1.5 text-muted hover:text-foreground">
          Vergi dökümü
        </Link>
      </nav>

      {/* Fiyat durumu */}
      <div className="flex items-center gap-2 rounded-md border border-border bg-surface px-3 py-1.5 text-xs text-muted">
        <span className={`h-2 w-2 rounded-full ${p.delayed ? "bg-amber-400" : "bg-[var(--up)]"}`} />
        {p.delayed ? (
          <span>Son kapanış fiyatları · {p.asOf ? trDate(p.asOf.slice(0, 10)) : "bilinmiyor"} (canlı fiyat alınamadı)</span>
        ) : (
          <span>Canlı fiyat · {p.asOf ? trTime(new Date(p.asOf)) : ""}</span>
        )}
        {p.usdTry && <span className="num ml-auto">USD/TRY {p.usdTry.toFixed(4).replace(".", ",")}</span>}
      </div>

      {/* Özet + dönemler */}
      <section className="grid overflow-hidden rounded-xl border border-border bg-surface lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="space-y-3 p-5">
          <div className="text-xs font-bold uppercase tracking-wide text-muted">Toplam portföy</div>
          <div className="num text-4xl font-bold leading-none">{money(conv(p.totalUsd), ccy, 0)}</div>
          <div className="num text-sm text-muted">{other(p.totalUsd)}</div>
          <div className={`inline-block rounded-md border px-3 py-2 ${p.todayUsd.gte(0) ? "border-[var(--up)]/40 bg-[var(--up)]/10" : "border-[var(--down)]/40 bg-[var(--down)]/10"}`}>
            <div className="text-[11px] uppercase tracking-wide text-muted">{session && session !== istanbulToday() ? `Son işlem günü · ${trDay(session)}` : "Bugün"}</div>
            <div className={`num font-bold ${tone(p.todayUsd)}`}>
              {money(conv(p.todayUsd), ccy, 0, true)} · {p.todayPct ? pct(p.todayPct, 2, true) : "—"}
            </div>
            <div className="num text-xs text-muted">
              SPX {p.todayBench.spx ? pct(p.todayBench.spx, 2, true) : "—"} · NDX {p.todayBench.ndx ? pct(p.todayBench.ndx, 2, true) : "—"}
            </div>
          </div>
          <dl className="num grid grid-cols-3 gap-2 text-xs">
            <div>
              <dt className="text-muted">Hisse</dt>
              <dd>{money(p.equityUsd, "USD", 0)}</dd>
            </div>
            <div>
              <dt className="text-muted">Nakit</dt>
              <dd>{money(p.cashUsd, "USD", 0)}</dd>
            </div>
            <div>
              <dt className="text-muted">Açık K/Z</dt>
              <dd className={tone(p.unrealizedUsd)}>{money(p.unrealizedUsd, "USD", 0, true)}</dd>
            </div>
          </dl>
          {p.start && (
            <p className="text-xs text-muted">
              Kayıt başlangıcı {trDate(p.start.date)} · {money(p.start.value, currency, 0)}
            </p>
          )}
        </div>
        <div className="grid grid-cols-2 gap-px border-t border-border bg-border sm:grid-cols-3 lg:border-l lg:border-t-0">
          {p.periods.length === 0 && <div className="col-span-full bg-surface p-4 text-sm text-muted">Değer kaydı oluşunca dolacak.</div>}
          {p.periods.map((c, i) => (
            <div key={c.key} className={`space-y-0.5 bg-surface p-3.5 ${i === p.periods.length - 1 ? fillLast(p.periods.length) : ""}`}>
              <div className="text-[11px] uppercase tracking-wide text-muted">{c.label}</div>
              <div className={`num text-lg font-bold ${tone(c.profit)}`}>{pct(c.pct, 2, true)}</div>
              <div className={`num text-xs ${tone(c.profit)}`}>{money(c.profit, currency, 0, true)}</div>
              <div className="num text-[11px] text-muted">
                SPX {c.bench.spx ? pct(c.bench.spx, 1, true) : "—"} · NDX {c.bench.ndx ? pct(c.bench.ndx, 1, true) : "—"}
              </div>
              {c.openingAdded.gt(0) && c.key !== "ALL" && <div className="text-[11px] text-muted">dışarıdan eklenen {money(c.openingAdded, currency, 0)} kâra sayılmadı</div>}
            </div>
          ))}
        </div>
      </section>

      {/* Dağılım + performans */}
      <section className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="rounded-xl border border-border bg-surface p-4">
          <AllocationCard
            pockets={p.byPocket.map((x, i) => ({ label: `${x.id} · ${x.name}`, color: ["#a586ff", "#5aa2ff", "#f5b14c", "#27c281"][i % 4], value: x.value }))}
            themes={p.byTheme}
            sectors={p.bySector}
            cash={p.cashUsd.toNumber()}
          />
        </div>
        <div className="rounded-xl border border-border bg-surface p-4">
          <PerformanceChart data={p.series} currency={currency} title="Portföy performansı" />
        </div>
      </section>

      {/* Son işlemler */}
      <details className="group rounded-xl border border-border bg-surface">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3">
          <span className="font-bold">
            <span className="mr-2 inline-block text-muted transition group-open:rotate-90">›</span>Son işlemler
          </span>
          <span className="text-xs text-muted">{p.recent.count} işlem</span>
        </summary>
        <div className="grid grid-cols-2 gap-px border-y border-border bg-border text-sm sm:grid-cols-4">
          <Mini label="İşlem" value={String(p.recent.count)} sub={`${p.recent.buys} alış · ${p.recent.sells} satış`} />
          <Mini label="Alım hacmi" value={money(p.recent.buyVolume, "USD", 0)} />
          <Mini label="Satış hacmi" value={money(p.recent.sellVolume, "USD", 0)} />
          <Mini label="Gerçekleşen K/Z" value={money(p.recent.realized, "USD", 0, true)} cls={tone(p.recent.realized)} />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <tbody>
              {p.recent.rows.map((r) => (
                <tr key={r.id} className="border-t border-border first:border-0">
                  <td className="num whitespace-nowrap px-4 py-2 text-muted">{trDate(r.date)}</td>
                  <td className="px-2 py-2">
                    <span className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${r.type === "SELL" ? "bg-[var(--down)]/15 text-down" : "bg-[var(--up)]/15 text-up"}`}>{TX_LABEL[r.type]}</span>
                  </td>
                  <td className="whitespace-nowrap px-2 py-2">
                    <span className="font-bold">{r.ticker}</span>
                    <span className="num ml-2 text-xs text-muted">
                      {qty(r.qty)} @ {money(r.price)}
                    </span>
                  </td>
                  <td className="px-2 py-2 text-xs text-muted">{r.pocket}</td>
                  <td className="num whitespace-nowrap px-2 py-2 text-right">{money(r.amount)}</td>
                  <td className={`num whitespace-nowrap px-2 py-2 text-right ${tone(r.pnl)}`}>{r.pnl ? money(r.pnl, "USD", 2, true) : "—"}</td>
                  <td className="max-w-[16rem] truncate px-4 py-2 text-xs text-muted">{r.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="border-t border-border px-4 py-2 text-right text-xs">
          <Link href="/islemler" className="text-seafoam hover:underline">
            Tümü ve düzenleme →
          </Link>
        </div>
      </details>

      {/* Pozisyonlar */}
      <section className="space-y-2">
        <div className="flex items-baseline justify-between">
          <h2 className="font-bold">Pozisyonlar ({p.positions.length})</h2>
          <span className="num text-xs text-muted">
            {money(p.totalUsd, "USD", 0)} · {p.delayed ? "gecikmeli" : "canlı"}
          </span>
        </div>
        <PositionsTable
          rows={p.positions.map((r) => ({
            ticker: r.ticker,
            pockets: r.pockets.join(" "),
            qty: r.qty.toNumber(),
            avgCost: r.avgCost.toNumber(),
            price: n(r.price),
            value: r.value.toNumber(),
            today: r.today.toNumber(),
            todayPct: n(r.todayPct),
            unrealized: r.unrealized.toNumber(),
            unrealizedPct: r.unrealizedPct.toNumber(),
            weight: r.weight.toNumber(),
          }))}
          cash={p.cashUsd.toNumber()}
          total={p.totalUsd.toNumber()}
        />
      </section>
    </div>
  );
}

function Mini({ label, value, sub, cls = "" }: { label: string; value: string; sub?: string; cls?: string }) {
  return (
    <div className="bg-surface-2 px-4 py-2.5">
      <div className="text-[11px] uppercase tracking-wide text-muted">{label}</div>
      <div className={`num font-bold ${cls}`}>{value}</div>
      {sub && <div className="text-xs text-muted">{sub}</div>}
    </div>
  );
}

/** Izgarada son kutu boş hücre bırakmasın: telefonda 2, tablet ve üstünde 3 sütun. */
function fillLast(n: number) {
  const two = n % 2 === 1 ? "col-span-2" : "";
  const three = n % 3 === 2 ? "sm:col-span-2" : n % 3 === 1 ? "sm:col-span-3" : "sm:col-span-1";
  return `${two} ${three}`;
}
