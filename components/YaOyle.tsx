"use client";

import { useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { money, moneyShort, trDate, trDay } from "@/lib/format";

export interface AltView {
  key: string;
  label: string;
  olsaydi: string;
  color: string;
  value: number;
  /** gerçek − gölge */
  diff: number;
}

/** Bir araca dokununca büyük cümle ve grafikteki kesikli çizgi ona döner. */
export function YaOyle({ alts, points, actual, currency }: { alts: AltView[]; points: Record<string, number | string>[]; actual: number; currency: "TRY" | "USD" }) {
  const [sec, setSec] = useState(alts[0].key);
  const a = alts.find((x) => x.key === sec)!;
  const once = a.diff >= 0;
  const uzun = String(points[0]?.date).slice(0, 4) !== String(points.at(-1)?.date).slice(0, 4);
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface p-5">
        <div className="etiket">{a.olsaydi}</div>
        <p className="mt-2 text-2xl font-bold leading-snug tracking-tight sm:text-3xl">
          Bugün <span className="num">{moneyShort(a.value, currency)}</span> olurdu.{" "}
          <span className={once ? "text-up" : "text-down"}>
            {Math.abs(a.diff) < 1 ? "Fark yok." : "Senin seçimin "}
            {Math.abs(a.diff) >= 1 && (
              <>
                <span className="num">{moneyShort(Math.abs(a.diff), currency)}</span> {once ? "önde." : "geride."}
              </>
            )}
          </span>
        </p>
        <p className="num mt-1 text-sm text-muted">
          Gerçek {money(actual, currency, 0)} · öbür türlü {money(a.value, currency, 0)}
        </p>

        <div className="mt-4 h-72">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="date"
                tickFormatter={(d: string) => (uzun ? `${d.slice(5, 7)}.${d.slice(0, 4)}` : trDay(d))}
                tick={{ fill: "var(--muted)", fontSize: 11 }}
                minTickGap={48}
                axisLine={false}
                tickLine={false}
              />
              <YAxis domain={["auto", "auto"]} tickFormatter={(v: number) => moneyShort(v, currency)} tick={{ fill: "var(--muted)", fontSize: 11 }} width={78} axisLine={false} tickLine={false} />
              <Tooltip
                contentStyle={{ background: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}
                labelFormatter={(d) => trDate(String(d))}
                formatter={(v, name) => [money(Number(v), currency, 0), name === "real" ? "Gerçek" : a.label]}
              />
              <Line dataKey="real" stroke="var(--accent)" strokeWidth={2.5} dot={false} isAnimationActive={false} />
              <Line dataKey={sec} stroke={a.color} strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-5 bg-accent" /> Gerçek
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-5 border-t-2 border-dashed" style={{ borderColor: a.color }} /> {a.label}
          </span>
        </div>
      </section>

      <div role="group" aria-label="Karşılaştırılacak araç" className="grid grid-cols-2 gap-2 md:grid-cols-5">
        {alts.map((x) => (
          <button
            key={x.key}
            type="button"
            aria-pressed={x.key === sec}
            onClick={() => setSec(x.key)}
            className={`min-w-0 rounded-xl border bg-surface p-3 text-left transition-colors last:col-span-2 md:last:col-span-1 ${x.key === sec ? "border-accent" : "border-border hover:border-muted/60"}`}
          >
            <span className="flex items-center gap-1.5 text-sm text-muted">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: x.color }} />
              {x.label}
            </span>
            <span className="num mt-1 block text-lg font-bold">{moneyShort(x.value, currency)}</span>
            <span className={`num block text-xs ${x.diff >= 0 ? "text-up" : "text-down"}`}>
              {x.diff >= 0 ? "öndesin " : "geridesin "}
              {moneyShort(Math.abs(x.diff), currency)}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
