"use client";

import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { money, moneyShort, trDate } from "@/lib/format";

const ETF_COLOR = "#e46fd8";

/** Kümülatif kâr ($): gerçek hisseler ve aynı günlerde alınan ETF. */
export function EtfGrafik({ points, etfLabel }: { points: { date: string; real: number; etf: number }[]; etfLabel: string }) {
  return (
    <>
      <div className="h-72">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="date" tickFormatter={(d: string) => `${d.slice(5, 7)}.${d.slice(0, 4)}`} tick={{ fill: "var(--muted)", fontSize: 11 }} minTickGap={48} axisLine={false} tickLine={false} />
            <YAxis tickFormatter={(v: number) => moneyShort(v, "USD")} tick={{ fill: "var(--muted)", fontSize: 11 }} width={78} axisLine={false} tickLine={false} />
            <ReferenceLine y={0} stroke="var(--muted)" strokeOpacity={0.5} />
            <Tooltip
              contentStyle={{ background: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}
              labelFormatter={(d) => trDate(String(d))}
              formatter={(v, name) => [money(Number(v), "USD", 0), name === "real" ? "Hisseler" : etfLabel]}
            />
            <Line dataKey="real" stroke="var(--accent)" strokeWidth={2.5} dot={false} isAnimationActive={false} />
            <Line dataKey="etf" stroke={ETF_COLOR} strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-5 bg-accent" /> Hisseler
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-5 border-t-2 border-dashed" style={{ borderColor: ETF_COLOR }} /> {etfLabel}
        </span>
      </div>
    </>
  );
}
