import { asc } from "drizzle-orm";
import { ValueChart } from "@/components/Charts";
import { GoldForm, GoldPriceForm, SpreadForm } from "@/components/FamilyForms";
import { getDb } from "@/lib/db/client";
import { benchmarks } from "@/lib/db/schema";
import { D, GOLD_UNITS, GRAMS_PER_TROY_OUNCE, gramGoldTry } from "@/lib/engine";
import { accountChoices, holdingsView, liveBook } from "@/lib/family";
import { istanbulToday } from "@/lib/family-write";
import { money, pct, qty, tone } from "@/lib/format";
import { SYMBOLS } from "@/lib/data/provider";
import { getPrefs } from "@/lib/prefs";
import { goldSpread } from "@/lib/snapshots";

export const metadata = { title: "Altın" };

export const dynamic = "force-dynamic";

/** Altın (§9.16): fiziki ve banka altını, birim bazında; maliyet TL ve alış günü kuruyla USD. */
export default async function GoldPage() {
  const { scope } = await getPrefs();
  const db = getDb();
  const today = istanbulToday();
  const { book, usdTry, live } = await liveBook(db, today);
  const v = holdingsView(db, scope, book, usdTry, today, "gold");
  const ounce = live.quotes.get(SYMBOLS.gold)?.last ?? null;
  const spread = goldSpread(db);
  const gram = ounce && usdTry ? gramGoldTry(ounce, usdTry, spread) : null;
  const units = Object.entries(GOLD_UNITS).map(([k, u]) => [k, u.label] as [string, string]);
  const prices = Object.fromEntries(
    Object.keys(GOLD_UNITS).flatMap((u) => {
      const p = book.priceOn(u, today);
      return p ? [[u, p.price.toDecimalPlaces(0).toString()]] : [];
    }),
  );
  const series = db
    .select()
    .from(benchmarks)
    .orderBy(asc(benchmarks.date))
    .all()
    .filter((b) => b.xauUsd && b.usdtry)
    .slice(-180)
    .map((b) => ({ date: b.date, value: D(b.xauUsd!).times(b.usdtry!).div(GRAMS_PER_TROY_OUNCE).toDecimalPlaces(0).toNumber() }));
  const valueUsd = usdTry ? v.totalTry.div(usdTry) : null;

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Altın değeri" value={money(v.totalTry, "TRY", 0)} sub={valueUsd ? money(valueUsd, "USD", 0) : undefined} />
        <Stat label="Anlık K/Z" value={money(v.pnlTry, "TRY", 0, true)} sub={v.costTry.isZero() ? undefined : pct(v.pnlTry.div(v.costTry), 1, true)} cls={tone(v.pnlTry)} />
        <Stat label="Gram altın" value={gram ? money(gram, "TRY", 2) : "—"} sub={Number(spread) > 0 ? `makas −%${D(spread).times(100)}` : "GC=F × kur"} />
        <Stat label="Ons" value={ounce ? money(ounce, "USD", 2) : "—"} sub={v.realizedTry.isZero() ? undefined : `Gerçekleşen ${money(v.realizedTry, "TRY", 0, true)}`} />
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Altınlar</h2>
        {v.rows.length === 0 ? (
          <p className="rounded-lg border border-border bg-surface p-4 text-sm text-muted">Bu kapsamda altın yok. Aşağıdan &quot;Zaten vardı&quot; ile evdeki altınları ekleyebilirsin.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[680px] text-sm">
              <thead className="bg-surface text-left text-muted">
                <tr>
                  <th className="px-3 py-2 font-normal">Tür</th>
                  <th className="px-3 py-2 text-right font-normal">Adet</th>
                  <th className="px-3 py-2 text-right font-normal">Ort. maliyet</th>
                  <th className="px-3 py-2 text-right font-normal">Güncel fiyat</th>
                  <th className="px-3 py-2 text-right font-normal">Değer</th>
                  <th className="px-3 py-2 text-right font-normal">K/Z (TL)</th>
                  <th className="px-3 py-2 text-right font-normal">K/Z (USD)</th>
                </tr>
              </thead>
              <tbody>
                {v.rows.map((r) => (
                  <tr key={r.ticker} className="border-t border-border">
                    <td className="px-3 py-2">{r.label}</td>
                    <td data-gizle className="num px-3 py-2 text-right">{qty(r.qty)}</td>
                    <td className="num px-3 py-2 text-right">{money(r.avgTry, "TRY", 0)}</td>
                    <td className="num px-3 py-2 text-right">
                      {r.price ? money(r.price, "TRY", 0) : "—"}
                      {r.priceManual && <span className="ml-1 text-xs text-muted">elle</span>}
                    </td>
                    <td className="num px-3 py-2 text-right">{money(r.valueTry, "TRY", 0)}</td>
                    <td className={`num px-3 py-2 text-right ${tone(r.pnlTry)}`}>
                      {money(r.pnlTry, "TRY", 0, true)} <span className="text-xs">{pct(r.pnlPct, 1, true)}</span>
                    </td>
                    <td className={`num px-3 py-2 text-right ${tone(r.pnlUsd)}`}>{r.pnlUsd ? money(r.pnlUsd, "USD", 0, true) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-xs text-muted">USD K/Z: maliyet her alımın kendi günündeki kurla dolara çevrilir. Altın TL&apos;de kazandırıp dolar bazında kaybettirebilir.</p>
      </section>

      <section className="rounded-lg border border-border bg-surface p-4">
        <h2 className="mb-2 font-medium">Gram altın (₺, son 6 ay)</h2>
        <ValueChart data={series} currency="TRY" />
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <GoldForm accounts={accountChoices(db, scope, ["GOLD", "CASH", "BANK_DEPOSIT"]).filter((a) => a.currency === "TRY")} units={units} today={today} prices={prices} />
        <section className="space-y-4 rounded-xl border border-border bg-surface p-5">
          <h2 className="font-medium">Fiyat ayarları</h2>
          <p className="text-sm text-muted">
            Fiyatlar varsayılan olarak ons × kur / 31,1035 × has gram ile hesaplanır. Kuyumcu ya da banka farklı fiyat veriyorsa o günün fiyatını elle gir; elle
            girilen fiyat, daha yeni hesaplanmış fiyat gelene kadar kullanılır.
          </p>
          <GoldPriceForm units={units} today={today} />
          <SpreadForm current={D(spread).times(100).toString().replace(".", ",")} />
          <p className="text-xs text-muted">Makas: hesaplanan fiyatı bu oranda düşürür (satarken eline geçecek fiyata yaklaştırmak için). Değişince geçmiş değerler yeniden hesaplanır.</p>
        </section>
      </div>
    </div>
  );
}

function Stat({ label, value, sub, cls = "" }: { label: string; value: string; sub?: string; cls?: string }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <div className="text-sm text-muted">{label}</div>
      <div className={`num text-lg ${cls}`}>{value}</div>
      {sub && <div className="num text-xs text-muted">{sub}</div>}
    </div>
  );
}
