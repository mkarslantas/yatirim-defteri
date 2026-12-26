import Link from "next/link";
import { saveKorumaPlanAction, saveKorumaSettingsAction } from "@/app/koruma-actions";
import { EARNINGS_DAYS, MARKET_ALARMS, PANIC_VIX, STOCK_STOPS } from "@/config/koruma";
import { getDb } from "@/lib/db/client";
import { pct, trDate, trDay } from "@/lib/format";
import { MARKET_ADVICE, MARKET_LABEL, earningsSoon, korumaPlans, korumaSettings, marketRisk, stockDrops, type MarketAlarm, type StockDrop } from "@/lib/koruma";
import { getPrefs } from "@/lib/prefs";
import { liveQuotes } from "@/lib/quotes";

export const metadata = { title: "Kayıp alarmları" };

export const dynamic = "force-dynamic";

const nf = (v: number, d = 2) => new Intl.NumberFormat("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d }).format(v);
const TONE = ["text-up", "text-amber", "text-down"] as const;
const EDGE = ["border-l-[var(--up)]", "border-l-[var(--amber)]", "border-l-[var(--down)]"] as const;
const A = MARKET_ALARMS;

/** Göstergelerin ekrandaki adı, değeri ve açıklaması. `main`: risk durumunu belirleyen ikili. */
const INFO: Record<MarketAlarm["key"], { title: string; main: boolean; value: (v: number) => string; text: string }> = {
  trend: { title: "Ana yön", main: true, value: (v) => pct(v, 1, true), text: `200 günlük ortalamaya uzaklık. ${pct(A.trend.on[0], 0)} altına inince açılır, ${pct(A.trend.on[0], 0)} üstüne çıkınca kapanır.` },
  vol: { title: "Oynaklık", main: true, value: (v) => pct(v, 0), text: `Son 20 günün yıllık oynaklığı. ${pct(A.vol.on[0], 0)} üstünde açılır, ${pct(A.vol.off[0], 0)} altında kapanır.` },
  drop: { title: "Zirveden düşüş", main: false, value: (v) => pct(-v), text: `52 haftanın en yüksek kapanışına göre. ${pct(A.drop.on[0], 0)} ve ${pct(A.drop.on[1], 0)} düşüşte haber verir.` },
  curve: { title: "Korku eğrisi", main: false, value: (v) => nf(v), text: "Kısa vadeli korku (VIX) bölü 3 aylık korku. 3 kapanış 1'in üstünde kalırsa piyasa gergin demektir. Bildirim göndermez." },
};

export default async function KorumaPage({ searchParams }: { searchParams: Promise<{ kaydedildi?: string }> }) {
  const { kaydedildi } = await searchParams;
  const db = getDb();
  const { scope } = await getPrefs();
  const set = korumaSettings(db);
  const m = marketRisk(db);
  const stocks = stockDrops(db, scope);
  const plans = korumaPlans(db);
  const soon = stocks.length ? earningsSoon(stocks.map((s) => s.ticker), (await liveQuotes(db, stocks.map((s) => s.ticker))).quotes) : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-lg font-bold">Kayıp alarmları</h1>
        <span className="text-xs text-muted">{m.asOf ? `${trDate(m.asOf)} kapanışıyla` : "Fiyat geçmişi yok"}</span>
      </div>

      <section className="space-y-3">
        <div className={`rounded-xl border border-l-[3px] border-border bg-surface p-4 ${m.level == null ? "" : EDGE[m.level]}`}>
          <div className="etiket">Nasdaq risk durumu</div>
          {m.level == null ? (
            <p className="mt-1 text-sm text-muted">Hesap için Nasdaq&apos;ın en az 200 işlem günlük fiyat geçmişi gerekir.</p>
          ) : (
            <>
              <div className={`mt-1 text-2xl font-bold ${TONE[m.level]}`}>
                {MARKET_LABEL[m.level]}
                {m.since && <span className="ml-2 text-sm font-normal text-muted">{trDate(m.since)} gününden beri</span>}
              </div>
              <p className="mt-1 text-sm">{MARKET_ADVICE[m.level]}</p>
              {m.vix != null && m.vix >= PANIC_VIX && (
                <p className="mt-2 text-sm text-amber">VIX {nf(m.vix, 1)}. Geçmişte 30&apos;un üstündeki kapanışlardan sonraki 12 ay çoğunlukla artıda bitti: bu bir satış işareti değil, panikle satma.</p>
              )}
            </>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {m.alarms.map((a) => (
            <Gosterge key={a.key} a={a} />
          ))}
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-medium">Hisselerin</h2>
        {soon.length > 0 && (
          <p className="rounded-lg border border-[var(--amber)]/40 bg-[var(--amber)]/10 px-4 py-2.5 text-sm">
            <b className="text-amber">Yaklaşan bilanço:</b> {soon.map((e) => `${e.ticker} ${trDay(e.date)}`).join(", ")}. Fiyat boşlukla açılabilir, zarar durdur emri bunu engellemez.
          </p>
        )}
        {stocks.length === 0 ? (
          <p className="rounded-lg border border-border bg-surface p-4 text-sm text-muted">Bu kapsamda hisse yok.</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border bg-surface text-sm">
            {stocks.map((s) => (
              <Hisse key={s.ticker} s={s} plan={plans[s.ticker] ?? ""} />
            ))}
          </ul>
        )}
        <p className="text-xs text-muted">
          Zirve, elindeki en eski alımdan beri görülen en yüksek kapanıştır; açılan ilk alarm, düşüş sınırın yarısına inince kapanır. Planını sakin günde yaz: alarm çaldığında bildirimin içinde o cümle görünür. Maliyete göre zarar sınırı için{" "}
          <Link href="/kurallar" className="text-seafoam hover:underline">
            Kurallarım
          </Link>
          .
        </p>
      </section>

      <section id="ayar" className="space-y-3 rounded-xl border border-border bg-surface p-4 text-sm">
        <h2 className="font-medium">Ne zaman haber verilsin?</h2>
        {kaydedildi && <p className="text-xs text-up">Kaydedildi.</p>}
        <form action={saveKorumaSettingsAction} className="space-y-3">
          <Secenek name="market" on={set.market} title="Nasdaq risk durumu" text="Durum kötüleşince, sakinleşince ve endeks zirvesinden %10 ya da %20 düşünce." />
          <Secenek name="stock" on={set.stock} title="Hissede zirveden düşüş" text="Aşağıdaki sınırda, sonra %35 ve %50 düşüşte birer kez." />
          <label className="flex flex-wrap items-center gap-2 pl-6">
            <span className="text-muted">İlk alarm</span>
            <select name="stop" defaultValue={String(set.stop)} className="rounded-md border border-border bg-background px-2 py-1.5">
              {STOCK_STOPS.map((s) => (
                <option key={s} value={String(s)}>
                  {pct(s, 0)} düşüşte
                </option>
              ))}
            </select>
          </label>
          <Secenek name="earnings" on={set.earnings} title="Yaklaşan bilanço" text={`Elindeki hissenin bilançosuna ${EARNINGS_DAYS} gün kala.`} />
          <button className="rounded-md bg-accent px-4 py-2 font-medium text-accent-fg hover:bg-accent-strong">Kaydet</button>
        </form>
        <p className="text-xs text-muted">
          Alarmlar her işlem günü kapanıştan sonra bir kez denenir ve{" "}
          <Link href="/bildirimler#telefon" className="text-seafoam hover:underline">
            telefonuna gönderilir
          </Link>
          .
        </p>
      </section>

      <details className="rounded-lg border border-border bg-surface px-4 py-3 text-xs text-muted">
        <summary className="cursor-pointer text-sm text-foreground">Bu alarmlara ne kadar güvenmeli?</summary>
        <ul className="mt-2 list-disc space-y-1 pl-4">
          <li>
            <b className="text-foreground">Riski gösterir, yönü bilmez.</b> Nasdaq&apos;ın 1999–2018 verisinde ana yön ve oynaklık alarmı birlikte açıkken yıllık oynaklık %40, ikisi de kapalıyken %15 oldu.
            Sonraki 3 ayda görülen en kötü düşüşün ortancası %11&apos;e karşı %3. 2019–2026&apos;da fark küçüldü (%7&apos;ye karşı %4) ve tek başına &quot;Dikkat&quot; bir şey ayırt etmedi.
          </li>
          <li>
            <b className="text-foreground">Kazancı artırması beklenmez.</b> 2019–2026&apos;da &quot;Yüksek risk&quot;te satıp alarm bitince dönen biri en çok %20 düşüş gördü, al ve tutta bu %36 oldu. Karşılığında yıllık getiri %18 yerine %15&apos;te kaldı.
          </li>
          <li>
            <b className="text-foreground">Hızlı çöküşte geç kalır.</b> &quot;Yüksek risk&quot; 2020&apos;de zirveden %19, 2022&apos;de %12, 2025&apos;te %13 düşüşte açıldı. Kapanışla hesaplanır; bir gecede gelen düşüşü önceden haber veremez. Asıl koruma tek hissenin payını sınırlı tutmaktır.
          </li>
          <li>
            <b className="text-foreground">%20 neden?</b> ABD hisselerinde 1926–2016 çalışmasında zirveden %20 düşüşte satmak en kötü ayları hafifletti, ortalama getiriyi (büyük şirket ağırlıklı) düşürmedi.
            %5 gibi dar sınırlar getiriyi belirgin azalttı.
          </li>
        </ul>
        <p className="mt-2">Yatırım tavsiyesi değildir. Alarm hiçbir işlem yapmaz.</p>
      </details>
    </div>
  );
}

function Gosterge({ a }: { a: MarketAlarm }) {
  const i = INFO[a.key];
  const tone = Math.min(a.level, 2) as 0 | 1 | 2;
  return (
    <div className={`rounded-xl border border-l-[3px] border-border bg-surface p-4 ${a.value == null ? "" : EDGE[tone]}`}>
      <div className="flex items-center justify-between gap-2 text-xs text-muted">
        <span>
          {i.title}
          {!i.main && " (bilgi)"}
        </span>
        <span className={a.value == null ? "" : TONE[tone]}>{a.value == null ? "Veri yok" : a.level ? "Alarm açık" : "Kapalı"}</span>
      </div>
      <div className="num mt-1 text-lg font-bold">{a.value == null ? "—" : i.value(a.value)}</div>
      <p className="mt-1 text-xs text-muted">
        {i.text}
        {a.since && ` ${trDate(a.since)} gününden beri açık.`}
      </p>
    </div>
  );
}

function Hisse({ s, plan }: { s: StockDrop; plan: string }) {
  const tone = s.level >= 2 ? "text-down" : s.level ? "text-amber" : "text-muted";
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <div className="min-w-[12rem] flex-1">
        <div>
          <Link href={`/porttech/${encodeURIComponent(s.ticker)}`} className="font-bold hover:text-seafoam">
            {s.ticker}
          </Link>{" "}
          <span className={`num ${tone}`}>{s.drop < 0.0005 ? "zirvesinde" : `zirvesinden ${pct(-s.drop)}`}</span>
          {s.level > 0 && <span className={`ml-2 text-xs ${tone}`}>{s.level >= 2 ? "Yeniden değerlendir" : "Alarm açık"}</span>}
        </div>
        <div className="text-xs text-muted [font-variant-numeric:tabular-nums]">
          Kapanış {nf(s.close)} $ · zirve {nf(s.peak)} $ ({trDay(s.peakDate)})
          {s.level ? ` · ${trDay(s.since!)} gününden beri` : ` · alarm ${nf(s.stopPrice)} $`}
        </div>
      </div>
      <form action={saveKorumaPlanAction} className="flex w-full gap-2 sm:w-auto sm:min-w-[22rem]">
        <input type="hidden" name="ticker" value={s.ticker} />
        <input name="plan" defaultValue={plan} maxLength={160} aria-label={`${s.ticker} planı`} placeholder="Planım: ör. yarısını satarım" className="min-w-0 flex-1 rounded-md border border-border bg-background px-3 py-1.5 text-sm" />
        <button className="rounded-md border border-border px-2.5 py-1 text-xs text-muted hover:text-foreground">Kaydet</button>
      </form>
    </li>
  );
}

function Secenek({ name, on, title, text }: { name: string; on: boolean; title: string; text: string }) {
  return (
    <label className="flex items-start gap-2">
      <input type="checkbox" name={name} value="1" defaultChecked={on} className="mt-1 accent-[var(--accent)]" />
      <span>
        {title}
        <span className="block text-xs text-muted">{text}</span>
      </span>
    </label>
  );
}
