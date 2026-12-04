import { getDb } from "@/lib/db/client";
import { loadLedger } from "@/lib/db/ledger";
import { accounts } from "@/lib/db/schema";
import { cashBalance, closedPositions, replayLedger, totalRealized } from "@/lib/engine";
import { money, pct, qty } from "@/lib/format";

export const dynamic = "force-dynamic";

/**
 * Adım 1 ekranı: canlı fiyat yok (Adım 2'de gelecek). Defterin motor çıktısını gösterir:
 * açık lotlar, nakit, gerçekleşen K/Z ve kapananlar.
 */
export default function Home() {
  const db = getDb();
  const ledger = loadLedger(db);
  const result = replayLedger(ledger.txs);
  const accs = db.select().from(accounts).all();
  const positions = [...result.positions.values()].sort((a, b) => b.cost.comparedTo(a.cost));
  const closed = closedPositions(result);

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-6">
      <header className="flex items-baseline justify-between">
        <h1 className="text-xl font-semibold">Yatırım Defteri</h1>
        <span className="text-sm text-muted">Canlı fiyatlar 2. adımda gelecek</span>
      </header>

      {accs.length === 0 && (
        <p className="rounded-lg border border-border bg-surface p-4 text-sm">
          Veritabanı boş. <code className="num">pnpm db:seed</code> komutuyla ilk kurulumu yap.
        </p>
      )}

      <section className="grid gap-3 sm:grid-cols-3">
        {accs.map((a) => (
          <div key={a.id} className="rounded-lg border border-border bg-surface p-4">
            <div className="text-sm text-muted">{a.name} · nakit</div>
            <div className="num text-lg">{money(cashBalance(a.id, ledger.txs, ledger.cash), a.currency)}</div>
          </div>
        ))}
        <div className="rounded-lg border border-border bg-surface p-4">
          <div className="text-sm text-muted">Gerçekleşen K/Z</div>
          <div className={`num text-lg ${totalRealized(result).isNegative() ? "text-down" : "text-up"}`}>
            {money(totalRealized(result))}
          </div>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Açık pozisyonlar ({positions.length})</h2>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="bg-surface text-left text-muted">
              <tr>
                <th className="px-3 py-2">Sembol</th>
                <th className="px-3 py-2">Cep</th>
                <th className="px-3 py-2 text-right">Adet</th>
                <th className="px-3 py-2 text-right">Ort. maliyet</th>
                <th className="px-3 py-2 text-right">Maliyet</th>
              </tr>
            </thead>
            <tbody>
              {positions.map((p) => (
                <tr key={`${p.accountId}-${p.pocketId}-${p.ticker}`} className="border-t border-border">
                  <td className="px-3 py-2 font-medium">{p.ticker}</td>
                  <td className="px-3 py-2 text-muted">{p.pocketId}</td>
                  <td className="num px-3 py-2 text-right">{qty(p.qty)}</td>
                  <td className="num px-3 py-2 text-right">{money(p.avgCost)}</td>
                  <td className="num px-3 py-2 text-right">{money(p.cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Kapananlar ({closed.length})</h2>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="bg-surface text-left text-muted">
              <tr>
                <th className="px-3 py-2">Sembol</th>
                <th className="px-3 py-2">Son satış</th>
                <th className="px-3 py-2 text-right">K/Z</th>
                <th className="px-3 py-2 text-right">Getiri</th>
              </tr>
            </thead>
            <tbody>
              {closed.map((c) => (
                <tr key={`${c.accountId}-${c.ticker}`} className="border-t border-border">
                  <td className="px-3 py-2 font-medium">{c.ticker}</td>
                  <td className="num px-3 py-2 text-muted">{c.lastSale}</td>
                  <td className={`num px-3 py-2 text-right ${c.pnl.isNegative() ? "text-down" : "text-up"}`}>{money(c.pnl)}</td>
                  <td className={`num px-3 py-2 text-right ${c.pnl.isNegative() ? "text-down" : "text-up"}`}>{pct(c.pct, 2, true)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
