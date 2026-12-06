import Link from "next/link";
import { saveLimitsAction } from "@/app/ai-actions";
import { AskBox, RunAnalysisButton } from "@/components/AiForms";
import { Md } from "@/components/Md";
import { MODEL, aiConfigured, limitFor, monthSpend, usedToday } from "@/lib/ai/client";
import { SECTION_TITLES, getAnalysis, listAnalyses, type Narrative, type Payload } from "@/lib/analysis";
import { getDb } from "@/lib/db/client";
import { STAGE_LABEL } from "@/lib/engine";
import { getPrefs } from "@/lib/prefs";

export const metadata = { title: "Kişisel analiz" };

export const dynamic = "force-dynamic";

const nf = (d = 2) => new Intl.NumberFormat("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d });
const pc = (v: number | null | undefined, d = 1, signed = false) => (v == null ? "—" : `${v < 0 ? "−" : signed && v > 0 ? "+" : ""}%${nf(d).format(Math.abs(v) * 100)}`);
const usd = (v: number | null | undefined, signed = false) => (v == null ? "—" : `${v < 0 ? "−" : signed && v > 0 ? "+" : ""}${nf(2).format(Math.abs(v))} $`);
const when = (iso: string) => new Date(iso.replace(" ", "T") + (iso.endsWith("Z") ? "" : "Z")).toLocaleString("tr-TR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });
const tone = (v: number | null | undefined) => (v == null ? "" : v < 0 ? "text-down" : v > 0 ? "text-up" : "");

const DOT: Record<Narrative["sections"][number]["verdict"], string> = { green: "🟢", yellow: "🟡", red: "🔴" };
const FEATURE_TR: Record<string, string> = { analysis: "Analiz", ask: "Soru", vision: "Görüntü okuma", news: "Haber", porttech: "Porttech", rapor: "Aylık rapor" };

/** Kişisel analiz (§9.5) + Portföyüne sor. Sayılar payload'dan, anlatı Claude'dan. */
export default async function AnalysisPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  const { scope } = await getPrefs();
  const db = getDb();
  const configured = aiConfigured();
  const a = getAnalysis(db, scope, id ? Number(id) : undefined);
  const history = listAnalyses(db, scope);
  const lim = { analysis: limitFor(db, "analysis"), ask: limitFor(db, "ask"), vision: limitFor(db, "vision") };
  const rest = (l: number | null, used: number) => (l == null ? null : Math.max(0, l - used));
  const left = { analysis: rest(lim.analysis, usedToday(db, "analysis")), ask: rest(lim.ask, usedToday(db, "ask")) };
  const spend = monthSpend(db);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-lg font-semibold">Kişisel analiz</h1>
        <span className="text-xs text-muted">
          Bu ay Claude harcaması: {nf(2).format(spend.total)} $
        </span>
      </header>

      {!configured && (
        <div className="rounded-xl border border-amber/40 bg-amber/10 p-4 text-sm [&_code]:break-all">
          Claude bağlantısı yok. Mac&apos;te Terminal&apos;de <code>ant auth login</code> ile oturum aç (anahtar gerekmez), sonra <code>pnpm dev</code>&apos;i yeniden başlat. İstersen <code>.env.local</code> dosyasına <code>ANTHROPIC_API_KEY=…</code> da ekleyebilirsin.
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-4">
        <RunAnalysisButton disabled={!configured || left.analysis === 0} left={left.analysis} />
        {history.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer text-muted">Geçmiş analizler ({history.length})</summary>
            <ul className="mt-2 space-y-1">
              {history.map((h) => (
                <li key={h.id}>
                  <Link href={`/analiz?id=${h.id}`} className={`hover:text-foreground ${a?.id === h.id ? "text-accent" : "text-muted"}`}>
                    {when(h.createdAt)} · skor {h.healthScore ?? "—"}
                  </Link>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>

      {a?.narrative ? <Report payload={a.payload} n={a.narrative} createdAt={a.createdAt} /> : <p className="text-sm text-muted">Bu kapsam için henüz analiz yok. İlk analizi çalıştırınca burada görünür.</p>}

      <AskBox left={left.ask} enabled={configured} />

      <details className="rounded-xl border border-border bg-surface p-4 text-sm">
        <summary className="cursor-pointer">Harcama ve isteğe bağlı günlük sınır</summary>
        <form action={saveLimitsAction} className="mt-3 grid grid-cols-3 gap-3">
          {(["analysis", "ask", "vision"] as const).map((f) => (
            <label key={f} className="space-y-1">
              <span className="text-xs text-muted">{FEATURE_TR[f]} / gün</span>
              <input name={f} type="number" min={0} max={500} defaultValue={lim[f] ?? ""} placeholder="sınırsız" className="w-full rounded-md border border-border bg-background px-2 py-1.5 num" />
            </label>
          ))}
          <p className="col-span-3 text-xs text-muted">Boş bırakılan özellikte sınır yok.</p>
          <button className="col-span-3 justify-self-start rounded-md border border-border px-3 py-1.5 hover:border-accent">Kaydet</button>
        </form>
        <ul className="mt-3 space-y-0.5 text-xs text-muted">
          {[...spend.byFeature].map(([k, v]) => (
            <li key={k}>
              {FEATURE_TR[k] ?? k}: bu ay {v.count} kez · {nf(2).format(v.cost)} $
            </li>
          ))}
          <li>Model: {MODEL}. Tutarlar token sayısından tahmindir; kesin fatura console.anthropic.com&apos;da.</li>
        </ul>
      </details>

      <p className="text-xs text-muted">Bu analiz kişisel kayıt ve eğitim amaçlıdır; yatırım danışmanlığı değildir. Metni Claude yazar, sayıları uygulama hesaplar.</p>
    </div>
  );
}

function Report({ payload: p, n, createdAt }: { payload: Payload; n: Narrative & { unverified: string[]; attempts: number }; createdAt: string }) {
  const sec = new Map(n.sections.map((s) => [s.key, s]));
  const health = p.health?.score ?? null;
  const ring = health == null ? "border-border" : health >= 80 ? "border-[var(--up)]" : health >= 60 ? "border-[var(--amber)]" : "border-[var(--down)]";
  const block = (key: keyof typeof SECTION_TITLES, children?: React.ReactNode) => {
    const s = sec.get(key);
    if (!s && !children) return null;
    return (
      <section key={key} className="space-y-3 rounded-xl border border-border bg-surface p-5">
        <h2 className="font-medium">
          {s ? DOT[s.verdict] : "⚪"} {SECTION_TITLES[key]}
        </h2>
        {s && <Md text={s.body} className="text-sm leading-relaxed" />}
        {children}
      </section>
    );
  };
  const stat = (l: string, v: string, cls = "") => (
    <div className="rounded-lg bg-surface-2 px-3 py-2">
      <p className="text-[11px] uppercase tracking-wide text-muted">{l}</p>
      <p className={`num text-sm font-medium sm:text-base ${cls}`}>{v}</p>
    </div>
  );

  return (
    <div className="space-y-4">
      <section className="flex items-center gap-4 rounded-xl border border-border bg-surface p-5">
        <div className={`grid size-16 shrink-0 place-items-center rounded-full border-4 ${ring} num text-xl font-semibold`}>{health ?? "—"}</div>
        <div className="min-w-0 space-y-1">
          <p className="text-xs text-muted">
            {p.scope} · {when(createdAt)} · {p.portfolio.count} pozisyon
          </p>
          <p className="font-medium leading-snug">{n.headline}</p>
          {p.previous && (
            <p className="text-xs text-muted">
              Geçen analize göre ({p.previous.date}): skor {p.previous.healthScore ?? "—"} → {health ?? "—"}
              {p.previous.beta != null && p.market.beta && ` · beta ${nf(2).format(p.previous.beta)} → ${nf(2).format(p.market.beta.value ?? 0)}`}
            </p>
          )}
        </div>
      </section>

      {block("degisim")}
      {block(
        "cebinden",
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {stat("Toplam", usd(p.portfolio.totalUsd))}
          {stat(`Bugün ${pc(p.portfolio.todayPct, 2, true)}`, usd(p.portfolio.todayUsd, true), tone(p.portfolio.todayUsd))}
          {stat("Tipik gün ±", usd(p.market.typicalDayUsd))}
          {stat("Piyasa −%2 olursa", p.market.hardDayUsd == null ? "—" : `−${nf(2).format(p.market.hardDayUsd)} $`, "text-down")}
          {stat("Nakit", pc(p.portfolio.cashShare))}
        </div>,
      )}
      {block(
        "skor",
        p.health && (
          <ul className="grid gap-1 text-sm sm:grid-cols-3">
            <li>En büyük pozisyon {p.concentration.maxPosition ? `${p.concentration.maxPosition.ticker} ${pc(p.concentration.maxPosition.share)}` : "—"} · −{p.health.deductions.position}</li>
            <li>En büyük sektör {p.concentration.maxSector ? `${p.concentration.maxSector.sector} ${pc(p.concentration.maxSector.share)}` : "—"} · −{p.health.deductions.sector}</li>
            <li>Beta {p.market.beta ? nf(2).format(p.market.beta.value ?? 0) : "—"} · −{p.health.deductions.beta}</li>
          </ul>
        ),
      )}
      {block(
        "pozisyonlar",
        <div className="-mx-5 overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-left text-[11px] uppercase tracking-wide text-muted">
              <tr>
                {["Hisse", "Ağırlık", "Bugün", "K/Z", "Trend", "Evre", "Zirveden", "Çıkış"].map((h, i) => (
                  <th key={h} className={`px-3 py-1.5 font-normal ${i === 0 ? "pl-5" : "text-right"} ${i === 4 || i === 5 ? "!text-left" : ""}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {p.positions.map((x) => (
                <tr key={x.ticker} className="border-t border-border">
                  <td className="px-3 py-1.5 pl-5 font-medium">{x.ticker}</td>
                  <td className="num px-3 text-right">{pc(x.weight)}</td>
                  <td className={`num px-3 text-right ${tone(x.todayPct)}`}>{pc(x.todayPct, 2, true)}</td>
                  <td className={`num px-3 text-right ${tone(x.pnlPct)}`}>{pc(x.pnlPct, 1, true)}</td>
                  <td className="whitespace-nowrap px-3">{x.trend ? `${x.trend.score} · ${x.trend.label}` : "—"}</td>
                  <td className="whitespace-nowrap px-3 text-muted">{x.stage ? STAGE_LABEL[x.stage as keyof typeof STAGE_LABEL] : "—"}</td>
                  <td className="num px-3 text-right">{pc(x.fromHigh52, 1, true)}</td>
                  <td className="num px-3 text-right">{x.exitPrice == null ? "—" : `${nf(2).format(x.exitPrice)} $`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      )}
      {block(
        "riskler",
        p.rules.length > 0 && (
          <ul className="list-inside list-disc text-sm text-amber">
            {p.rules.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        ),
      )}
      {n.followUps.length > 0 && (
        <section className="space-y-2 rounded-xl border border-border bg-surface p-5">
          <h2 className="font-medium">🧭 Takip planı</h2>
          <ul className="space-y-2 text-sm">
            {n.followUps.map((f, i) => (
              <li key={i}>
                <span className="font-medium">{f.q}</span> <span className="text-muted">→ {f.then}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="space-y-1 rounded-xl border border-border bg-surface p-5 text-xs text-muted">
        <h2 className="text-sm font-medium text-foreground">Şeffaflık</h2>
        <p>Veri günü {p.date ?? "—"}. Sayılar defterden ve kapanış fiyatlarından hesaplandı; Claude yalnız metni yazdı. {n.attempts > 1 ? "İlk metinde veride olmayan sayı vardı; bir kez yeniden yazdırıldı." : "Metindeki sayılar veriyle eşleşti."}</p>
        {n.unverified.length > 0 && <p className="text-amber">Doğrulanamayan sayılar: {n.unverified.join(", ")}. Bunlara temkinli bak.</p>}
        <details>
          <summary className="cursor-pointer">Perde arkası: Claude&apos;a giden veri</summary>
          <pre className="mt-2 max-h-80 overflow-auto rounded bg-background p-2 text-[11px]">{JSON.stringify(p, null, 2)}</pre>
        </details>
      </section>
    </div>
  );
}
