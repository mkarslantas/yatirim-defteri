import Link from "next/link";
import { CryptoForm } from "@/components/FamilyForms";
import { PerformanceChart } from "@/components/PerformanceChart";
import { cryptoView } from "@/lib/crypto";
import { getDb } from "@/lib/db/client";
import { instruments } from "@/lib/db/schema";
import { accountChoices, liveBook } from "@/lib/family";
import { istanbulToday } from "@/lib/family-write";
import { money, pct, qty, tone } from "@/lib/format";
import { getPrefs } from "@/lib/prefs";
import { scopeSeries } from "@/lib/snapshots";

export const metadata = { title: "Kripto" };

export const dynamic = "force-dynamic";

const trDate = (d: string) => `${d.slice(8)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;

/** Kripto: borsa / cüzdan hesaplarındaki coinler, USD değer ve K/Z (TL karşılığıyla). */
export default async function CryptoPage() {
  const { scope } = await getPrefs();
  const db = getDb();
  const today = istanbulToday();
  const { book, usdTry } = await liveBook(db, today);
  const v = cryptoView(db, scope, book, usdTry, today);
  const accounts = accountChoices(db, scope, ["CRYPTO"]);
  // Değer grafiği: kripto hesaplarının günlük değer kayıtları (USD) ve bugünün canlı değeri
  const series = scopeSeries(db, scope, "USD", new Set(accounts.map((a) => a.id))).map((p) => ({
    date: p.date,
    value: p.value.toDecimalPlaces(2).toNumber(),
    f: p.flow.toNumber(),
    o: p.opening.toNumber(),
    live: false,
  }));
  const lastPoint = series[series.length - 1];
  if (lastPoint && lastPoint.date < today && v.missing.length === 0) series.push({ date: today, value: v.totalUsd.toDecimalPlaces(2).toNumber(), f: 0, o: 0, live: true });
  const known = db
    .select()
    .from(instruments)
    .all()
    .filter((i) => i.assetClass === "CRYPTO")
    .map((i) => i.ticker.replace(/-USD$/, ""));

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <div className="rounded-lg border border-border bg-surface p-4">
          <div className="text-sm text-muted">Kripto değeri</div>
          <div className="num text-lg">{money(v.totalUsd, "USD", 0)}</div>
          {v.totalTry && <div className="num text-xs text-muted">{money(v.totalTry, "TRY", 0)}</div>}
        </div>
        <div className="rounded-lg border border-border bg-surface p-4">
          <div className="text-sm text-muted">Anlık K/Z</div>
          <div className={`num text-lg ${tone(v.pnlUsd)}`}>{money(v.pnlUsd, "USD", 0, true)}</div>
        </div>
        <div className="rounded-lg border border-border bg-surface p-4">
          <div className="text-sm text-muted">Gerçekleşen K/Z</div>
          <div className={`num text-lg ${tone(v.realizedUsd)}`}>{money(v.realizedUsd, "USD", 0, true)}</div>
        </div>
      </section>

      {v.missing.length > 0 && (
        <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-300">Fiyatı bulunamayan: {v.missing.join(", ")}. Fiyatlar her akşam eşitlenir.</p>
      )}

      <section className="space-y-3">
        <h2 className="font-medium">Coinler ({v.rows.length})</h2>
        {v.rows.length === 0 && (
          <p className="rounded-lg border border-border bg-surface p-4 text-sm text-muted">
            Bu kapsamda kripto yok.{" "}
            {accounts.length === 0 && (
              <>
                Önce{" "}
                <Link href="/hesaplar" className="text-seafoam underline">
                  Hesaplar
                </Link>{" "}
                sayfasından türü &quot;Kripto&quot; olan bir hesap aç (ör. Mustafa · Midas Kripto).
              </>
            )}
          </p>
        )}
        <div className="grid gap-3 md:grid-cols-2">
          {v.rows.map((r) => (
            <div key={r.ticker} className="space-y-3 rounded-xl border border-border bg-surface p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-medium">{r.coin}</div>
                  <div className="text-xs text-muted">{r.gold ? "Altına bağlı (1 adet = 1 ons altın)" : "Kripto"}</div>
                </div>
                <div className="num text-right">
                  <div className="text-lg">{money(r.valueUsd, "USD", 0)}</div>
                  {r.valueTry && <div className="text-xs text-muted">{money(r.valueTry, "TRY", 0)}</div>}
                  <div className={`text-xs ${tone(r.pnlUsd)}`}>
                    {money(r.pnlUsd, "USD", 0, true)} · {pct(r.pnlPct, 2, true)}
                  </div>
                </div>
              </div>
              <dl className="num grid grid-cols-3 gap-2 text-xs">
                <div>
                  <dt className="text-muted">Adet</dt>
                  <dd data-gizle>{qty(r.qty)}</dd>
                </div>
                <div>
                  <dt className="text-muted">Maliyet</dt>
                  <dd>{money(r.costUsd, "USD", 0)}</dd>
                </div>
                <div>
                  <dt className="text-muted">Son fiyat</dt>
                  <dd>
                    {r.price ? money(r.price, "USD", r.price.lt(10) ? 4 : 2) : "—"}
                    {r.priceDate && <span className="text-muted"> · {trDate(r.priceDate)}</span>}
                  </dd>
                </div>
              </dl>
            </div>
          ))}
        </div>
      </section>

      {series.length >= 2 && (
        <section className="rounded-xl border border-border bg-surface p-4">
          <PerformanceChart data={series} currency="USD" title="Kripto değeri ($)" showNow={false} />
        </section>
      )}

      {accounts.length > 0 && <CryptoForm accounts={accounts} today={today} known={known} />}
      <p className="text-xs text-muted">Fiyatlar Yahoo Finance&apos;ten (BTC-USD gibi) gelir. Altın tether (XAUT) için Yahoo fiyatı yoksa ons altın fiyatı kullanılır.</p>
    </div>
  );
}
