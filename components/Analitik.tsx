"use client";

import { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Analytics } from "@/lib/analytics";
import { LINES, type LineKey } from "@/lib/analytics-lines";

const AY = [
  "Oca",
  "Şub",
  "Mar",
  "Nis",
  "May",
  "Haz",
  "Tem",
  "Ağu",
  "Eyl",
  "Eki",
  "Kas",
  "Ara",
];
const ayAdi = (m: string) =>
  `${AY[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;
const gun = (d: string) =>
  `${Number(d.slice(8, 10))} ${AY[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
const nf = (d: number) =>
  new Intl.NumberFormat("tr-TR", {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });
const yuzde = (v: number | null | undefined, d = 1) =>
  v == null
    ? "—"
    : `${v > 0 ? "+" : v < 0 ? "−" : ""}%${nf(d).format(Math.abs(v * 100))}`;
const renk = (v: number | null | undefined) =>
  v == null || Math.abs(v) < 0.00005
    ? "text-muted"
    : v > 0
      ? "text-up"
      : "text-down";

type Aralik = "YB" | "1Y" | "ALL";

export function Analitik({ a, own }: { a: Analytics; own: LineKey }) {
  const first = a.levels[0]?.date ?? "";
  const last = a.levels[a.levels.length - 1]?.date ?? "";
  const ybVar = first < `${a.year}-01-01`;
  // "Son 1 yıl" yalnız kayıt bir yıldan eskiyse anlamlı (yoksa "Kayıttan beri" ile aynı)
  const yilVar = first < `${Number(last.slice(0, 4)) - 1}${last.slice(4)}`;
  const [aralik, setAralik] = useState<Aralik>(ybVar ? "YB" : "ALL");
  const [gizli, setGizli] = useState<Set<LineKey>>(new Set());

  const { rows, son } = useMemo(() => {
    const start =
      aralik === "YB"
        ? `${a.year}-01-01`
        : aralik === "1Y"
          ? `${Number(last.slice(0, 4)) - 1}${last.slice(4)}`
          : first;
    // Baz: aralığın ilk gününden önceki son gün (yoksa ilk gün)
    let b = 0;
    for (let i = 0; i < a.levels.length; i++)
      if (a.levels[i].date < start) b = i;
    const win = a.levels.slice(b);
    const base: Partial<Record<LineKey, number>> = {};
    const rows = win.map((r) => {
      const o: Record<string, number | string | null> = { date: r.date };
      for (const { key } of LINES) {
        const v = r[key];
        if (v == null) {
          o[key] = null;
          continue;
        }
        base[key] ??= v;
        o[key] = v / base[key]! - 1;
      }
      return o;
    });
    const son = rows[rows.length - 1] ?? {};
    return { rows, son: son as Record<LineKey, number | null> };
  }, [a, aralik, first, last]);

  const aylar = a.months.slice(-12);
  const ddMin = Math.min(-0.01, ...a.drawdown.map((d) => d.dd));

  return (
    <div className="space-y-4">
      {/* Karşılaştırma grafiği */}
      <section className="rounded-xl border border-border bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2>Diğer yatırım araçlarıyla karşılaştırma</h2>
          {(ybVar || yilVar) && (
            <div className="flex rounded-md border border-border text-xs">
              {(["YB", "1Y", "ALL"] as const)
                .filter((k) => (k !== "YB" || ybVar) && (k !== "1Y" || yilVar))
                .map((k) => (
                  <button
                    key={k}
                    onClick={() => setAralik(k)}
                    className={`px-2.5 py-1 ${aralik === k ? "rounded bg-accent font-semibold text-accent-fg" : "text-muted hover:text-foreground"}`}
                  >
                    {k === "YB"
                      ? "Yıl başından"
                      : k === "1Y"
                        ? "Son 1 yıl"
                        : "Kayıttan beri"}
                  </button>
                ))}
            </div>
          )}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
          {LINES.map((l) => {
            const off = gizli.has(l.key);
            return (
              <button
                key={l.key}
                onClick={() =>
                  setGizli((s) =>
                    s.has(l.key)
                      ? new Set([...s].filter((x) => x !== l.key))
                      : new Set([...s, l.key]),
                  )
                }
                title={off ? "Grafikte göster" : "Grafikte gizle"}
                className={`rounded-lg border border-border bg-surface-2/50 px-3 py-2 text-left transition-opacity ${off ? "opacity-40" : ""} ${l.key === own ? "ring-1 ring-accent/50" : ""}`}
              >
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-muted">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ background: l.color }}
                  />
                  {l.label}
                </div>
                <div
                  className={`num mt-0.5 text-lg font-bold ${renk(son[l.key])}`}
                >
                  {yuzde(son[l.key], 2)}
                </div>
              </button>
            );
          })}
        </div>
        <div className="mt-3 h-72">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={rows}
              margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
            >
              <CartesianGrid
                stroke="var(--border)"
                strokeDasharray="3 3"
                vertical={false}
              />
              <XAxis
                dataKey="date"
                tickFormatter={(d: string) =>
                  `${Number(d.slice(8, 10))} ${AY[Number(d.slice(5, 7)) - 1]}`
                }
                tick={{ fill: "var(--muted)", fontSize: 11 }}
                minTickGap={40}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tickFormatter={(v: number) => yuzde(v, 0)}
                tick={{ fill: "var(--muted)", fontSize: 11 }}
                width={52}
                axisLine={false}
                tickLine={false}
              />
              <ReferenceLine y={0} stroke="var(--muted)" strokeOpacity={0.5} />
              <Tooltip
                contentStyle={{
                  background: "var(--surface-2)",
                  border: "1px solid var(--border)",
                  borderRadius: 8,
                  fontSize: 12,
                }}
                labelFormatter={(d) => gun(String(d))}
                formatter={(v, name) => [
                  yuzde(v as number, 2),
                  LINES.find((l) => l.key === name)?.label ?? String(name),
                ]}
              />
              {LINES.filter((l) => !gizli.has(l.key)).map((l) => (
                <Line
                  key={l.key}
                  dataKey={l.key}
                  stroke={l.color}
                  strokeWidth={l.key === own ? 2.5 : 1.5}
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
        <p className="mt-2 text-xs text-muted">
          Portföy getirisi para giriş ve çıkışlarından arındırılmıştır (eklenen
          para kâr sayılmaz). Dolar ve gram altın TL karşılığının, S&P 500 ve
          Nasdaq-100 dolar değerinin değişimidir. Kutulara dokunarak çizgileri
          gizleyip açabilirsin.
        </p>
      </section>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        {/* Aylık getiriler */}
        <section className="min-w-0 rounded-xl border border-border bg-surface p-4">
          <h2>Aylık getiriler</h2>
          <p className="mt-0.5 text-xs text-muted">
            Her hücre o ayın getirisi; son sütun {a.year} yıl başından bugüne. O
            ayın en iyisi kalın.
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-[11px] font-bold uppercase tracking-wide text-muted">
                  <th className="py-1.5 pr-3 text-left font-bold" />
                  {aylar.map((m) => (
                    <th
                      key={m.month}
                      className="whitespace-nowrap px-2 py-1.5 text-right font-bold"
                      title={
                        m.partial
                          ? "Kayıt bu ayın ortasında başladı"
                          : undefined
                      }
                    >
                      {ayAdi(m.month)}
                      {m.partial ? "*" : ""}
                    </th>
                  ))}
                  <th className="whitespace-nowrap border-l border-border px-2 py-1.5 text-right font-bold">
                    {a.year}
                  </th>
                </tr>
              </thead>
              <tbody>
                {LINES.map((l) => (
                  <tr
                    key={l.key}
                    className={`border-t border-border ${l.key === own ? "bg-accent/5" : ""}`}
                  >
                    <td className="whitespace-nowrap py-1.5 pr-3">
                      <span
                        className="mr-1.5 inline-block h-2 w-2 rounded-full"
                        style={{ background: l.color }}
                      />
                      <span className={l.key === own ? "font-semibold" : ""}>
                        {l.label}
                      </span>
                    </td>
                    {aylar.map((m) => {
                      const v = m.values[l.key];
                      const best =
                        v != null &&
                        LINES.every((x) => (m.values[x.key] ?? -Infinity) <= v);
                      return (
                        <td
                          key={m.month}
                          className={`num whitespace-nowrap px-2 py-1.5 text-right ${renk(v)} ${best ? "font-bold" : ""}`}
                        >
                          {yuzde(v)}
                        </td>
                      );
                    })}
                    <td
                      className={`num whitespace-nowrap border-l border-border px-2 py-1.5 text-right font-semibold ${renk(a.ytd[l.key])}`}
                    >
                      {yuzde(a.ytd[l.key])}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Zirveden düşüş */}
        <section className="min-w-0 rounded-xl border border-border bg-surface p-4">
          <h2>Zirveden düşüş</h2>
          <div className="mt-2 grid grid-cols-2 gap-3">
            <div>
              <div className="etiket">Şu an</div>
              <div
                className={`num text-2xl font-bold ${a.current && a.current.dd < -0.0005 ? "text-down" : "text-up"}`}
              >
                {a.current && a.current.dd < -0.0005
                  ? yuzde(a.current.dd, 2)
                  : "Zirvede"}
              </div>
              {a.current && (
                <div className="text-xs text-muted">
                  Zirve {gun(a.current.peakDate)}
                </div>
              )}
            </div>
            <div>
              <div className="etiket">En derin</div>
              <div className="num text-2xl font-bold text-down">
                {a.deepest ? yuzde(a.deepest.dd, 2) : "—"}
              </div>
              {a.deepest && (
                <div className="text-xs text-muted">
                  {gun(a.deepest.peak)} → {gun(a.deepest.trough)}
                </div>
              )}
            </div>
          </div>
          <div className="mt-3 h-40">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={a.drawdown}
                margin={{ top: 4, right: 4, bottom: 0, left: 0 }}
              >
                <XAxis
                  dataKey="date"
                  tickFormatter={(d: string) =>
                    `${Number(d.slice(8, 10))} ${AY[Number(d.slice(5, 7)) - 1]}`
                  }
                  tick={{ fill: "var(--muted)", fontSize: 11 }}
                  minTickGap={40}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  domain={[ddMin, 0]}
                  tickFormatter={(v: number) => yuzde(v, ddMin > -0.05 ? 1 : 0)}
                  tick={{ fill: "var(--muted)", fontSize: 11 }}
                  width={52}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    background: "var(--surface-2)",
                    border: "1px solid var(--border)",
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                  labelFormatter={(d) => gun(String(d))}
                  formatter={(v) => [yuzde(v as number, 2), "Zirveden"]}
                />
                <Area
                  dataKey="dd"
                  stroke="var(--down)"
                  fill="var(--down)"
                  fillOpacity={0.2}
                  strokeWidth={1.5}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-2 text-xs text-muted">
            Para giriş ve çıkışlarından arındırılmış portföy getirisinin en
            yüksek noktasından uzaklığı ({own === "pUSD" ? "$" : "₺"}).
          </p>
        </section>
      </div>
    </div>
  );
}
