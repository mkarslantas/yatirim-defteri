import Link from "next/link";
import { SHOCK } from "@/config/versus";
import { money, pct, tone, trDay } from "@/lib/format";
import type { Concentration, OwnerVersus, Versus, VersusStock } from "@/lib/versus";

export const LEVEL_TONE: Record<Concentration["level"], string> = { green: "text-up", yellow: "text-amber", red: "text-down" };
export const benchName = (v: Versus) => (v.bench === "QQQM" ? "QQQM" : "Nasdaq 100 endeksi");

const usd = (v: number, signed = false) => money(v, "USD", 0, signed);

/** Kişi başına karne: fark, kâr ve en büyük erime yan yana, tek hisse yoğunlaşması, öne çıkan hisseler. */
export function EtfKartlari({ people }: { people: OwnerVersus[] }) {
  return (
    <div className={`grid gap-4 ${people.length > 1 ? "lg:grid-cols-2" : ""}`}>
      {people.map((p) => (
        <Kart key={p.id} p={p} />
      ))}
    </div>
  );
}

function Kart({ p }: { p: OwnerVersus }) {
  const { v } = p;
  const top = v.concentration[0];
  const good = v.stocks.filter((s) => s.verdict === "deger").slice(0, 2);
  const bad = v.stocks.filter((s) => s.verdict === "yuk").slice(-2).reverse();
  return (
    <div className="min-w-0 rounded-lg border border-border bg-background/40 p-4">
      <div className="text-sm font-medium" style={{ color: p.color }}>
        {p.short}
      </div>
      <p className="mt-0.5 text-lg font-bold leading-snug">
        ETF&apos;in <span className={`num ${tone(v.diff)}`}>{usd(Math.abs(v.diff))}</span> {v.diff >= 0 ? "önünde" : "gerisinde"}
      </p>
      <table className="mt-3 w-full text-sm">
        <thead className="text-xs text-muted">
          <tr>
            <th className="pb-1 text-left font-normal"> </th>
            <th className="pb-1 text-right font-normal">Hisseler</th>
            <th className="pb-1 text-right font-normal">ETF olsaydı</th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-t border-border">
            <th className="py-1.5 text-left font-normal text-muted">Toplam kâr</th>
            <td className={`num py-1.5 text-right ${tone(v.real.profit)}`}>{usd(v.real.profit)}</td>
            <td className={`num py-1.5 text-right ${tone(v.etf.profit)}`}>{usd(v.etf.profit)}</td>
          </tr>
          <tr className="border-t border-border">
            <th className="py-1.5 text-left font-normal text-muted">En büyük erime</th>
            <td className="num py-1.5 text-right">{usd(-v.real.erosion)}</td>
            <td className="num py-1.5 text-right">{usd(-v.etf.erosion)}</td>
          </tr>
        </tbody>
      </table>
      {top && (
        <p className="mt-3 text-sm">
          <span className="text-muted">En büyük hisse:</span> <b>{top.ticker}</b> <b className={LEVEL_TONE[top.level]}>{pct(top.share, 0)}</b>
          <span className="text-muted">
            {" "}
            · <span className="whitespace-nowrap">{pct(SHOCK, 0)} düşerse {usd(-top.loss)}</span>
          </span>
        </p>
      )}
      {(good.length > 0 || bad.length > 0) && (
        <p className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-sm">
          {good.length > 0 && <One label="Değer katan" xs={good} />}
          {bad.length > 0 && <One label="Yük olan" xs={bad} />}
        </p>
      )}
    </div>
  );
}

function One({ label, xs }: { label: string; xs: VersusStock[] }) {
  return (
    <span>
      <span className="text-muted">{label}:</span>{" "}
      {xs.map((x, i) => (
        <span key={x.ticker}>
          {i > 0 && ", "}
          <span className="whitespace-nowrap">
            {x.ticker} <span className={`num ${tone(x.diff)}`}>{usd(x.diff, true)}</span>
          </span>
        </span>
      ))}
    </span>
  );
}

/** Genel Bakış'taki bölüm; hisse işlemi olan kimse yoksa çizilmez. */
export function EtfKarsi({ people }: { people: OwnerVersus[] }) {
  if (!people.length) return null;
  const v = people[0].v;
  return (
    <section className="rounded-xl border border-border bg-surface p-5">
      <div className="flex items-baseline justify-between gap-3">
        <div className="etiket">ETF&apos;e karşı</div>
        <Link href="/etf" className="shrink-0 text-sm text-seafoam">
          Ayrıntı
        </Link>
      </div>
      <p className="mb-3 mt-1 text-xs text-muted">
        Hisselere giden para aynı günlerde Nasdaq 100&apos;e ({benchName(v)}) konsaydı · {trDay(v.to)} kapanışı
      </p>
      <EtfKartlari people={people} />
    </section>
  );
}
