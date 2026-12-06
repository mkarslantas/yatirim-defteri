import { FundForm, FundPriceForm } from "@/components/FamilyForms";
import { getDb } from "@/lib/db/client";
import { instruments } from "@/lib/db/schema";
import { accountChoices, holdingsView, liveBook } from "@/lib/family";
import { istanbulToday } from "@/lib/family-write";
import { money, pct, qty, tone } from "@/lib/format";
import { getPrefs } from "@/lib/prefs";

export const metadata = { title: "Fonlar" };

export const dynamic = "force-dynamic";

const trDate = (d: string) => `${d.slice(8)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;

/** Fonlar (§9.18): TEFAS fonları; fiyatlar elle (TEFAS çekici sonraki adımda, isteğe bağlı). */
export default async function FundsPage() {
  const { scope } = await getPrefs();
  const db = getDb();
  const today = istanbulToday();
  const { book, usdTry } = await liveBook(db, today);
  const v = holdingsView(db, scope, book, usdTry, today, "fund");
  const known = db
    .select()
    .from(instruments)
    .all()
    .filter((i) => i.ticker.startsWith("TEFAS:"))
    .map((i) => ({ code: i.ticker.slice(6), name: i.name, fundType: i.fundType }));

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <div className="rounded-lg border border-border bg-surface p-4">
          <div className="text-sm text-muted">Fon değeri</div>
          <div className="num text-lg">{money(v.totalTry, "TRY", 0)}</div>
        </div>
        <div className="rounded-lg border border-border bg-surface p-4">
          <div className="text-sm text-muted">Anlık K/Z</div>
          <div className={`num text-lg ${tone(v.pnlTry)}`}>{money(v.pnlTry, "TRY", 0, true)}</div>
        </div>
        <div className="rounded-lg border border-border bg-surface p-4">
          <div className="text-sm text-muted">Gerçekleşen K/Z</div>
          <div className={`num text-lg ${tone(v.realizedTry)}`}>{money(v.realizedTry, "TRY", 0, true)}</div>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-medium">Fonlar ({v.rows.length})</h2>
        {v.rows.length === 0 && <p className="rounded-lg border border-border bg-surface p-4 text-sm text-muted">Bu kapsamda fon yok.</p>}
        <div className="grid gap-3 md:grid-cols-2">
          {v.rows.map((r) => (
            <div key={r.ticker} className="space-y-3 rounded-xl border border-border bg-surface p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-medium">
                    {r.code} <span className="font-normal text-muted">{r.label !== r.code ? r.label : ""}</span>
                  </div>
                  <div className="text-xs text-muted">{r.fundType ?? "tür girilmemiş"}</div>
                </div>
                <div className="num text-right">
                  <div className="text-lg">{money(r.valueTry, "TRY", 0)}</div>
                  <div className={`text-xs ${tone(r.pnlTry)}`}>
                    {money(r.pnlTry, "TRY", 0, true)} · {pct(r.pnlPct, 2, true)}
                  </div>
                </div>
              </div>
              <dl className="num grid grid-cols-3 gap-2 text-xs">
                <div>
                  <dt className="text-muted">Pay</dt>
                  <dd data-gizle>{qty(r.qty)}</dd>
                </div>
                <div>
                  <dt className="text-muted">Maliyet</dt>
                  <dd>{money(r.costTry, "TRY", 0)}</dd>
                </div>
                <div>
                  <dt className="text-muted">Son fiyat</dt>
                  <dd>
                    {r.price ? r.price.toDecimalPlaces(6).toString().replace(".", ",") : "—"}
                    {r.priceDate && <span className="text-muted"> · {trDate(r.priceDate)}</span>}
                  </dd>
                </div>
              </dl>
              {r.stale && (
                <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-xs text-amber-300">Fiyat 3 iş gününden eski: güncel fiyatı gir.</p>
              )}
              <FundPriceForm code={r.code} today={today} />
            </div>
          ))}
        </div>
      </section>

      <FundForm accounts={accountChoices(db, scope, ["FUND", "BANK_DEPOSIT", "CASH"]).filter((a) => a.currency === "TRY")} today={today} known={known} />
      <p className="text-xs text-muted">Fon fiyatını TEFAS&apos;ta fon kodunu aratarak görebilirsin. Otomatik çekme (TEFAS&apos;ın resmi API&apos;si yok) sonraki adımda, kapatılabilir şekilde eklenecek.</p>
    </div>
  );
}
