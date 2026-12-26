import Link from "next/link";
import { addAlertAction, deleteAlertAction, rearmAlertAction } from "@/app/alert-actions";
import { TickerInput } from "@/components/TickerInput";
import { QUICK_PICKS, alertLabel, guessCcy, alertPrice, distance, fmtPrice, listAlerts, quoteTickersFor, type AlertCcy } from "@/lib/alerts";
import { getDb } from "@/lib/db/client";
import { D } from "@/lib/engine";
import { pct } from "@/lib/format";
import { liveQuotes } from "@/lib/quotes";
import { tickerSymbols } from "@/lib/ticker";
import { tickerLabel } from "@/lib/today";

export const metadata = { title: "Uyarılar" };

export const dynamic = "force-dynamic";

const when = (s: string) =>
  new Date(s).toLocaleString("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });

const input = "w-full rounded-md border border-border bg-background px-3 py-2 text-sm";

/** Fiyat ve hedef uyarıları: seviye geçilince bildirim kutusuna ve açık cihazlara bildirim. */
export default async function AlertsPage({ searchParams }: { searchParams: Promise<{ sembol?: string; hata?: string; eklendi?: string }> }) {
  const { sembol = "", hata, eklendi } = await searchParams;
  const db = getDb();
  const alerts = listAlerts(db);
  const held = tickerSymbols(db).held;
  const want = [...new Set([...alerts.map((a) => a.ticker), ...(sembol ? [sembol] : [])])];
  const live = await liveQuotes(db, quoteTickersFor(want));
  const priceOf = (t: string) => alertPrice(db, t, live.quotes);
  const pick = sembol ? priceOf(sembol.toUpperCase()) : null;
  const active = alerts.filter((a) => !a.triggeredAt);
  const fired = alerts.filter((a) => a.triggeredAt).sort((x, y) => (y.triggeredAt ?? "").localeCompare(x.triggeredAt ?? ""));

  return (
    <div className="max-w-3xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold">Fiyat ve hedef uyarıları</h1>
          <p className="text-xs text-muted">Seviye geçilince bildirim kutusuna yazılır ve telefonuna gönderilir. Fiyatlar 2 dakikada bir denetlenir.</p>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <Link href="/koruma" className="text-seafoam hover:underline">
            Kayıp alarmları →
          </Link>
          <Link href="/bildirimler#telefon" className="text-seafoam hover:underline">
            Telefona bildirim ayarı →
          </Link>
        </div>
      </div>

      {hata && <p className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-down">{hata}</p>}
      {eklendi && <p className="rounded-md border border-[var(--up)]/40 bg-[var(--up)]/10 px-3 py-2 text-sm text-up">Uyarı kuruldu.</p>}

      <section className="space-y-3 rounded-xl border border-border bg-surface p-4">
        <div className="flex flex-wrap gap-1.5">
          {[...QUICK_PICKS, ...held.map((t) => ({ ticker: t, label: tickerLabel(t) }))].map((p) => (
            <Link
              key={p.ticker}
              href={`/uyarilar?sembol=${encodeURIComponent(p.ticker)}`}
              className={`rounded-full border px-2.5 py-1 text-xs ${p.ticker === sembol.toUpperCase() ? "border-accent bg-accent text-accent-fg" : "border-border text-muted hover:text-foreground"}`}
            >
              {p.label}
            </Link>
          ))}
        </div>
        <form action={addAlertAction} className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span className="text-muted">Sembol</span>
            <TickerInput key={sembol} defaultValue={sembol.toUpperCase()} className={input} />
            {pick && (
              <span className="block text-xs text-muted">
                Şu an <span className="num text-foreground">{fmtPrice(pick.price, pick.ccy)}</span>
                {pick.asOf ? ` (${pick.asOf} kapanışı)` : ""}
              </span>
            )}
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-muted">Seviye</span>
            <input name="level" required inputMode="decimal" placeholder="ör. 350 ya da %-10" className={`${input} num`} />
            <span className="block text-xs text-muted">Yüzde yazarsan şu anki fiyata göre hesaplanır.</span>
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-muted">Ne zaman</span>
            <select name="direction" defaultValue="auto" className={input}>
              <option value="auto">Otomatik (seviye fiyatın üstündeyse çıkınca, altındaysa inince)</option>
              <option value="up">Seviyeye çıkınca ya da üstüne geçince</option>
              <option value="down">Seviyeye inince ya da altına düşünce</option>
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-muted">Not (isteğe bağlı)</span>
            <input name="note" maxLength={120} placeholder="ör. Yarısını sat" className={input} />
          </label>
          <div className="sm:col-span-2">
            <button className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-fg hover:bg-accent-strong">Uyarı kur</button>
          </div>
        </form>
        <p className="text-xs text-muted">
          Hisse ve coin için Yahoo sembolü (NVDA, THYAO.IS, BTC-USD, XAUT-USD), altın için gram ya da çeyrek (TL, Genel Bakış&apos;taki makasla), &quot;Aile toplamı&quot; için
          portföyün son kapanış değeri (TL) kullanılır. TEFAS fonları ve BES günlük girildiği için uyarı kurulamaz.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-medium">Bekleyen ({active.length})</h2>
        {active.length === 0 ? (
          <p className="rounded-lg border border-border bg-surface p-4 text-sm text-muted">Bekleyen uyarı yok.</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border bg-surface text-sm">
            {active.map((a) => {
              const p = priceOf(a.ticker);
              const ccy: AlertCcy = p?.ccy ?? guessCcy(a.ticker);
              const dist = p && p.price.gt(0) ? distance(a.level, p.price) : null;
              return (
                <li key={a.id} className="flex items-center gap-3 px-4 py-3">
                  <span aria-hidden className={`text-base ${a.direction === "up" ? "text-up" : "text-down"}`}>
                    {a.direction === "up" ? "↑" : "↓"}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">
                      {alertLabel(a.ticker)} <span className="num">{fmtPrice(a.level, ccy)}</span>{" "}
                      <span className="text-xs font-normal text-muted">{a.direction === "up" ? "üstüne çıkınca" : "altına inince"}</span>
                    </div>
                    <div className="num text-xs text-muted">
                      {p ? `Şu an ${fmtPrice(p.price, p.ccy)}` : "Fiyat alınamadı"}
                      {dist ? ` · ${pct(dist.abs(), 1)} ${dist.gt(0) ? "yukarıda" : "aşağıda"}` : ""}
                      {a.note ? ` · ${a.note}` : ""}
                    </div>
                  </div>
                  <form action={deleteAlertAction}>
                    <input type="hidden" name="id" value={a.id} />
                    <button className="rounded-md border border-border px-2.5 py-1 text-xs text-muted hover:text-down">Sil</button>
                  </form>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {fired.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium">Tetiklenenler</h2>
          <ul className="divide-y divide-border rounded-xl border border-border bg-surface text-sm">
            {fired.map((a) => {
              const ccy: AlertCcy = priceOf(a.ticker)?.ccy ?? guessCcy(a.ticker);
              return (
                <li key={a.id} className="flex items-center gap-3 px-4 py-3 opacity-80">
                  <span aria-hidden className="text-base text-muted">✓</span>
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">
                      {alertLabel(a.ticker)} <span className="num">{fmtPrice(a.level, ccy)}</span>{" "}
                      <span className="text-xs font-normal text-muted">{a.direction === "up" ? "üstüne çıktı" : "altına indi"}</span>
                    </div>
                    <div className="num text-xs text-muted">
                      {when(a.triggeredAt!)}
                      {a.triggeredPrice ? ` · ${fmtPrice(D(a.triggeredPrice), ccy)}` : ""}
                      {a.note ? ` · ${a.note}` : ""}
                    </div>
                  </div>
                  <form action={rearmAlertAction}>
                    <input type="hidden" name="id" value={a.id} />
                    <input type="hidden" name="ticker" value={a.ticker} />
                    <button className="rounded-md border border-border px-2.5 py-1 text-xs hover:bg-background">Yeniden kur</button>
                  </form>
                  <form action={deleteAlertAction}>
                    <input type="hidden" name="id" value={a.id} />
                    <button className="rounded-md border border-border px-2.5 py-1 text-xs text-muted hover:text-down">Sil</button>
                  </form>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
