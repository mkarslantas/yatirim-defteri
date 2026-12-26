import Link from "next/link";
import { Hikaye, type Sayfa } from "@/components/Hikaye";
import { getDb } from "@/lib/db/client";
import type { Decimal } from "@/lib/engine";
import { LINES } from "@/lib/analytics-lines";
import { moneyShort, pct, tone, trDate, trDay } from "@/lib/format";
import { listOwners } from "@/lib/portfolio";
import { getPrefs } from "@/lib/prefs";
import { monthLabel } from "@/lib/report";
import { ALTS } from "@/lib/whatif";
import { defaultYear, reviewYears, yearReview, type YearReview } from "@/lib/year";

export const metadata = { title: "Yıl özeti" };

export const dynamic = "force-dynamic";

/** Yıl özeti: yılın yatırım hikâyesi, sayfa sayfa. */
export default async function YearPage({ searchParams }: { searchParams: Promise<{ y?: string }> }) {
  const { y } = await searchParams;
  const { scope, currency } = await getPrefs();
  const db = getDb();
  const years = reviewYears(db, scope);
  const year = y && years.includes(y) ? y : defaultYear(years);
  const r = year ? yearReview(db, scope, currency, year) : null;
  if (!r)
    return (
      <div className="space-y-2 rounded-lg border border-border bg-surface p-6 text-sm">
        <h1>Yıl özeti</h1>
        <p className="text-muted">Özet için en az iki günlük değer kaydı gerekiyor. Fiyatlar her akşam eşitlenince oluşur.</p>
      </div>
    );
  const kim = scope.kind === "family" ? "Ailemizin" : `${listOwners(db).find((o) => o.id === scope.ownerId)?.short ?? ""} için`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1>{r.year} özeti</h1>
          <p className="text-xs text-muted">
            {trDate(r.startDate)} – {trDate(r.endDate)}
            {r.complete ? "" : " · yıl sürüyor, şu ana kadar"}
          </p>
        </div>
        {years.length > 1 && (
          <nav aria-label="Yıllar" className="flex flex-wrap rounded-md border border-border text-sm">
            {years.slice(0, 6).map((x) => (
              <Link key={x} href={`/yil?y=${x}`} aria-current={x === r.year ? "page" : undefined} className={`px-3 py-1 ${x === r.year ? "rounded bg-accent font-semibold text-accent-fg" : "text-muted hover:text-foreground"}`}>
                {x}
              </Link>
            ))}
          </nav>
        )}
      </div>
      <Hikaye key={`${r.year}-${r.currency}-${kim}`} sayfalar={pages(r, kim)} />
    </div>
  );
}

const Buyuk = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => <p className={`text-4xl font-extrabold leading-tight tracking-tight ${className}`}>{children}</p>;
const Not = ({ children }: { children: React.ReactNode }) => <p className="text-base text-muted">{children}</p>;

function Satir({ ad, deger, renk, cls = "" }: { ad: string; deger: string; renk?: string; cls?: string }) {
  return (
    <li className="flex items-center justify-between gap-3 py-2.5">
      <span className="flex min-w-0 items-center gap-2">
        {renk && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: renk }} />}
        <span className="truncate">{ad}</span>
      </span>
      <span className={`num shrink-0 font-semibold ${cls}`}>{deger}</span>
    </li>
  );
}

