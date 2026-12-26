import Link from "next/link";
import { EtfGrafik } from "@/components/EtfGrafik";
import { EtfKartlari, LEVEL_TONE, benchName } from "@/components/EtfKarsi";
import { HEALTH_BANDS } from "@/config/health";
import { SHOCK, VERSUS_FLAT } from "@/config/versus";
import { getDb } from "@/lib/db/client";
import { money, pct, tone, trDate } from "@/lib/format";
import { getPrefs } from "@/lib/prefs";
import { getVersus, versusByOwner, type Verdict, type VersusStock } from "@/lib/versus";

export const metadata = { title: "ETF'e karşı" };

export const dynamic = "force-dynamic";

const VERDICT: Record<Verdict, { text: string; cls: string }> = {
  deger: { text: "Değer kattı", cls: "border-up/40 text-up" },
  yuk: { text: "Yük oldu", cls: "border-down/40 text-down" },
  basabas: { text: "Başa baş", cls: "border-border text-muted" },
};
const usd = (v: number, signed = false) => money(v, "USD", 0, signed);

/** Hisseler aynı günlerde alınan Nasdaq 100 ETF'ini geçti mi: kişi karnesi, hisse karnesi, yoğunlaşma. */
export default async function EtfPage() {
  const { scope } = await getPrefs();
  const db = getDb();
  const v = getVersus(db, scope);
  if (!v)
    return (
      <p className="rounded-lg border border-border bg-surface p-6 text-sm text-muted">
        Karşılaştırma için en az bir ABD hissesi işlemi ve Nasdaq 100 fiyat geçmişi gerekir. Fiyatlar her akşam eşitlenir.
      </p>
    );
  const people = versusByOwner(db, scope);
  const held = v.stocks.filter((s) => s.held);
  const sold = v.stocks.filter((s) => !s.held);
  const beat = v.stocks.filter((s) => s.verdict === "deger").length;

  return (
    <div className="space-y-6">
      <p className="max-w-3xl text-sm text-muted">
        Hisselere giden her dolar, aynı gün Nasdaq 100&apos;e ({benchName(v)}) konsaydı ne olurdu? {trDate(v.from)} ile {trDate(v.to)} kapanışı arası.
      </p>
      <EtfKartlari people={people} />

      <section className="rounded-xl border border-border bg-surface p-5">
        <h2 className="mb-3">Toplam kârın seyri{people.length > 1 ? " (aile)" : ""}</h2>
        <EtfGrafik points={v.points} etfLabel={v.bench === "QQQM" ? "Nasdaq 100 ETF'i" : "Nasdaq 100"} />
        <p className="mt-3 text-xs text-muted">
          En büyük erime, kârın gördüğü zirveden en derin düşüşüdür. Sıralama bitiş gününe göre değişebilir: grafikte hangi çizginin ne zaman önde olduğuna bak.
        </p>
      </section>

      <section className="space-y-3">
        <div>
          <h2>Hisse karnesi</h2>
          <p className="text-sm text-muted">
            {v.stocks.length} hisseden {beat} tanesi ETF&apos;i geçti. Fark, o hissenin kârından aynı günlerde alınıp satılan ETF&apos;in kârı çıkarılarak bulunur.
          </p>
        </div>
        <div className="grid items-start gap-4 xl:grid-cols-2">
          {held.length > 0 && <Karne title="Elindekiler" rows={held} />}
          {sold.length > 0 && <Karne title="Sattıkların" rows={sold} />}
        </div>
      </section>

      {v.concentration.length > 0 && (
        <section className="space-y-3">
          <div>
            <h2>Tek hisse {pct(SHOCK, 0)} düşerse</h2>
            <p className="text-sm text-muted">
              Pay, hisse ve nakit toplamına ({usd(v.total)}) göredir. {pct(HEALTH_BANDS.position.green, 0)} üstü sarı, {pct(HEALTH_BANDS.position.red, 0)} üstü kırmızı. ETF&apos;ler listede yok.
            </p>
          </div>
          <div className="overflow-hidden rounded-xl border border-border bg-surface">
            <table className="w-full text-sm">
              <thead className="bg-surface-2 text-xs text-muted">
                <tr>
                  <th className="px-3 py-2 text-left font-normal">Hisse</th>
                  <th className="px-3 py-2 text-right font-normal">Pay</th>
                  <th className="px-3 py-2 text-right font-normal">Kayıp</th>
                  <th className="px-3 py-2 text-right font-normal">Hesaba etkisi</th>
                </tr>
              </thead>
              <tbody>
                {v.concentration.slice(0, 6).map((c) => (
                  <tr key={c.ticker} className="border-t border-border">
                    <td className="px-3 py-2 font-bold">{c.ticker}</td>
                    <td className={`num px-3 py-2 text-right ${LEVEL_TONE[c.level]}`}>{pct(c.share, 1)}</td>
                    <td className="num px-3 py-2 text-right">{usd(-c.loss)}</td>
                    <td className="num px-3 py-2 text-right text-muted">{pct(-c.lossShare, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-sm">
            <Link href="/kurallar" className="text-seafoam">
              Tek hisse sınırı koy
            </Link>
            <span className="text-muted"> · </span>
            <Link href="/simulator" className="text-seafoam">
              Azaltırsam ne olur?
            </Link>
          </p>
        </section>
      )}

      <p className="text-xs text-muted">
        Alımda işlem tutarı kadar ETF günün kapanışından alınır; satışta hissenin ne kadarı satıldıysa ETF&apos;in de o kadarı satılır. Temettü, komisyon ve vergi iki tarafta da yok. Fark, hisseye
        yatırılan paranın {pct(VERSUS_FLAT, 0)}&apos;inden küçükse başa baş sayılır.
        {v.stale.length > 0 && ` Güncel fiyatı olmadığı için karneye girmeyen: ${v.stale.join(", ")}.`} Geçmiş sonuç geleceği göstermez, yatırım tavsiyesi değildir.
      </p>
    </div>
  );
}

function Karne({ title, rows }: { title: string; rows: VersusStock[] }) {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface">
      <h3 className="px-4 pb-1 pt-3 text-sm font-medium">{title}</h3>
      <ul className="divide-y divide-border text-sm">
        {rows.map((r) => (
          <li key={r.ticker} className="flex items-center justify-between gap-3 px-4 py-2.5">
            <span className="min-w-0">
              <span className="flex flex-wrap items-center gap-2">
                <Link href={`/islemler?sembol=${r.ticker}`} className="font-bold hover:text-seafoam">
                  {r.ticker}
                </Link>
                <span className={`rounded-full border px-2 py-0.5 text-[11px] ${VERDICT[r.verdict].cls}`}>{VERDICT[r.verdict].text}</span>
              </span>
              <span className="mt-0.5 block text-xs text-muted">
                Hisse {usd(r.real, true)} · ETF {usd(r.etf, true)}
              </span>
            </span>
            <span className={`num shrink-0 ${tone(r.diff)}`}>{usd(r.diff, true)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
