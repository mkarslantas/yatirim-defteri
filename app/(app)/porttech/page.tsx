import Link from "next/link";
import { UzunVadeRozeti } from "@/components/TeknikOzet";
import { getDb } from "@/lib/db/client";
import { STAGE_LABEL } from "@/lib/engine";
import { trDate } from "@/lib/format";
import { getPorttech, type TechRow } from "@/lib/porttech";
import { getPrefs } from "@/lib/prefs";
import { sectorLabel } from "@/lib/sectors";

export const metadata = { title: "Teknik durum" };

export const dynamic = "force-dynamic";

const nf = (d = 2) => new Intl.NumberFormat("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d });
const pc = (v: number | null, d = 1, signed = false) => (v == null ? "—" : `${v < 0 ? "−" : signed && v > 0 ? "+" : ""}%${nf(d).format(Math.abs(v) * 100)}`);
const usd = (v: number) => `${nf(2).format(v)} $`;
const short = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("tr-TR", { day: "numeric", month: "short", timeZone: "UTC" });

const TONE: Record<string, { bar: string; text: string; icon: string }> = {
  Güçlü: { bar: "border-l-[var(--up)]", text: "text-up", icon: "bg-up" },
  Sağlıklı: { bar: "border-l-[var(--up)]", text: "text-up", icon: "bg-up" },
  Kırılgan: { bar: "border-l-[var(--amber)]", text: "text-amber", icon: "bg-amber" },
  Bitti: { bar: "border-l-[var(--down)]", text: "text-down", icon: "bg-down" },
};
const STAGE_TONE = { 1: "text-muted", 2: "text-up", 3: "text-amber", 4: "text-down" } as const;

/** Porttech (§9.10): hisselerin teknik durumu. Anlatı (Claude) sonra eklenecek; sayılar burada. */
export default async function PorttechPage() {
  const { scope, currency } = await getPrefs();
  const t = await getPorttech(getDb(), scope, currency);
  if (!t.rows.length) return <div className="rounded-lg border border-border bg-surface p-6 text-sm text-muted">Teknik durum hisse pozisyonu olunca hesaplanır.</div>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-lg font-bold">Teknik durum</h1>
        <span className="text-xs text-muted">{t.asOf ? `${trDate(t.asOf)} kapanışıyla` : "Fiyat geçmişi yok"}</span>
      </div>
      <p className="rounded-lg border border-border bg-surface px-4 py-3 text-sm">{t.summary}</p>

      <div className="overflow-x-auto rounded-xl border border-border bg-surface">
        <table className="w-full min-w-[1120px] text-sm">
          <thead className="bg-surface-2 text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="px-3 py-2 text-left font-normal">Hisse</th>
              <th className="px-3 py-2 text-right font-normal">Pay</th>
              <th className="px-3 py-2 text-right font-normal">Fiyat</th>
              <th className="px-3 py-2 text-right font-normal">Gün</th>
              <th className="px-3 py-2 text-left font-normal" title="200 günlük ortalama, 12 aylık momentum, S&P 500'e göre güç">
                Uzun vade
              </th>
              <th className="px-3 py-2 text-left font-normal">Trend puanı</th>
              <th className="px-3 py-2 text-left font-normal">Weinstein</th>
              <th className="px-3 py-2 text-right font-normal" title="Son 60 seanstaki, fiyatın altındaki en yakın swing dibi">
                Çıkış fiyatı
              </th>
              <th className="px-3 py-2 text-right font-normal" title="Son 22 günün en yükseği − 3 × ortalama günlük aralık (ATR)">
                İz süren stop
              </th>
              <th className="px-3 py-2 text-right font-normal" title="Fiyatın üstündeki en yakın swing tepesi ya da 52 hafta zirvesi">
                Direnç
              </th>
              <th className="px-3 py-2 text-left font-normal">Sektör</th>
            </tr>
          </thead>
          <tbody>
            {t.rows.map((r) => (
              <Row key={r.ticker} r={r} />
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {t.rows
          .filter((r) => r.trend)
          .map((r) => (
            <Card key={r.ticker} r={r} />
          ))}
      </div>

      <details className="rounded-lg border border-border bg-surface px-4 py-3 text-xs text-muted">
        <summary className="cursor-pointer text-sm text-foreground">Bu sayılar nasıl hesaplanıyor?</summary>
        <ul className="mt-2 list-disc space-y-1 pl-4">
          <li>
            <b className="text-foreground">Uzun vade (0–3):</b> fiyat 200 günlük ortalamanın üstünde mi, 12 aylık momentum (son ay hariç) artıda mı, aynı dönemde S&amp;P 500&apos;ü geçmiş mi. Ayrıntı ve
            grafik için hissenin adına dokun.
          </li>
          <li>
            <b className="text-foreground">İz süren stop:</b> son 22 günün en yükseğinden, 22 günlük ortalama günlük aralığın (ATR) 3 katı aşağısı. Hisse yükseldikçe yukarı gelir; oynak hissede daha uzakta
            durur.
          </li>
          <li>
            <b className="text-foreground">Trend puanı (0–100):</b> fiyatın 20/50/200 günlük ortalamaların üstünde olması, 50 günlüğün 200 günlüğün üstünde olması, ortalamaların eğimi, RSI, 52 hafta
            zirvesine yakınlık ve son 20 günde yükselen/düşen günlerin hacmi. ≥85 Güçlü, 65–84 Sağlıklı, 40–64 Kırılgan, &lt;40 Bitti. 200 günlük geçmişi olmayan hissede puan kalan bileşenlerden ölçeklenir.
          </li>
          <li>
            <b className="text-foreground">Weinstein evresi:</b> haftalık kapanış ve 30 haftalık ortalama. Evre 2 yükseliş (fiyat ortalamanın üstünde, ortalama yükseliyor), Evre 4 düşüş, Evre 1 düşüşten
            sonra yatay taban, Evre 3 yükselişten sonra yatay tepe.
          </li>
          <li>
            <b className="text-foreground">Çıkış fiyatı:</b> son 60 seanstaki, iki yanındaki ikişer günden daha düşük olan ve bugünkü fiyatın altındaki en yakın dip. Trend bozulursa bakılacak seviye; öneri
            değildir.
          </li>
        </ul>
        <p className="mt-2">Bu sayfa geçmiş fiyatlardan hesaplanan göstergeleri gösterir, yatırım tavsiyesi değildir.</p>
      </details>
    </div>
  );
}

function Row({ r }: { r: TechRow }) {
  const tone = r.trend ? TONE[r.trend.label] : null;
  return (
    <tr className="border-t border-border">
      <td className={`border-l-[3px] px-3 py-2 ${tone?.bar ?? "border-l-transparent"}`}>
        <Link href={`/porttech/${encodeURIComponent(r.ticker)}`} title="Grafik ve göstergeler" className="font-bold hover:text-seafoam">
          {r.ticker}
        </Link>
      </td>
      <td className="num px-3 py-2 text-right">{pc(r.weight)}</td>
      <td className="num px-3 py-2 text-right">{r.price == null ? "—" : usd(r.price)}</td>
      <td className={`num px-3 py-2 text-right ${r.todayPct == null ? "" : r.todayPct >= 0 ? "text-up" : "text-down"}`}>{pc(r.todayPct, 2, true)}</td>
      <td className="whitespace-nowrap px-3 py-2">
        <UzunVadeRozeti l={r.long} />
      </td>
      <td className="whitespace-nowrap px-3 py-2">
        {r.trend ? (
          <span className={tone!.text}>
            <b className="num">{r.trend.score}</b> {r.trend.arrow} {r.trend.label}
            {r.trend.short && <span className="ml-1 text-[11px] text-muted">(200 gün yok)</span>}
          </span>
        ) : (
          <span className="text-muted">—</span>
        )}
      </td>
      <td className="whitespace-nowrap px-3 py-2">
        {r.stage ? <span className={STAGE_TONE[r.stage]}>{STAGE_LABEL[r.stage]}</span> : <span className="text-muted">—</span>}
        {r.bigMove && (
          <span className={`ml-2 rounded px-1.5 py-0.5 text-[11px] ${r.change4w! < 0 ? "bg-[var(--down)]/15 text-down" : "bg-[var(--up)]/15 text-up"}`}>4 haftada {pc(r.change4w, 0, true)}</span>
        )}
      </td>
      <td className="num whitespace-nowrap px-3 py-2 text-right">
        {r.exit ? (
          <>
            {usd(r.exit.price)} <span className="text-down">({pc(r.exit.dist)})</span>
          </>
        ) : (
          "—"
        )}
      </td>
      <td className="num whitespace-nowrap px-3 py-2 text-right">
        {r.stop ? (
          <>
            {usd(r.stop.price)} {r.stop.broken ? <span className="text-down">(altında)</span> : <span className="text-muted">({pc(r.stop.dist)})</span>}
          </>
        ) : (
          "—"
        )}
      </td>
      <td className="num whitespace-nowrap px-3 py-2 text-right">
        {r.resistance ? (
          <>
            {usd(r.resistance.price)} <span className="text-muted">({pc(r.resistance.dist, 1, true)})</span>
          </>
        ) : r.price ? (
          "Zirvede"
        ) : (
          "—"
        )}
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-xs text-muted">
        {sectorLabel(r.sector)}
        {r.sectorEtf && <span className="ml-1">· {r.sectorEtf}</span>}
      </td>
    </tr>
  );
}

function Card({ r }: { r: TechRow }) {
  const t = r.trend!;
  const tone = TONE[t.label];
  const ma = (label: string, v: number | null) => (v == null || r.price == null ? null : `${label} ${usd(v)} (${r.price >= v ? "üstünde" : "altında"})`);
  const lines = [ma("SMA20", t.sma20), ma("SMA50", t.sma50), ma("SMA200", t.sma200)].filter(Boolean);
  return (
    <div className={`space-y-1.5 rounded-xl border border-l-[3px] border-border bg-surface p-4 ${tone.bar}`}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-bold">
          <span aria-hidden className={`mr-1.5 inline-block h-2.5 w-2.5 rounded-full align-middle ${tone.icon}`} />
          <Link href={`/porttech/${encodeURIComponent(r.ticker)}`} className="hover:text-seafoam">
            {r.ticker}
          </Link>{" "}
          <span className="text-xs font-normal text-muted">{pc(r.weight)}</span>
        </span>
        <span className={`text-sm ${tone.text}`}>
          <b className="num">{t.score}</b> · {t.label}
        </span>
      </div>
      <div className="text-xs text-muted">
        {r.exit ? `Çıkış ${usd(r.exit.price)} (${pc(r.exit.dist)}) · son swing dibi (${short(r.exit.date)})` : "Yakın swing dibi yok"}
        {r.stage ? ` · ${STAGE_LABEL[r.stage]}` : ""}
      </div>
      <div className="text-xs">{lines.join(" · ")}</div>
      <div className="text-xs text-muted">
        RSI {t.rsi == null ? "—" : nf(0).format(t.rsi)}
        {r.pivot && ` · pivot ${usd(r.pivot.p)} (destek ${usd(r.pivot.s1)}, direnç ${usd(r.pivot.r1)})`}
      </div>
    </div>
  );
}
