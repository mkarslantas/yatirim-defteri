import Link from "next/link";
import { Donut, ValueChart } from "@/components/Charts";
import { getDb } from "@/lib/db/client";
import { D, trTime, type Decimal } from "@/lib/engine";
import { money, pct, qty, tone } from "@/lib/format";
import { getPortfolio } from "@/lib/portfolio";
import { getPrefs } from "@/lib/prefs";

export const dynamic = "force-dynamic";

/** Hisse Portföyü (§9.1, sade sürüm): özet, dönem performansı, grafik, pozisyonlar, dağılım. */
export default async function PortfolioPage() {
  const { scope, currency } = await getPrefs();
  const p = await getPortfolio(getDb(), scope, currency);

  if (!p.hasStockAccounts)
    return (
      <div className="rounded-lg border border-border bg-surface p-6 text-sm text-muted">
        <p>Bu kişinin henüz hissesi yok.</p>
        <Link href="/islem-ekle?tur=hisse" className="mt-3 inline-block rounded-md bg-sky-500 px-4 py-2 font-medium text-white">
          Hisse ekle
        </Link>
      </div>
    );

  // Hisse tarafı USD; gösterim TL ise canlı kurla çevrilir.
  const conv = (v: Decimal) => (currency === "USD" || !p.usdTry ? v : v.times(p.usdTry));
  const ccy = currency === "TRY" && p.usdTry ? "TRY" : "USD";
  const other = (v: Decimal) => (ccy === "TRY" ? money(v, "USD", 0) : p.usdTry ? money(v.times(p.usdTry), "TRY", 0) : "");

  return (
    <div className="space-y-6">
      {p.delayed && (
        <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-300">
          Canlı fiyat alınamadı: fiyatlar {p.asOf ? `${p.asOf.slice(0, 10)} kapanışı` : "son bilinen"} itibarıyla (gecikmeli).
        </p>
      )}

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Toplam" value={money(conv(p.totalUsd), ccy, 0)} sub={other(p.totalUsd)} />
        <Stat
          label="Bugün"
          value={money(conv(p.todayUsd), ccy, 0, true)}
          sub={p.todayPct ? pct(p.todayPct, 2, true) : "—"}
          cls={tone(p.todayUsd)}
        />
        <Stat label="Anlık K/Z" value={money(conv(p.unrealizedUsd), ccy, 0, true)} sub="açık pozisyonlar" cls={tone(p.unrealizedUsd)} />
        <Stat label="Nakit" value={money(p.cashUsd, "USD")} sub={`Gerçekleşen K/Z ${money(p.realizedUsd, "USD", 0, true)}`} />
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Dönem performansı</h2>
        {p.periods.length === 0 ? (
          <p className="rounded-lg border border-border bg-surface p-4 text-sm text-muted">
            Henüz değer kaydı yok. Fiyatlar eşitlenince (<code className="num">pnpm prices:sync</code> ya da worker) dolacak.
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {p.periods.map((c) => (
              <div key={c.key} className="space-y-1 rounded-lg border border-border bg-surface p-4">
                <div className="text-sm text-muted">{c.label}</div>
                <div className={`num text-lg ${tone(c.profit)}`}>{pct(c.pct, 2, true)}</div>
                <div className={`num text-sm ${tone(c.profit)}`}>{money(c.profit, currency, 0, true)}</div>
                <div className="num space-x-2 pt-1 text-xs text-muted">
                  <span>SPX {c.bench.spx ? pct(c.bench.spx, 1, true) : "—"}</span>
                  <span>NDX {c.bench.ndx ? pct(c.bench.ndx, 1, true) : "—"}</span>
                </div>
                {c.openingAdded.gt(0) && c.key !== "ALL" && (
                  <div className="pt-1 text-xs text-muted">ℹ dönemde +{money(c.openingAdded, currency, 0)} değerinde hisseyi &quot;zaten vardı&quot; diye ekledin, kâra sayılmadı</div>
                )}
                {c.key === "ALL" && c.openingAdded.gt(0) && (
                  <div className="pt-1 text-xs text-muted">ℹ kayıttan sonra +{money(c.openingAdded, currency, 0)} açılış eklendi, kâra sayılmadı</div>
                )}
              </div>
            ))}
          </div>
        )}
        {p.mergedYtd && <p className="text-xs text-muted">Kayıt yıl içinde açıldığı için &quot;yıl başından&quot; ve &quot;kayıttan beri&quot; aynı dönemi ölçüyor.</p>}
      </section>

      <section className="grid gap-3 lg:grid-cols-3">
        <div className="rounded-lg border border-border bg-surface p-4 lg:col-span-2">
          <h2 className="mb-2 font-medium">Değer</h2>
          <ValueChart data={p.series} currency={currency} />
        </div>
        <div className="rounded-lg border border-border bg-surface p-4">
          <h2 className="mb-3 font-medium">Tema dağılımı</h2>
          <Donut data={p.byTheme} />
        </div>
      </section>

      <section className="space-y-2">
        <div className="flex items-baseline justify-between">
          <h2 className="font-medium">Pozisyonlar ({p.positions.length})</h2>
          <span className="text-xs text-muted">
            USD · {p.delayed ? "gecikmeli" : `canlı ${p.asOf ? trTime(new Date(p.asOf)) : ""}`}
          </span>
        </div>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-surface text-left text-muted">
              <tr>
                <Th>Sembol</Th>
                <Th right>Adet</Th>
                <Th right>Ort. maliyet</Th>
                <Th right>Fiyat</Th>
                <Th right>Bugün</Th>
                <Th right>Değer</Th>
                <Th right>K/Z</Th>
                <Th right>Pay</Th>
              </tr>
            </thead>
            <tbody>
              {p.positions.map((r) => (
                <tr key={r.ticker} className="border-t border-border">
                  <td className="px-3 py-2">
                    <Link href={`/islemler?sembol=${r.ticker}`} className="font-medium hover:text-sky-400">
                      {r.ticker}
                    </Link>
                    <span className="ml-2 text-xs text-muted">{r.pockets.join(" ")}</span>
                  </td>
                  <Td>{qty(r.qty)}</Td>
                  <Td>{money(r.avgCost)}</Td>
                  <Td>{r.price ? money(r.price) : "—"}</Td>
                  <Td cls={tone(r.todayPct)}>{r.todayPct ? pct(r.todayPct, 2, true) : "—"}</Td>
                  <Td>{money(r.value, "USD", 0)}</Td>
                  <Td cls={tone(r.unrealized)}>
                    {money(r.unrealized, "USD", 0, true)} <span className="text-xs">{pct(r.unrealizedPct, 1, true)}</span>
                  </Td>
                  <Td>{pct(r.weight, 1)}</Td>
                </tr>
              ))}
              <tr className="border-t border-border text-muted">
                <td className="px-3 py-2">Nakit</td>
                <td colSpan={4} />
                <Td>{money(p.cashUsd, "USD", 0)}</Td>
                <td />
                <Td>{pct(p.totalUsd.isZero() ? D(0) : p.cashUsd.div(p.totalUsd), 1)}</Td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value, sub, cls = "" }: { label: string; value: string; sub?: string; cls?: string }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <div className="text-sm text-muted">{label}</div>
      <div className={`num text-lg ${cls}`}>{value}</div>
      {sub && <div className={`num text-xs ${cls || "text-muted"}`}>{sub}</div>}
    </div>
  );
}

const Th = ({ children, right }: { children: React.ReactNode; right?: boolean }) => (
  <th className={`whitespace-nowrap px-3 py-2 font-normal ${right ? "text-right" : ""}`}>{children}</th>
);
const Td = ({ children, cls = "" }: { children: React.ReactNode; cls?: string }) => (
  <td className={`num whitespace-nowrap px-3 py-2 text-right ${cls}`}>{children}</td>
);
