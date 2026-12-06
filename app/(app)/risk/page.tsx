import Link from "next/link";
import { HEALTH_BANDS } from "@/config/health";
import { getDb } from "@/lib/db/client";
import { money, pct, trDate } from "@/lib/format";
import { getPrefs } from "@/lib/prefs";
import { sectorLabel } from "@/lib/sectors";
import { RuleAlerts } from "@/components/RuleAlerts";
import { evaluateRules, getRules } from "@/lib/rules";
import { BETA_DAYS, VOL_DAYS, getRisk, type Level } from "@/lib/risk";

export const metadata = { title: "Risk" };

export const dynamic = "force-dynamic";

const sectorTr = (s: string) => (s === "ETF" ? "ETF (sektöre bölünmedi)" : sectorLabel(s));

const LEVEL = {
  green: { cls: "text-up", dot: "bg-[var(--up)]", label: "İyi" },
  yellow: { cls: "text-amber", dot: "bg-[var(--amber)]", label: "Dikkat" },
  red: { cls: "text-down", dot: "bg-[var(--down)]", label: "Yüksek" },
} satisfies Record<Level, unknown>;

const num = (v: number, d = 2) => new Intl.NumberFormat("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d }).format(v).replace("-", "−");

/** Risk (§4.7–4.8): sağlık skoru, yoğunluk, beta, oynaklık, stres senaryoları, zirveden uzaklık. */
export default async function RiskPage() {
  const { scope, currency } = await getPrefs();
  const r = await getRisk(getDb(), scope, currency);
  const ruleSet = getRules(getDb(), scope);
  const violations = evaluateRules(ruleSet, r, null);
  const p = r.portfolio;

  if (!p.hasStockAccounts || r.count === 0)
    return <div className="rounded-lg border border-border bg-surface p-6 text-sm text-muted">Risk ölçüleri hisse pozisyonu olunca hesaplanır.</div>;

  const ccy = currency === "TRY" && p.usdTry ? "TRY" : "USD";
  const m = (usd: number, signed = false) => money(ccy === "TRY" ? usd * p.usdTry!.toNumber() : usd, ccy, 0, signed);
  const score = r.health?.score ?? null;
  const scoreCls = score == null ? "text-muted" : score >= 80 ? "text-up" : score >= 50 ? "text-amber" : "text-down";

  const bands = [
    {
      title: "Tek pozisyon",
      value: r.maxPosition ? `${r.maxPosition.ticker} ${pct(r.maxPosition.share, 1)}` : "—",
      level: r.maxPosition?.level,
      penalty: r.health?.parts.position,
      rule: `≤ ${pct(HEALTH_BANDS.position.green, 0)} iyi · > ${pct(HEALTH_BANDS.position.red, 0)} yüksek`,
    },
    {
      title: "Sektör",
      value: r.maxSector ? `${sectorTr(r.maxSector.sector)} ${pct(r.maxSector.share, 1)}` : "Sektör bilgisi yok",
      level: r.maxSector?.level,
      penalty: r.health?.parts.sector,
      rule: `≤ ${pct(HEALTH_BANDS.sector.green, 0)} iyi · > ${pct(HEALTH_BANDS.sector.red, 0)} yüksek`,
    },
    {
      title: "Beta (NDX)",
      value: r.beta ? num(r.beta.value) : "Fiyat geçmişi yetersiz",
      level: r.beta?.level,
      penalty: r.health?.parts.beta,
      rule: `≤ ${num(HEALTH_BANDS.beta.green)} iyi · > ${num(HEALTH_BANDS.beta.red)} yüksek`,
    },
  ];

  const maxSec = Math.max(...r.sectors.map((s) => s.share), 0.0001);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-baseline gap-3">
          <h1 className="text-lg font-bold">Risk</h1>
          <Link href="/kurallar" className="rounded border border-border px-2 py-0.5 text-xs text-muted hover:text-foreground">
            Kurallarım
          </Link>
          <Link href="/simulator" className="rounded border border-border px-2 py-0.5 text-xs text-seafoam hover:border-seafoam">
            Simülatör
          </Link>
          <Link href="/porttech" className="rounded border border-border px-2 py-0.5 text-xs text-muted hover:text-foreground">
            Teknik durum
          </Link>
        </div>
        <span className="text-xs text-muted">
          {r.asOf ? `${trDate(r.asOf)} kapanışına kadarki fiyatlarla` : "Fiyat geçmişi yok"} · hisse tarafı {m(r.equityUsd)}
        </span>
      </div>

      <RuleAlerts violations={violations} />
      {!Object.keys(ruleSet).length && (
        <p className="text-xs text-muted">
          Kendi sınırlarını koymak için <Link href="/kurallar" className="text-seafoam hover:underline">Kurallarım</Link>.
        </p>
      )}

      {/* Sağlık skoru */}
      <section className="grid overflow-hidden rounded-xl border border-border bg-surface lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
        <div className="space-y-2 p-5">
          <div className="text-xs font-bold uppercase tracking-wide text-muted">Sağlık skoru</div>
          <div className={`num text-5xl font-bold leading-none ${scoreCls}`}>
            {score ?? "—"}
            <span className="text-lg text-muted"> / 100</span>
          </div>
          <p className="text-xs text-muted">100&apos;den başlar; her bant sarıda 10, kırmızıda 20 puan düşürür. Yalnız bilgi amaçlıdır, al-sat önerisi değildir.</p>
        </div>
        <div className="grid gap-px border-t border-border bg-border sm:grid-cols-3 lg:border-l lg:border-t-0">
          {bands.map((b) => (
            <div key={b.title} className="space-y-1 bg-surface p-4">
              <div className="flex items-center gap-2 text-[11px] uppercase tracking-wide text-muted">
                <span className={`h-2 w-2 rounded-full ${b.level ? LEVEL[b.level].dot : "bg-[var(--muted)]"}`} />
                {b.title}
              </div>
              <div className={`num text-lg font-bold ${b.level ? LEVEL[b.level].cls : "text-muted"}`}>{b.value}</div>
              <div className="text-xs text-muted">
                {b.level ? LEVEL[b.level].label : "Hesaplanamadı"}
                {b.penalty ? ` · −${b.penalty} puan` : ""}
              </div>
              <div className="text-[11px] text-muted">{b.rule}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Ölçüler */}
      <section className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-4">
        <Stat label="Etkin hisse sayısı" value={num(r.effN, 1)} sub={`${r.count} pozisyon ama fiilen ${num(r.effN, 1)} hisse gibi`} />
        <Stat label="İlk 3 pozisyon" value={pct(r.top3, 1)} sub={`Nakit payı ${pct(r.cashShare, 1)}`} />
        <Stat label="Oynaklık (yıllık)" value={r.vol == null ? "—" : pct(r.vol, 1)} sub={`Son ${VOL_DAYS} işlem günü`} />
        <Stat label="Beta (NDX)" value={r.beta ? num(r.beta.value) : "—"} sub={r.beta ? `Uyum %${num(r.beta.r2 * 100, 0)} · ${r.beta.days} gün` : `Son ${BETA_DAYS} işlem günü gerekir`} />
        <Stat
          label="Tipik gün"
          value={r.typicalDay == null ? "—" : `±${m(r.typicalDay)}`}
          sub={r.vix ? `VIX ${num(r.vix.value, 1)} (${trDate(r.vix.date, true)}) ve betaya göre` : "VIX verisi yok (fiyat eşitlemesi gerek)"}
        />
        <Stat label="Sert gün" value={r.hardDay == null ? "—" : m(-r.hardDay)} sub="Piyasa (NDX) −%2 düşerse tahmini" cls="text-down" />
        <Stat label="Hisse / nakit" value={m(r.equityUsd)} sub={`Toplam ${m(r.totalUsd)}`} />
        <Stat label="Pozisyon" value={String(r.count)} sub={`En büyük: ${r.maxPosition?.ticker ?? "—"}`} />
      </section>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        {/* Sektörler */}
        <section className="space-y-3 rounded-xl border border-border bg-surface p-4">
          <h2 className="text-xs font-bold uppercase tracking-wide text-muted">Sektör dağılımı</h2>
          <ul className="space-y-2.5 text-sm">
            {r.sectors.map((s) => (
              <li key={s.sector}>
                <div className="flex justify-between gap-2">
                  <span>{sectorTr(s.sector)}</span>
                  <span className="num text-muted">
                    {m(s.value)} · <span className="text-foreground">{pct(s.share, 1)}</span>
                  </span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-surface-2">
                  <div
                    className={`h-1.5 rounded-full ${s.share > HEALTH_BANDS.sector.red && s.sector !== "ETF" ? "bg-[var(--down)]" : s.share > HEALTH_BANDS.sector.green && s.sector !== "ETF" ? "bg-[var(--amber)]" : "bg-accent"}`}
                    style={{ width: `${(s.share / maxSec) * 100}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted">Sektörler fiyat eşitlemesinde otomatik doldurulur. ETF&apos;ler tek sektör sayılmaz ve sektör bandına girmez.</p>
        </section>

        {/* Pozisyon riskleri */}
        <section className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-surface-2 text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-3 py-2 text-left font-normal">Hisse</th>
                  <th className="px-3 py-2 text-right font-normal">Pay</th>
                  <th className="px-3 py-2 text-right font-normal" title={`Son ${BETA_DAYS} işlem günü, NDX'e göre`}>
                    Beta
                  </th>
                  <th className="px-3 py-2 text-right font-normal" title={`Son ${VOL_DAYS} işlem günü, yıllık`}>
                    Oynaklık
                  </th>
                  <th className="px-3 py-2 text-right font-normal" title="52 haftalık en yükseğe göre">
                    Zirveden
                  </th>
                  <th className="px-3 py-2 text-right font-normal" title="Zirveye dönmek için gereken yükseliş">
                    Dönüş için
                  </th>
                </tr>
              </thead>
              <tbody>
                {r.positions.map((x) => (
                  <tr key={x.ticker} className="border-t border-border">
                    <td className="px-3 py-2">
                      <Link href={`/islemler?sembol=${x.ticker}`} className="font-bold hover:text-seafoam">
                        {x.ticker}
                      </Link>
                      <span className="ml-2 text-xs text-muted">{sectorTr(x.sector)}</span>
                    </td>
                    <td className={`num px-3 py-2 text-right ${x.weight > HEALTH_BANDS.position.red ? "text-down" : x.weight > HEALTH_BANDS.position.green ? "text-amber" : ""}`}>{pct(x.weight, 1)}</td>
                    <td className="num px-3 py-2 text-right">{x.beta == null ? "—" : num(x.beta)}</td>
                    <td className="num px-3 py-2 text-right">{x.vol == null ? "—" : pct(x.vol, 0)}</td>
                    <td className={`num px-3 py-2 text-right ${x.fromHigh != null && x.fromHigh < -0.0005 ? "text-down" : "text-up"}`}>
                      {x.fromHigh == null ? "—" : x.fromHigh > -0.0005 ? "Zirvede" : pct(x.fromHigh, 1)}
                    </td>
                    <td className="num px-3 py-2 text-right text-muted">{x.recover == null || x.recover < 0.0005 ? "—" : pct(x.recover, 1, true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <p className="text-xs text-muted">
        Beta: hisse portföyünün bugünkü ağırlıklarla geriye doğru kurulan günlük getirisinin NDX&apos;e göre eğimi. Tipik gün = hisse değeri × VIX/√252 × beta. Bu sayfa
        geçmiş fiyatlardan hesaplanan ölçüleri gösterir, yatırım tavsiyesi değildir.
      </p>
    </div>
  );
}

function Stat({ label, value, sub, cls = "" }: { label: string; value: string; sub?: string; cls?: string }) {
  return (
    <div className="bg-surface px-4 py-3">
      <div className="text-[11px] uppercase tracking-wide text-muted">{label}</div>
      <div className={`num text-lg font-bold ${cls}`}>{value}</div>
      {sub && <div className="text-xs text-muted">{sub}</div>}
    </div>
  );
}
