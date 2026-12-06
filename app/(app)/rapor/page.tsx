import Link from "next/link";
import { Flip } from "@/components/Flip";
import { OwnerChips } from "@/components/FamilyForms";
import { Md } from "@/components/Md";
import { CommentButton, MonthPicker } from "@/components/ReportForms";
import { aiConfigured } from "@/lib/ai/client";
import { getDb } from "@/lib/db/client";
import type { Decimal } from "@/lib/engine";
import { money, pct, tone, trDate } from "@/lib/format";
import { getPrefs } from "@/lib/prefs";
import { defaultMonth, getComment, isMonth, monthLabel, monthlyReport, reportMonths, type MonthResult } from "@/lib/report";

export const metadata = { title: "Aylık rapor" };

export const dynamic = "force-dynamic";

const SYM = { TRY: "₺", USD: "$" } as const;
const f1 = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1, minimumFractionDigits: 1 });

/** Aylık rapor: ayın sonunda aile toplamı, getiri, dağılım değişimi, kişiler ve hareketler. */
export default async function ReportPage({ searchParams }: { searchParams: Promise<{ ay?: string }> }) {
  const { ay } = await searchParams;
  const { scope, currency } = await getPrefs();
  const db = getDb();
  const months = reportMonths(db, scope);
  const month = isMonth(ay) && months.includes(ay) ? ay : defaultMonth(months);

  if (!month)
    return (
      <div className="space-y-2 rounded-lg border border-border bg-surface p-6 text-sm">
        <h1 className="text-lg font-semibold">Aylık rapor</h1>
        <p className="text-muted">Rapor için en az iki günlük değer kaydı gerekiyor. Fiyatlar her akşam eşitlenince ilk rapor oluşur.</p>
      </div>
    );

  const r = monthlyReport(db, scope, currency, month)!;
  const main = r.currency;
  const other = main === "TRY" ? "USD" : "TRY";
  const comment = getComment(db, scope, month);
  const idx = months.indexOf(month);
  const newer = idx > 0 ? months[idx - 1] : null;
  const older = idx < months.length - 1 ? months[idx + 1] : null;
  const flow = (x: MonthResult) => x.netFlow.plus(x.openingAdded);
  const m = (v: Decimal, c: "TRY" | "USD" = main, signed = false) => money(v, c, 0, signed);

  const gainers = r.assets.filter((a) => a.pct.gt(0)).slice(0, 5);
  const losers = r.assets.filter((a) => a.pct.lt(0)).reverse().slice(0, 5);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Aylık rapor · {r.label}</h1>
          <p className="text-xs text-muted">
            {trDate(r.startDate)} kapanışından {trDate(r.endDate)} kapanışına{r.complete ? "" : " · ay sürüyor, şu ana kadar"}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {older && (
            <Link href={`/rapor?ay=${older}`} aria-label={`Önceki ay: ${monthLabel(older)}`} className="rounded-md border border-border px-2.5 py-1.5 text-sm text-muted hover:text-foreground">
              ‹
            </Link>
          )}
          <MonthPicker value={month} months={months.map((x) => ({ value: x, label: monthLabel(x) }))} />
          {newer && (
            <Link href={`/rapor?ay=${newer}`} aria-label={`Sonraki ay: ${monthLabel(newer)}`} className="rounded-md border border-border px-2.5 py-1.5 text-sm text-muted hover:text-foreground">
              ›
            </Link>
          )}
        </div>
      </div>

      <section className="rounded-xl border border-border bg-surface">
        <div className="grid gap-5 p-5 sm:grid-cols-2">
          <div className="min-w-0">
            <div className="text-xs uppercase tracking-wide text-muted">{r.complete ? "Ay sonu toplam" : "Son kayıttaki toplam"}</div>
            <Flip
              className="num text-2xl font-semibold sm:text-3xl"
              primary={m(r.main.vEnd)}
              secondary={r.other ? m(r.other.vEnd, other) : "kur yok"}
              primaryLabel={SYM[main]}
              secondaryLabel={SYM[other]}
            />
            <div className="num mt-2 text-sm text-muted">Ay başı {m(r.main.vStart)}</div>
          </div>
          <div className="min-w-0">
            <div className="text-xs uppercase tracking-wide text-muted">Ayın getirisi</div>
            <Flip
              className={`num text-2xl font-semibold sm:text-3xl ${tone(r.main.profit)}`}
              primary={`${m(r.main.profit, main, true)} · ${pct(r.main.pct, 2, true)}`}
              secondary={r.other ? `${m(r.other.profit, other, true)} · ${pct(r.other.pct, 2, true)}` : "kur yok"}
              primaryLabel={SYM[main]}
              secondaryLabel={SYM[other]}
              hint={false}
            />
            <div className="num mt-2 text-sm text-muted">
              {flow(r.main).isZero() ? "Bu ay eklenen ya da çekilen para yok" : `${flow(r.main).gt(0) ? "Dışarıdan eklenen" : "Çekilen"} ${m(flow(r.main).abs())} (getiriye sayılmadı)`}
            </div>
          </div>
        </div>
        <div className="num grid divide-y divide-border border-t border-border text-sm sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="px-5 py-3">
            <div className="text-xs text-muted">Aynı ayda</div>
            <div className="flex flex-wrap gap-x-3">
              <span>Dolar <span className={tone(r.bench.usdtry)}>{r.bench.usdtry ? pct(r.bench.usdtry, 1, true) : "—"}</span></span>
              <span>Gram altın <span className={tone(r.bench.gold)}>{r.bench.gold ? pct(r.bench.gold, 1, true) : "—"}</span></span>
              <span>NDX <span className={tone(r.bench.ndx)}>{r.bench.ndx ? pct(r.bench.ndx, 1, true) : "—"}</span></span>
            </div>
          </div>
          <div className="px-5 py-3">
            <div className="text-xs text-muted">Önceki ay{r.prev ? ` · ${monthLabel(r.prev.month)}` : ""}</div>
            {r.prev ? (
              <span className={tone(r.prev.pct)}>
                {pct(r.prev.pct, 2, true)} · {m(r.prev.profit, main, true)}
              </span>
            ) : (
              <span className="text-muted">Kayıt yok</span>
            )}
          </div>
          <div className="px-5 py-3">
            <div className="text-xs text-muted">Yıl başından bu ayın sonuna</div>
            {r.ytd ? (
              <span className={tone(r.ytd.pct)}>
                {pct(r.ytd.pct, 2, true)} · {m(r.ytd.profit, main, true)}
              </span>
            ) : (
              <span className="text-muted">—</span>
            )}
          </div>
        </div>
      </section>

      <section className="space-y-3 rounded-xl border border-border bg-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-medium">Claude&apos;un yorumu</h2>
          {comment && <CommentButton month={month} again enabled={aiConfigured()} />}
        </div>
        {comment ? (
          <>
            <div className="text-sm leading-relaxed">
              <Md text={comment.text} />
            </div>
            {comment.unverified.length > 0 && <p className="text-xs text-amber-300">Raporda olmayan sayılar: {comment.unverified.join(", ")}. Bunları kontrol et.</p>}
            <p className="text-xs text-muted">Yatırım tavsiyesi değildir · {new Date(comment.at).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "short", timeStyle: "short" })}</p>
          </>
        ) : aiConfigured() ? (
          <div className="space-y-2">
            <p className="text-sm text-muted">Ayın özetini birkaç cümleyle yazdır: getiriyi ne sürükledi, kıyaslarla nasıl, yeni para ne kadar.</p>
            <CommentButton month={month} again={false} enabled />
          </div>
        ) : (
          <p className="text-sm text-muted">Claude bağlantısı yok. Mac&apos;te Terminal&apos;de `ant auth login` çalıştırınca yorum yazdırabilirsin.</p>
        )}
      </section>

      <section className="space-y-3 rounded-xl border border-border bg-surface p-5">
        <h2 className="font-medium">Dağılım değişimi</h2>
        <div className="space-y-2">
          <StackBar label="Ay başı" items={r.classes.map((c) => ({ key: c.key, label: c.label, color: c.color, share: c.shareStart }))} />
          <StackBar label="Ay sonu" items={r.classes.map((c) => ({ key: c.key, label: c.label, color: c.color, share: c.shareEnd }))} />
        </div>
        <table className="num w-full text-sm">
          <thead className="text-xs text-muted">
            <tr className="text-left">
              <th className="py-1.5 font-normal">Sınıf</th>
              <th className="py-1.5 text-right font-normal">Ay başı</th>
              <th className="py-1.5 text-right font-normal">Ay sonu</th>
              <th className="hidden py-1.5 text-right font-normal sm:table-cell">Değer</th>
              <th className="py-1.5 text-right font-normal">Fark</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {r.classes.map((c) => {
              const d = (c.shareEnd - c.shareStart) * 100;
              return (
                <tr key={c.key}>
                  <td className="py-2">
                    <Link href={c.href} className="flex items-center gap-2 hover:underline">
                      <span className="h-2 w-2 rounded-full" style={{ background: c.color }} />
                      {c.label}
                    </Link>
                  </td>
                  <td className="py-2 text-right text-muted">%{f1.format(c.shareStart * 100)}</td>
                  <td className="py-2 text-right">%{f1.format(c.shareEnd * 100)}</td>
                  <td className="hidden py-2 text-right text-muted sm:table-cell">{m(c.end)}</td>
                  <td className={`py-2 text-right ${Math.abs(d) < 0.05 ? "text-muted" : d > 0 ? "text-up" : "text-down"}`}>
                    {Math.abs(d) < 0.05 ? "—" : `${d > 0 ? "+" : "−"}${f1.format(Math.abs(d))} puan`}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {r.people.length > 1 && (
        <section className="space-y-2">
          <h2 className="font-medium">Kişiler</h2>
          <ul className="divide-y divide-border rounded-lg border border-border bg-surface text-sm">
            {r.people.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <span className="min-w-0">
                  <span className="block font-medium" style={{ color: p.color }}>
                    {p.short}
                  </span>
                  <span className="num block text-xs text-muted">
                    {m(p.result.vEnd)}
                    {!flow(p.result).isZero() && ` · ${flow(p.result).gt(0) ? "giriş" : "çıkış"} ${m(flow(p.result).abs())}`}
                  </span>
                </span>
                <span className={`num shrink-0 text-right ${tone(p.result.profit)}`}>
                  <span className="block">{m(p.result.profit, main, true)}</span>
                  <span className="block text-xs">{pct(p.result.pct, 2, true)}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(gainers.length > 0 || losers.length > 0) && (
        <section className="grid gap-4 sm:grid-cols-2">
          <AssetList title="Ayın yükselenleri" rows={gainers} main={main} />
          <AssetList title="Ayın düşenleri" rows={losers} main={main} />
        </section>
      )}

      {r.accounts.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-medium">Hesaplara göre getiri</h2>
          <ul className="divide-y divide-border rounded-lg border border-border bg-surface text-sm">
            {r.accounts.map((a) => (
              <li key={a.id}>
                <Link href={a.href} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-background/40">
                  <span className="min-w-0 space-y-0.5">
                    <span className="block truncate">{a.name}</span>
                    <span className="num flex items-center gap-2 text-xs text-muted">
                      {scope.kind === "family" && <OwnerChips owners={a.owners} />}
                      <span>{m(a.result.vEnd)}</span>
                    </span>
                  </span>
                  <span className={`num shrink-0 text-right ${tone(a.result.profit)}`}>
                    <span className="block">{m(a.result.profit, main, true)}</span>
                    <span className="block text-xs">{pct(a.result.pct, 2, true)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="font-medium">Ayın hareketleri</h2>
        <div className="num grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border text-sm sm:grid-cols-4">
          <Stat label="Alım" value={r.activity.buys.n ? `${r.activity.buys.n} işlem · ${m(r.activity.buys.amount)}` : "Yok"} />
          <Stat label="Satış" value={r.activity.sells.n ? `${r.activity.sells.n} işlem · ${m(r.activity.sells.amount)}` : "Yok"} />
          <Stat label="Temettü ve faiz (net)" value={r.activity.income.isZero() ? "Yok" : m(r.activity.income)} />
          <Stat label="Eklenen / çekilen para" value={flow(r.main).isZero() ? "Yok" : m(flow(r.main), main, true)} />
        </div>
        <p className="text-xs text-muted">
          Getiri, dışarıdan eklenen para (yatırılan para ve sonradan kaydedilen eski birikimler) düşülerek hesaplanır. Alım ve satışların ayrıntısı{" "}
          <Link href="/islemler" className="text-seafoam">
            İşlemler
          </Link>{" "}
          sayfasında.
        </p>
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-surface px-4 py-3">
      <div className="text-xs text-muted">{label}</div>
      <div className="mt-0.5">{value}</div>
    </div>
  );
}

function StackBar({ label, items }: { label: string; items: { key: string; label: string; color: string; share: number }[] }) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-14 shrink-0 text-xs text-muted">{label}</span>
      <div className="flex h-3 flex-1 gap-px overflow-hidden rounded-full bg-background">
        {items.map((x) => (
          <div key={x.key} title={`${x.label} %${f1.format(x.share * 100)}`} style={{ width: `${x.share * 100}%`, background: x.color }} />
        ))}
      </div>
    </div>
  );
}

function AssetList({ title, rows, main }: { title: string; rows: { ticker: string; label: string; href: string; pct: Decimal; value: Decimal }[]; main: "TRY" | "USD" }) {
  return (
    <div className="space-y-2">
      <h2 className="font-medium">{title}</h2>
      {rows.length === 0 ? (
        <p className="rounded-lg border border-border bg-surface px-4 py-3 text-sm text-muted">Yok</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-surface text-sm">
          {rows.map((a) => (
            <li key={a.ticker}>
              <Link href={a.href} className="num flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-background/40">
                <span className="min-w-0 truncate">{a.label}</span>
                <span className="flex shrink-0 items-baseline gap-3">
                  <span className="text-xs text-muted">{money(a.value, main, 0)}</span>
                  <span className={`w-16 text-right ${tone(a.pct)}`}>{pct(a.pct, 1, true)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
