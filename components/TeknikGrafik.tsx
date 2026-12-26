"use client";

import { useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ChartPoint } from "@/lib/porttech";

const nf = (d: number) => new Intl.NumberFormat("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d });
const usd = (v: number) => `${nf(2).format(v)} $`;
const gun = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00Z`).toLocaleDateString("tr-TR", { ...o, timeZone: "UTC" });

const ARALIK = [
  { key: "6A", months: 6 },
  { key: "1Y", months: 12 },
  { key: "3Y", months: 36 },
] as const;

const CIZGI = [
  { key: "close", label: "Kapanış", color: "var(--foreground)", width: 2 },
  { key: "sma50", label: "50 gün ort.", color: "var(--seafoam)", width: 2 },
  { key: "sma200", label: "200 gün ort.", color: "var(--amber)", width: 2 },
  { key: "stop", label: "İz süren stop", color: "var(--down)", width: 1.5, dash: "4 3" },
] as const;
type Key = (typeof CIZGI)[number]["key"];

const tip = { contentStyle: { background: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }, itemStyle: { color: "var(--foreground)", padding: 0 } };
const tick = { fill: "var(--muted)", fontSize: 11 };

/** Fiyat + ortalamalar + iz süren stop; altında aynı zaman ekseninde RSI ve MACD (ayrı ölçek, ayrı grafik). */
export function TeknikGrafik({ points, cost }: { points: ChartPoint[]; cost: number | null }) {
  const [aralik, setAralik] = useState<(typeof ARALIK)[number]["key"]>("1Y");
  const [gizli, setGizli] = useState<Set<Key>>(new Set());
  const rows = useMemo(() => {
    const d = new Date(`${points[points.length - 1].date}T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - ARALIK.find((a) => a.key === aralik)!.months);
    const from = d.toISOString().slice(0, 10);
    return points.filter((p) => p.date >= from);
  }, [points, aralik]);
  const lines = CIZGI.filter((c) => rows.some((r) => r[c.key] != null));
  const shown = lines.filter((c) => !gizli.has(c.key));
  const vals = rows.flatMap((r) => shown.map((c) => r[c.key]).filter((v): v is number => v != null));
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  // Maliyet çok uzaktaysa grafiği ezmesin: yalnız görünen aralığın yakınındaysa çizilir
  const showCost = cost != null && vals.length > 0 && cost > lo - (hi - lo) * 0.3 && cost < hi + (hi - lo) * 0.3;
  const all = showCost ? [lo, hi, cost] : [lo, hi];
  const pad = (hi - lo) * 0.05 || hi * 0.02;
  const domain: [number, number] = vals.length ? [Math.max(0, Math.min(...all) - pad), Math.max(...all) + pad] : [0, 1];

  const x = (hide: boolean) => (
    <XAxis
      dataKey="date"
      hide={hide}
      tick={tick}
      minTickGap={44}
      axisLine={false}
      tickLine={false}
      tickFormatter={(d: string) => gun(d, aralik === "3Y" ? { month: "short", year: "2-digit" } : { day: "numeric", month: "short" })}
    />
  );
  const grid = <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />;
  const label = (d: unknown) => gun(String(d), { day: "numeric", month: "long", year: "numeric" });

  return (
    <section className="space-y-4 rounded-xl border border-border bg-surface p-4" data-acik>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2>Fiyat ve göstergeler</h2>
        <div className="flex rounded-md border border-border text-xs">
          {ARALIK.map((a) => (
            <button
              key={a.key}
              aria-pressed={aralik === a.key}
              onClick={() => setAralik(a.key)}
              className={`min-h-9 px-3 py-1 sm:min-h-0 ${aralik === a.key ? "rounded bg-accent font-semibold text-accent-fg" : "text-muted hover:text-foreground"}`}
            >
              {a.key === "6A" ? "6 ay" : a.key === "1Y" ? "1 yıl" : "3 yıl"}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {lines.map((c) => (
          <button
            key={c.key}
            aria-pressed={!gizli.has(c.key)}
            title={gizli.has(c.key) ? "Grafikte göster" : "Grafikte gizle"}
            onClick={() =>
              setGizli((s) => {
                const n = new Set(s);
                if (!n.delete(c.key) && shown.length > 1) n.add(c.key);
                return n;
              })
            }
            className={`inline-flex min-h-8 items-center gap-1.5 sm:min-h-0 ${gizli.has(c.key) ? "opacity-40" : ""}`}
          >
            <span aria-hidden className={`inline-block w-4 border-t-2 ${"dash" in c ? "border-dashed" : ""}`} style={{ borderColor: c.color }} />
            {c.label}
          </button>
        ))}
        {showCost && (
          <span className="inline-flex min-h-8 items-center gap-1.5 sm:min-h-0">
            <span aria-hidden className="inline-block w-4 border-t-2 border-dotted border-accent" />
            Ortalama maliyetin
          </span>
        )}
      </div>

      <div className="h-72 sm:h-80">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} syncId="teknik" margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
            {grid}
            {x(false)}
            <YAxis domain={domain} width={52} tick={tick} axisLine={false} tickLine={false} tickFormatter={(v: number) => nf(hi < 10 ? 1 : 0).format(v)} />
            <Tooltip {...tip} labelFormatter={label} formatter={(v, name) => [usd(Number(v)), CIZGI.find((c) => c.key === name)?.label ?? String(name)]} />
            {showCost && <ReferenceLine y={cost} stroke="var(--accent)" strokeDasharray="1 4" strokeWidth={2} strokeLinecap="round" />}
            {shown.map((c) => (
              <Line key={c.key} dataKey={c.key} stroke={c.color} strokeWidth={c.width} strokeDasharray={"dash" in c ? c.dash : undefined} dot={false} isAnimationActive={false} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <h3 className="text-sm font-semibold">RSI (14)</h3>
          <p className="text-xs text-muted">Hız ölçer. 70 üstü çok hızlı yükselmiş, 30 altı çok hızlı düşmüş demektir.</p>
          <div className="mt-2 h-36">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={rows} syncId="teknik" margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                {x(false)}
                <YAxis domain={[0, 100]} ticks={[30, 50, 70]} width={52} tick={tick} axisLine={false} tickLine={false} />
                <ReferenceArea y1={30} y2={70} fill="var(--muted)" fillOpacity={0.08} />
                <ReferenceLine y={70} stroke="var(--border)" />
                <ReferenceLine y={30} stroke="var(--border)" />
                <Tooltip {...tip} labelFormatter={label} formatter={(v) => [nf(0).format(Number(v)), "RSI"]} />
                <Line dataKey="rsi" stroke="var(--seafoam)" strokeWidth={2} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div>
          <h3 className="text-sm font-semibold">MACD (12, 26, 9)</h3>
          <p className="text-xs text-muted">
            <span aria-hidden className="mr-1 inline-block w-3 border-t-2 border-seafoam align-middle" />
            MACD, <span aria-hidden className="mr-1 inline-block w-3 border-t-2 border-amber align-middle" />
            sinyal. MACD sinyalin üstündeyse kısa vadeli ivme artıyor.
          </p>
          <div className="mt-2 h-36">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={rows} syncId="teknik" margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                {x(false)}
                <YAxis width={52} tick={tick} axisLine={false} tickLine={false} tickCount={4} tickFormatter={(v: number) => nf(1).format(v)} />
                <ReferenceLine y={0} stroke="var(--muted)" strokeOpacity={0.5} />
                <Tooltip {...tip} labelFormatter={label} formatter={(v, name) => [nf(2).format(Number(v)), name === "macd" ? "MACD" : "Sinyal"]} />
                <Line dataKey="macd" stroke="var(--seafoam)" strokeWidth={2} dot={false} isAnimationActive={false} />
                <Line dataKey="signal" stroke="var(--amber)" strokeWidth={2} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </section>
  );
}
