import { Simulator } from "@/components/Simulator";
import { getDb } from "@/lib/db/client";
import { getPortfolio } from "@/lib/portfolio";
import { getPrefs } from "@/lib/prefs";

export const metadata = { title: "Simülatör" };

export const dynamic = "force-dynamic";

/** Karar Simülatörü (§9.6): "şunu satsam / alsam ne olur?" Hiçbir şey kaydedilmez. */
export default async function SimulatorPage({ searchParams }: { searchParams: Promise<{ sembol?: string; yon?: string }> }) {
  const { sembol, yon } = await searchParams;
  const { scope, currency } = await getPrefs();
  const p = await getPortfolio(getDb(), scope, currency);
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="text-lg font-bold">Karar Simülatörü</h1>
        <p className="text-xs text-muted">Bir ya da birkaç alım/satımın portföy riskine etkisini önceden gör. Fiyatlar son bilinen fiyattır; işlem kaydedilmez.</p>
      </div>
      <Simulator
        held={p.positions.filter((x) => x.qty.gt("0.000001")).map((x) => x.ticker)}
        initial={sembol ? { ticker: sembol.toUpperCase(), side: yon === "al" ? "BUY" : "SELL" } : undefined}
      />
    </div>
  );
}