function pages(r: YearReview, kim: string): Sayfa[] {
  const c = r.currency;
  const kisa = (v: Decimal, isaret = false) => `${isaret && v.gt(0) ? "+" : ""}${moneyShort(v, c)}`;
  const giren = r.result.netFlow.plus(r.result.openingAdded);
  const own = c === "USD" ? "pUSD" : "pTRY";
  const out: Sayfa[] = [];

  out.push({
    key: "toplam",
    baslik: `${kim} ${r.year} yılı`,
    color: "var(--accent)",
    icerik: (
      <>
        <Not>Yıla {kisa(r.result.vStart)} ile başladık.</Not>
        <Buyuk>
          Şimdi <span className="num">{kisa(r.result.vEnd)}</span>
        </Buyuk>
        <ul className="divide-y divide-border">
          <Satir ad="Yatırımların kazandırdığı" deger={kisa(r.result.profit, true)} cls={tone(r.result.profit)} />
          <Satir ad={giren.lt(0) ? "Çekilen para" : "Dışarıdan eklenen"} deger={kisa(giren, true)} />
        </ul>
      </>
    ),
  });

  if (r.months.length > 1) {
    const enIyi = r.months.reduce((a, b) => (b.pct > a.pct ? b : a));
    const enKotu = r.months.reduce((a, b) => (b.pct < a.pct ? b : a));
    const max = Math.max(...r.months.map((m) => Math.abs(m.pct)), 0.001);
    out.push({
      key: "aylar",
      baslik: "Ay ay",
      color: "var(--seafoam)",
      icerik: (
        <>
          <Buyuk>
            En güzel ay <span className="text-up">{monthLabel(enIyi.month).split(" ")[0]}</span>
          </Buyuk>
          <div className="flex h-36 items-stretch gap-1.5" aria-hidden>
            {r.months.map((m) => (
              <div key={m.month} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                <div className="flex w-full flex-1 items-end">{m.pct > 0 && <div className="w-full rounded-t bg-up" style={{ height: `${(m.pct / max) * 100}%` }} />}</div>
                <div className="h-px w-full bg-border" />
                <div className="flex w-full flex-1 items-start">{m.pct < 0 && <div className="w-full rounded-b bg-down" style={{ height: `${(-m.pct / max) * 100}%` }} />}</div>
                <span className="text-[10px] text-muted">{monthLabel(m.month).slice(0, 3)}</span>
              </div>
            ))}
          </div>
          <ul className="divide-y divide-border">
            <Satir ad={monthLabel(enIyi.month)} deger={pct(enIyi.pct, 1, true)} cls={tone(enIyi.pct)} />
            <Satir ad={monthLabel(enKotu.month)} deger={pct(enKotu.pct, 1, true)} cls={tone(enKotu.pct)} />
          </ul>
        </>
      ),
    });
  }

  if (r.bestDay)
    out.push({
      key: "gunler",
      baslik: "Unutulmaz günler",
      color: "var(--up)",
      icerik: (
        <>
          <Not>{trDay(r.bestDay.date)} yılın en iyi günüydü.</Not>
          <Buyuk className="text-up">
            <span className="num">{kisa(r.bestDay.change, true)}</span>
          </Buyuk>
          <ul className="divide-y divide-border">
            {r.worstDay && <Satir ad={`En zor gün, ${trDay(r.worstDay.date)}`} deger={kisa(r.worstDay.change)} cls="text-down" />}
            <Satir ad="Artıda biten işlem günü" deger={`${r.upDays} / ${r.days}`} />
            <Satir ad="Getirinin yeni zirve yaptığı gün" deger={String(r.peaks)} />
          </ul>
        </>
      ),
    });

  if (r.stars.length)
    out.push({
      key: "yildiz",
      baslik: "Yılın yıldızı",
      color: "var(--amber)",
      icerik: (
        <>
          <Buyuk>{r.stars[0].label}</Buyuk>
          <Not>
            Tek başına <span className="num font-semibold text-up">{kisa(r.stars[0].profit, true)}</span> kazandırdı.
          </Not>
          <ul className="divide-y divide-border">
            {r.stars.slice(1).map((s) => (
              <Satir key={s.ticker} ad={s.label} deger={kisa(s.profit, true)} cls="text-up" />
            ))}
            {r.drags.map((s) => (
              <Satir key={s.ticker} ad={`En çok üzen: ${s.label}`} deger={kisa(s.profit)} cls="text-down" />
            ))}
          </ul>
        </>
      ),
    });

  if (r.whatIf) {
    const alts = r.whatIf.alts.filter((a) => a.key !== "tl").sort((a, b) => b.value.comparedTo(a.value));
    const gecilen = alts.filter((a) => a.diff.gt(0));
    out.push({
      key: "yaoyle",
      baslik: "Ya öyle olsaydı?",
      color: "#4cd3e0",
      icerik: (
        <>
          <Buyuk>{gecilen.length === alts.length ? "Hepsini geçtik" : gecilen.length ? `${alts.length} rakipten ${gecilen.length} tanesini geçtik` : "Bu yıl rakipler öndeydi"}</Buyuk>
          <Not>Aynı para, aynı günlerde tek bir yere konsaydı bugün:</Not>
          <ul className="divide-y divide-border">
            <Satir ad="Bizim birikim" deger={kisa(r.whatIf.actual)} renk="var(--accent)" />
            {alts.map((a) => {
              const m = ALTS.find((x) => x.key === a.key)!;
              return <Satir key={a.key} ad={m.label} deger={kisa(a.value)} renk={m.color} />;
            })}
          </ul>
          <Link href="/ya-oyle" className="text-sm text-seafoam">
            Tüm geçmişle karşılaştır
          </Link>
        </>
      ),
    });
  }

  if (r.people.length > 1)
    out.push({
      key: "kisiler",
      baslik: "Hepimiz",
      color: "#e46fd8",
      icerik: (
        <>
          <Buyuk>{r.people.length} kişi, tek defter</Buyuk>
          <ul className="divide-y divide-border">
            {r.people.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 py-2.5">
                <span className="truncate font-medium" style={{ color: p.color }}>
                  {p.short}
                </span>
                <span className="num shrink-0 text-right">
                  <span className="block font-semibold">{kisa(p.result.vEnd)}</span>
                  <span className={`block text-xs ${tone(p.result.profit)}`}>
                    {kisa(p.result.profit, true)} · {pct(p.result.pct, 1, true)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </>
      ),
    });

  out.push({
    key: "karakter",
    baslik: "Yatırımcı karakterimiz",
    color: "var(--accent)",
    icerik: (
      <>
        <Buyuk>{r.persona.title}</Buyuk>
        <Not>{r.persona.text}</Not>
        <ul className="divide-y divide-border">
          <Satir ad="Alım" deger={`${r.activity.buys.n} işlem`} />
          <Satir ad="Satış" deger={`${r.activity.sells.n} işlem`} />
          <Satir ad="Para eklenen ay" deger={String(r.savingMonths)} />
          {!r.activity.income.isZero() && <Satir ad="Temettü ve faiz (net)" deger={kisa(r.activity.income)} />}
        </ul>
      </>
    ),
  });

  out.push({
    key: "son",
    baslik: `${r.year} tek bakışta`,
    color: "var(--up)",
    icerik: (
      <>
        <Buyuk className={tone(r.lines[own])}>{r.lines[own] == null ? "—" : pct(r.lines[own]!, 1, true)}</Buyuk>
        <Not>Eklenen paradan arındırılmış getirimiz ({c === "USD" ? "$" : "₺"}). Aynı sürede:</Not>
        <ul className="divide-y divide-border">
          {LINES.filter((l) => l.key !== own && l.key !== "pTRY" && l.key !== "pUSD").map((l) => (
            <Satir key={l.key} ad={`${l.label} (${l.unit})`} deger={r.lines[l.key] == null ? "—" : pct(r.lines[l.key]!, 1, true)} renk={l.color} cls={tone(r.lines[l.key])} />
          ))}
        </ul>
        <Link href="/hedefler" className="inline-block self-start rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-fg">
          {Number(r.year) + 1} için hedef koy
        </Link>
      </>
    ),
  });
  return out;
}
