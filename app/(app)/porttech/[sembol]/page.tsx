import Link from "next/link";
import { notFound } from "next/navigation";
import { TeknikGrafik } from "@/components/TeknikGrafik";
import { uzunVadeDurumu } from "@/components/TeknikOzet";
import { getDb } from "@/lib/db/client";
import { STAGE_LABEL } from "@/lib/engine";
import { trDate } from "@/lib/format";
import { getPortfolio } from "@/lib/portfolio";
import { getTickerTech } from "@/lib/porttech";
import { getPrefs } from "@/lib/prefs";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ sembol: string }> };

const nf = (d = 2) => new Intl.NumberFormat("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d });
const pc = (v: number, d = 1) => `${v < 0 ? "−" : v > 0 ? "+" : ""}%${nf(d).format(Math.abs(v) * 100)}`;
const usd = (v: number) => `${nf().format(v)} $`;

export async function generateMetadata({ params }: Props) {
  return { title: `${decodeURIComponent((await params).sembol)} · Teknik` };
}

/** Tek hissenin teknik görünümü: uzun vade kontrolleri, iz süren stop, grafik. */
export default async function TickerPage({ params }: Props) {
  const ticker = decodeURIComponent((await params).sembol).toUpperCase();
  const db = getDb();
  const t = getTickerTech(db, ticker);
  if (!t) notFound();
  const { scope, currency } = await getPrefs();
  const pos = (await getPortfolio(db, scope, currency)).positions.find((x) => x.ticker === ticker && x.qty.gt("0.000001"));
  const l = t.long;
  const d = uzunVadeDurumu(l);
  const yok = "En az 1 yıllık fiyat geçmişi gerekir.";

  return (
    <div className="space-y-4">
      <div>
        <Link href="/porttech" className="text-xs text-muted hover:text-foreground">
          ‹ Teknik durum
        </Link>
        <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1" data-acik>
          <h1 className="text-lg font-bold">{ticker}</h1>
          {t.name && <span className="text-sm text-muted">{t.name}</span>}
          <span className="num font-semibold">{usd(t.last.close)}</span>
          {t.dayPct != null && <span className={`num text-sm ${t.dayPct < 0 ? "text-down" : "text-up"}`}>{pc(t.dayPct, 2)}</span>}
          <span className="text-xs text-muted">{trDate(t.last.date)} kapanışı</span>
        </div>
      </div>

      <section className="space-y-3">
        <h2>
          Uzun vade görünümü:{" "}
          <span className={d.cls}>
            {d.label}
            {l.known > 0 && (
              <span className="num">
                {" "}
                ({l.passed}/{l.known})
              </span>
            )}
          </span>
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-acik>
          <Kutu ok={l.checks.sma} baslik="200 günlük ortalama" deger={l.vsSma == null ? "—" : pc(l.vsSma)}>
            {l.vsSma == null ? "En az 200 işlem günlük geçmiş gerekir." : l.vsSma > 0 ? "Fiyat ortalamanın üstünde, ana yön yukarı." : "Fiyat ortalamanın altında, ana yön zayıf."}
          </Kutu>
          <Kutu ok={l.checks.momentum} baslik="12 aylık momentum" deger={l.momentum == null ? "—" : pc(l.momentum)}>
            {l.momentum == null ? yok : "12 ay öncesinden 1 ay öncesine getiri. Son ay, kısa süreli geri dönüşler yanıltmasın diye sayılmaz."}
          </Kutu>
          <Kutu ok={l.checks.relative} baslik="S&P 500'e göre güç" deger={l.momentum == null || l.indexMomentum == null ? "—" : `${pc(l.momentum - l.indexMomentum).slice(0, 1)}${nf(1).format(Math.abs(l.momentum - l.indexMomentum) * 100)} puan`}>
            {l.indexMomentum == null ? yok : `Aynı dönemde endeks ${pc(l.indexMomentum)}. ${l.checks.relative ? "Hisse endeksi geçmiş." : "Endeks fonu daha çok kazandırmış."}`}
          </Kutu>
          <Kutu ok={t.stop ? !t.stop.broken : null} baslik="İz süren stop" deger={t.stop ? usd(t.stop.price) : "—"}>
            {!t.stop ? "En az 23 işlem günlük geçmiş gerekir." : t.stop.broken ? "Son kapanış bu seviyenin altında." : `Son kapanışın ${pc(t.stop.dist).replace("−", "")} altında.`}
            {t.atrPct != null && ` Hissenin tipik günlük aralığı %${nf(1).format(t.atrPct * 100)}.`}
          </Kutu>
        </div>
        <p className="text-xs text-muted">
          {t.trend && `Trend puanı ${t.trend.score} (${t.trend.label})`}
          {t.trend && t.stage && " · "}
          {t.stage && STAGE_LABEL[t.stage]}
        </p>
      </section>

      <TeknikGrafik points={t.points} cost={pos ? pos.avgCost.toNumber() : null} />

      <nav className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-muted">
        <Link href={`/simulator?sembol=${encodeURIComponent(ticker)}`} className="hover:text-foreground">
          Simülatörde dene
        </Link>
        <Link href={`/islemler?sembol=${encodeURIComponent(ticker)}`} className="hover:text-foreground">
          İşlemleri
        </Link>
        <Link href="/uyarilar" className="hover:text-foreground">
          Fiyat uyarısı kur
        </Link>
      </nav>

      <details className="rounded-lg border border-border bg-surface px-4 py-3 text-xs text-muted">
        <summary className="cursor-pointer text-sm text-foreground">Bunlara nasıl bakmalı?</summary>
        <ul className="mt-2 list-disc space-y-1 pl-4">
          <li>
            <b className="text-foreground">Ayda bir bak.</b> Uzun vade kontrolleri ay sonu kararları için tasarlandı. Her gün bakmak gereksiz alım satıma iter.
          </li>
          <li>
            <b className="text-foreground">Amaç zararı sınırlamak.</b> Ortalama kuralı endekslerde getiriyi değil, asıl büyük düşüşleri azaltmasıyla bilinir. Tek hissede daha az güvenilirdir.
          </li>
          <li>
            <b className="text-foreground">RSI ve MACD sinyale katılmaz.</b> Masrafları hesaba katan geniş testlerde bu tür kurallar al ve tut yöntemini geçemedi. Yalnız zamanlama bilgisi olarak grafikte
            duruyor.
          </li>
          <li>
            <b className="text-foreground">Ayarlar standart:</b> 200 gün, 12 eksi 1 ay, stop için 22 gün ve 3 kat ATR, RSI 14, MACD 12/26/9. Hisseye göre ayarlamak geçmişe uydurmak olur.
          </li>
        </ul>
        <p className="mt-2">Hesaplar kapanış fiyatıyladır, temettü dahil değildir. Yatırım tavsiyesi değildir.</p>
      </details>
    </div>
  );
}

function Kutu({ ok, baslik, deger, children }: { ok: boolean | null; baslik: string; deger: string; children: React.ReactNode }) {
  return (
    <div className={`rounded-xl border border-l-[3px] border-border bg-surface p-4 ${ok == null ? "" : ok ? "border-l-[var(--up)]" : "border-l-[var(--down)]"}`}>
      <div className="flex items-center justify-between gap-2 text-xs text-muted">
        {baslik}
        <span className={ok == null ? "" : ok ? "text-up" : "text-down"}>{ok == null ? "Veri yok" : ok ? "✓ Olumlu" : "✕ Olumsuz"}</span>
      </div>
      <div className="num mt-1 text-lg font-bold">{deger}</div>
      <p className="mt-1 text-xs text-muted">{children}</p>
    </div>
  );
}
