import { getDb } from "@/lib/db/client";
import { loadLedger } from "@/lib/db/ledger";
import { closedPositions, replayLedger, sum, weightOf } from "@/lib/engine";
import { money, pct, tone } from "@/lib/format";
import { getPrefs } from "@/lib/prefs";

export const dynamic = "force-dynamic";

/** Kapananlar (§9.4): tamamen satılmış pozisyonlar ve gerçekleşen K/Z (kişi bazında, pay oranıyla). */
export default async function ClosedPage() {
  const { scope } = await getPrefs();
  const db = getDb();
  const { txs, shares } = loadLedger(db);
  const today = new Date().toISOString().slice(0, 10);
  const result = replayLedger(txs);
  const rows = closedPositions(result)
    .map((c) => ({ ...c, w: weightOf(scope, c.accountId, today, shares) }))
    .filter((c) => !c.w.isZero())
    .sort((a, b) => (a.lastSale < b.lastSale ? 1 : -1));
  const total = sum(rows.map((r) => r.pnl.times(r.w)));

  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between">
        <h1 className="text-lg font-medium">Kapananlar ({rows.length})</h1>
        <span className={`num ${tone(total)}`}>{money(total, "USD", 2, true)}</span>
      </div>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-surface text-left text-muted">
            <tr>
              <th className="px-3 py-2 font-normal">Sembol</th>
              <th className="px-3 py-2 font-normal">Son satış</th>
              <th className="px-3 py-2 text-right font-normal">Maliyet</th>
              <th className="px-3 py-2 text-right font-normal">K/Z</th>
              <th className="px-3 py-2 text-right font-normal">Getiri</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={`${c.accountId}-${c.ticker}`} className="border-t border-border">
                <td className="px-3 py-2 font-medium">{c.ticker}</td>
                <td className="num px-3 py-2 text-muted">{c.lastSale}</td>
                <td className="num px-3 py-2 text-right">{money(c.cost.times(c.w), "USD", 0)}</td>
                <td className={`num px-3 py-2 text-right ${tone(c.pnl)}`}>{money(c.pnl.times(c.w), "USD", 2, true)}</td>
                <td className={`num px-3 py-2 text-right ${tone(c.pnl)}`}>{pct(c.pct, 2, true)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
