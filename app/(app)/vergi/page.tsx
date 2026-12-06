import Link from "next/link";
import { asc } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { owners } from "@/lib/db/schema";
import { money, qty } from "@/lib/format";
import { getPrefs } from "@/lib/prefs";
import { ledgerStart } from "@/lib/snapshots";
import { taxReport } from "@/lib/tax";

export const metadata = { title: "Vergi" };

export const dynamic = "force-dynamic";

const trDate = (d: string) => `${d.slice(8)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;

/** Vergi dökümü (§9.19): kişi ve yıl bazında; vergi hesaplamaz. */
export default async function TaxPage({ searchParams }: { searchParams: Promise<{ kisi?: string; yil?: string }> }) {
  const q = await searchParams;
  const { scope } = await getPrefs();
  const db = getDb();
  const os = db.select().from(owners).orderBy(asc(owners.sort)).all();
  const ownerId = q.kisi ?? (scope.kind === "owner" ? scope.ownerId : os[0]?.id);
  const thisYear = new Date().getFullYear();
  const year = Number(q.yil) || thisYear;
  const firstYear = Math.min(thisYear - 1, Number(ledgerStart(db).slice(0, 4)));
  const years = Array.from({ length: thisYear - firstYear + 1 }, (_, i) => firstYear + i);
  const r = taxReport(db, ownerId, year);
  const link = (k: string, y: number) => `/vergi?kisi=${k}&yil=${y}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {os.map((o) => (
          <Link key={o.id} href={link(o.id, year)} className={`rounded-full border px-3 py-1 ${o.id === ownerId ? "font-medium" : "text-muted"}`} style={o.id === ownerId ? { borderColor: o.color, color: o.color } : undefined}>
            {o.name}
          </Link>
        ))}
        <span className="mx-2 text-border">|</span>
        {years.map((y) => (
          <Link key={y} href={link(ownerId, y)} className={`num rounded-full border px-3 py-1 ${y === year ? "border-seafoam text-seafoam" : "border-border text-muted"}`}>
            {y}
          </Link>
        ))}
        <a href={`/vergi/csv?kisi=${ownerId}&yil=${year}`} className="ml-auto rounded-md bg-accent px-3 py-1.5 font-medium text-accent-fg hover:bg-accent-strong">
          CSV indir
        </a>
      </div>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <div className="rounded-lg border border-border bg-surface p-4">
          <div className="text-sm text-muted">Satış kazancı (TL, kur farkı dahil)</div>
          <div className="num text-lg">{r.totals.gainTry ? money(r.totals.gainTry, "TRY", 0, true) : "kur eksik"}</div>
        </div>
        <div className="rounded-lg border border-border bg-surface p-4">
          <div className="text-sm text-muted">Faiz ve temettü (net, TL)</div>
          <div className="num text-lg">{r.totals.incomeTry ? money(r.totals.incomeTry, "TRY", 0) : "kur eksik"}</div>
        </div>
        <div className="rounded-lg border border-border bg-surface p-4">
          <div className="text-sm text-muted">Maliyeti doğrulanmamış satış</div>
          <div className={`num text-lg ${r.totals.unknown ? "text-amber-300" : ""}`}>{r.totals.unknown}</div>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Satışlar ({r.sales.length})</h2>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-surface text-left text-muted">
              <tr>
                {["Satış", "Varlık", "Adet", "Alış", "Alış fiyatı", "Satış fiyatı", "Kazanç", "Kur (alış→satış)", "Kazanç TL"].map((h, i) => (
                  <th key={h} className={`whitespace-nowrap px-3 py-2 font-normal ${i >= 2 ? "text-right" : ""}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {r.sales.map((s, i) => (
                <tr key={i} className="border-t border-border">
                  <td className="num px-3 py-2">{trDate(s.saleDate)}</td>
                  <td className="px-3 py-2">
                    {s.asset}
                    {s.unknownCost && <span className="ml-1 rounded bg-amber-500/15 px-1 text-xs text-amber-300">maliyet?</span>}
                  </td>
                  <td data-gizle className="num px-3 py-2 text-right">{qty(s.qty)}</td>
                  <td className="num px-3 py-2 text-right">{trDate(s.buyDate)}</td>
                  <td className="num px-3 py-2 text-right">{money(s.buyPrice, s.currency)}</td>
                  <td className="num px-3 py-2 text-right">{money(s.sellPrice, s.currency)}</td>
                  <td className="num px-3 py-2 text-right">{money(s.gain, s.currency, 2, true)}</td>
                  <td className="num px-3 py-2 text-right text-muted">{s.currency === "USD" ? `${s.buyFx?.toDecimalPlaces(2) ?? "?"} → ${s.sellFx?.toDecimalPlaces(2) ?? "?"}` : "—"}</td>
                  <td className="num px-3 py-2 text-right">{s.gainTry ? money(s.gainTry, "TRY", 0, true) : "—"}</td>
                </tr>
              ))}
              {r.sales.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-3 py-4 text-center text-muted">
                    Bu yıl satış yok.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Faiz ve temettü ({r.income.length})</h2>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-surface text-left text-muted">
              <tr>
                {["Tarih", "Hesap", "Tür", "Brüt", "Stopaj", "Net", "Net TL"].map((h, i) => (
                  <th key={h} className={`px-3 py-2 font-normal ${i >= 3 ? "text-right" : ""}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {r.income.map((x, i) => (
                <tr key={i} className="border-t border-border">
                  <td className="num px-3 py-2">{trDate(x.date)}</td>
                  <td className="px-3 py-2">{x.account}</td>
                  <td className="px-3 py-2">
                    {x.kind} <span className="text-xs text-muted">{x.detail}</span>
                  </td>
                  <td className="num px-3 py-2 text-right">{money(x.gross, x.currency)}</td>
                  <td className="num px-3 py-2 text-right">{money(x.withheld, x.currency)}</td>
                  <td className="num px-3 py-2 text-right">{money(x.net, x.currency, 2, true)}</td>
                  <td className="num px-3 py-2 text-right">{x.netTry ? money(x.netTry, "TRY", 0) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <p className="rounded-lg border border-border bg-surface p-4 text-sm text-muted">
        Bu döküm mali müşavirine yardımcı olmak içindir; vergi hesabı yapmaz. Yurt dışı hisse kazançlarının beyanında endeksleme ve kur kuralları için mali müşavirine
        danış. &quot;maliyet?&quot; işaretli satırlar &quot;zaten vardı&quot; diye girilmiş lotlardan: gerçek alış tarihi ve fiyatı farklı olabilir.
      </p>
    </div>
  );
}
