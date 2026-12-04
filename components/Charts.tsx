"use client";

import { Area, AreaChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const fmt = (v: number, ccy: "USD" | "TRY") =>
  `${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(v)} ${ccy === "USD" ? "$" : "₺"}`;

/** Değer grafiği (§9.1). */
export function ValueChart({ data, currency }: { data: { date: string; value: number }[]; currency: "USD" | "TRY" }) {
  if (data.length < 2) return <p className="py-10 text-center text-sm text-muted">Grafik için en az iki günlük değer kaydı gerekiyor.</p>;
  const min = Math.min(...data.map((d) => d.value));
  const max = Math.max(...data.map((d) => d.value));
  const pad = (max - min) * 0.1 || max * 0.01;
  return (
    <ResponsiveContainer width="100%" height={220}>
      <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
        <defs>
          <linearGradient id="vg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity={0.35} />
            <stop offset="100%" stopColor="#38bdf8" stopOpacity={0} />
          </linearGradient>
        </defs>
        <XAxis dataKey="date" tick={{ fill: "#8b98a5", fontSize: 11 }} tickFormatter={(d: string) => `${d.slice(8)}.${d.slice(5, 7)}`} minTickGap={40} axisLine={false} tickLine={false} />
        <YAxis domain={[min - pad, max + pad]} hide />
        <Tooltip
          contentStyle={{ background: "#141b23", border: "1px solid #233040", borderRadius: 8, fontSize: 12 }}
          labelStyle={{ color: "#8b98a5" }}
          formatter={(v) => [fmt(Number(v), currency), "Değer"]}
        />
        <Area type="monotone" dataKey="value" stroke="#38bdf8" strokeWidth={2} fill="url(#vg)" isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

/** Tema dağılımı halkası (§4.6). */
export function Donut({ data }: { data: { label: string; color: string; value: number }[] }) {
  const total = data.reduce((a, d) => a + d.value, 0);
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row">
      <div className="h-40 w-40 shrink-0">
        <ResponsiveContainer>
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="label" innerRadius="62%" outerRadius="100%" stroke="none" isAnimationActive={false}>
              {data.map((d) => (
                <Cell key={d.label} fill={d.color} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="w-full space-y-1 text-sm">
        {data.map((d) => (
          <li key={d.label} className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: d.color }} />
              {d.label}
            </span>
            <span className="num text-muted">%{new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 }).format((d.value / total) * 100)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Varlık sınıflarına göre yığılmış değer grafiği (§9.0). */
export function StackedChart({
  data,
  layers,
  currency,
}: {
  data: Record<string, number | string>[];
  layers: { key: string; label: string; color: string }[];
  currency: "USD" | "TRY";
}) {
  if (data.length < 2) return <p className="py-10 text-center text-sm text-muted">Grafik için en az iki günlük değer kaydı gerekiyor.</p>;
  const used = layers.filter((l) => data.some((d) => Number(d[l.key] ?? 0) > 0));
  return (
    <ResponsiveContainer width="100%" height={240}>
      <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
        <XAxis dataKey="date" tick={{ fill: "#8b98a5", fontSize: 11 }} tickFormatter={(d: string) => `${d.slice(8)}.${d.slice(5, 7)}`} minTickGap={40} axisLine={false} tickLine={false} />
        <YAxis hide />
        <Tooltip
          contentStyle={{ background: "#141b23", border: "1px solid #233040", borderRadius: 8, fontSize: 12 }}
          labelStyle={{ color: "#8b98a5" }}
          formatter={(v, name) => [fmt(Number(v), currency), used.find((l) => l.key === name)?.label ?? String(name)]}
        />
        {used.map((l) => (
          <Area key={l.key} type="monotone" dataKey={l.key} stackId="1" stroke={l.color} fill={l.color} fillOpacity={0.35} strokeWidth={1.5} isAnimationActive={false} />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  );
}
