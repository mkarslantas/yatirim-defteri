"use client";

import { useEffect, useMemo, useState } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

/** Günlük değer noktası. f: dış para akışı (yatırma − çekme), o: "zaten vardı" eklenen değer. */
export interface PerfPoint {
  date: string;
  value: number;
  f?: number;
  o?: number;
  /** Bugünün canlı değeri (kapanış kaydı değil) */
  live?: boolean;
  /** Varlık sınıfı değerleri (anahtar: series[].key) */
  parts?: Record<string, number>;
}

/** Ayrı çizgisi çizilen seri (ör. varlık sınıfı). */
export interface PerfSeries {
  key: string;
  label: string;
  color: string;
}

type RangeKey = "1H" | "AB" | "1A" | "3A" | "YB" | "1Y" | "ALL" | "CUSTOM";
const RANGES: { key: RangeKey; label: string; title: string }[] = [
  { key: "1H", label: "1H", title: "Son 1 hafta" },
  { key: "AB", label: "AB", title: "Ay başından" },
  { key: "1A", label: "1A", title: "Son 1 ay" },
  { key: "3A", label: "3A", title: "Son 3 ay" },
  { key: "YB", label: "YB", title: "Yıl başından" },
  { key: "1Y", label: "1Y", title: "Son 1 yıl" },
  { key: "ALL", label: "Tümü", title: "Kayıttan beri" },
  { key: "CUSTOM", label: "Tarih", title: "Tarih aralığı seç" },
];

const iso = (d: Date) => d.toISOString().slice(0, 10);
function shift(end: string, days = 0, months = 0, years = 0) {
  const d = new Date(`${end}T12:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() - years, d.getUTCMonth() - months, d.getUTCDate() - days);
  return iso(d);
}
/** Dönemin ilk günü (bu günden önceki son kapanış baz alınır). */
function rangeStart(key: RangeKey, end: string, first: string): string {
  switch (key) {
    case "1H":
      return shift(end, 6);
    case "AB":
      return `${end.slice(0, 7)}-01`;
    case "1A":
      return shift(end, 0, 1);
    case "3A":
      return shift(end, 0, 3);
    case "YB":
      return `${end.slice(0, 4)}-01-01`;
    case "1Y":
      return shift(end, 0, 0, 1);
    default:
      return first;
  }
}

const nf = (digits = 0) => new Intl.NumberFormat("tr-TR", { maximumFractionDigits: digits, minimumFractionDigits: digits });
const money = (v: number, ccy: "USD" | "TRY", signed = false) => `${signed && v > 0 ? "+" : v < 0 ? "−" : ""}${nf(0).format(Math.abs(v))} ${ccy === "USD" ? "$" : "₺"}`;
const pct = (v: number, signed = true) => `${signed && v > 0 ? "+" : v < 0 ? "−" : ""}%${nf(2).format(Math.abs(v * 100))}`;
const longDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("tr-TR", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const compact = (v: number, ccy: "USD" | "TRY") => {
  const a = Math.abs(v);
  // "B" İngilizcede milyar diye okunur; Türkçe "bin". Birim, uygulamanın geri kalanı gibi sonda.
  const s = a >= 1e6 ? `${nf(a >= 1e7 ? 0 : 1).format(v / 1e6)}M` : a >= 1e3 ? `${nf(0).format(v / 1e3)} bin` : nf(0).format(v);
  return `${s} ${ccy === "USD" ? "$" : "₺"}`;
};

const STORE = "perf-range";

/**
 * Değer / performans grafiği: hazır aralıklar ya da tarih seçimi; seçilen dönemin kâr/zararı
 * para yatırma ve "zaten vardı" eklemeleri ayıklanarak hesaplanır (dönem kartlarıyla aynı formül).
 */
export function PerformanceChart({
  data,
  currency,
  title,
  series = [],
  showNow = true,
}: {
  data: PerfPoint[];
  currency: "USD" | "TRY";
  title: string;
  series?: PerfSeries[];
  /** "Şimdi" kutusu; sayfa toplamı zaten büyük gösteriyorsa kapatılır */
  showNow?: boolean;
}) {
  const first = data[0]?.date ?? "";
  const last = data[data.length - 1]?.date ?? "";
  const [range, setRange] = useState<RangeKey>("YB");
  const [from, setFrom] = useState(first);
  const [to, setTo] = useState(last);

  // Gizlenen çizgiler (lejanttan dokunarak)
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const toggle = (k: string) =>
    setHidden((h) => {
      const n = new Set(h);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      try {
        localStorage.setItem(`${STORE}-gizli`, JSON.stringify([...n]));
      } catch {
        /* depolama yok */
      }
      return n;
    });

  useEffect(() => {
    try {
      const h = JSON.parse(localStorage.getItem(`${STORE}-gizli`) ?? "[]");
      if (Array.isArray(h)) setHidden(new Set(h.map(String)));
    } catch {
      /* depolama yok */
    }
    try {
      const saved = localStorage.getItem(STORE) as RangeKey | null;
      if (saved && RANGES.some((r) => r.key === saved) && saved !== "CUSTOM") setRange(saved);
    } catch {
      /* depolama yok */
    }
  }, []);
  const pick = (k: RangeKey) => {
    setRange(k);
    if (k === "CUSTOM") {
      setFrom((f) => f || shift(last, 0, 3));
      setTo((t) => t || last);
    }
    try {
      if (k !== "CUSTOM") localStorage.setItem(STORE, k);
    } catch {
      /* depolama yok */
    }
  };

  const view = useMemo(() => {
    if (data.length < 2) return null;
    const end = range === "CUSTOM" ? (to && to < last ? to : last) : last;
    const startDay = range === "CUSTOM" ? from || first : rangeStart(range, end, first);
    const upto = data.filter((p) => p.date <= end);
    if (upto.length < 2) return null;
    // Baz: dönem başından önceki son kapanış (yoksa ilk kayıt)
    let b = 0;
    for (let i = 0; i < upto.length; i++) if (upto[i].date < startDay) b = i;
    const pts = upto.slice(b);
    if (pts.length < 2) return null;
    const vStart = pts[0].value;
    const vEnd = pts[pts.length - 1].value;
    const after = pts.slice(1);
    const flow = after.reduce((a, p) => a + (p.f ?? 0), 0);
    const opening = after.reduce((a, p) => a + (p.o ?? 0), 0);
    const profit = vEnd - vStart - flow - opening;
    const base = vStart + Math.max(0, flow) + opening;
    let ath = data[0];
    for (const p of data) if (p.date <= end && p.value >= ath.value) ath = p;
    // Dönemde değeri olan varlık sınıfları (en az bir gün sıfırdan büyük)
    const lines = series.filter((c) => pts.some((p) => (p.parts?.[c.key] ?? 0) > 0));
    const shownLines = lines.filter((c) => !hidden.has(c.key));
    // Birden çok sınıf varsa alanlar üst üste yığılır: en üst kenar toplamı verir, eksen 0'dan başlar
    const stacked = lines.length > 1;
    const values = [
      ...(hidden.has("value") ? [] : pts.map((p) => p.value)),
      ...(stacked
        ? pts.map((p) => shownLines.reduce((t, c) => t + Math.max(0, p.parts?.[c.key] ?? 0), 0))
        : shownLines.flatMap((c) => pts.map((p) => p.parts?.[c.key] ?? 0))),
    ];
    if (!values.length) values.push(...pts.map((p) => p.value));
    const lo = stacked ? 0 : Math.min(...values);
    const hi = Math.max(...values, ...(ath.value <= Math.max(...values) * 1.08 ? [ath.value] : []));
    const pad = (hi - lo) * 0.08 || hi * 0.01;
    const spanDays = (Date.parse(pts[pts.length - 1].date) - Date.parse(pts[0].date)) / 86_400_000;
    // Grafiğin okuyacağı düz satırlar: sınıf değerleri p_<anahtar> alanlarında
    const rows = pts.map((p) => ({ ...p, ...Object.fromEntries(lines.map((c) => [`p_${c.key}`, p.parts?.[c.key] ?? 0])) }));
    return { stacked, pts, rows, lines, vStart, vEnd, flow, opening, profit, pct: base > 0 ? profit / base : 0, ath, domain: [Math.max(0, lo - pad), hi + pad] as [number, number], spanDays };
  }, [data, range, from, to, first, last, series, hidden]);

  const up = (view?.profit ?? 0) >= 0;
  // Sınıf çizgileri varken toplam nötr renkte (fon yeşiliyle karışmasın); tek çizgide kâr/zarar rengi
  const color = (view?.lines.length ?? 0) > 1 ? "var(--foreground)" : up ? "var(--up)" : "var(--down)";
  const tick = (d: string) => {
    const dt = new Date(`${d}T12:00:00Z`);
    if ((view?.spanDays ?? 0) <= 200) return dt.toLocaleDateString("tr-TR", { day: "numeric", month: "short", timeZone: "UTC" });
    return dt.toLocaleDateString("tr-TR", { month: "short", year: "2-digit", timeZone: "UTC" });
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-medium">{title}</h2>
        <div className="flex w-full max-w-full overflow-x-auto rounded-md border border-border text-xs sm:w-auto" role="tablist" aria-label="Dönem">
          {RANGES.map((r) => (
            <button
              key={r.key}
              role="tab"
              aria-selected={range === r.key}
              title={r.title}
              onClick={() => pick(r.key)}
              className={`num min-h-10 flex-1 shrink-0 px-2.5 py-1.5 sm:min-h-0 sm:flex-none ${range === r.key ? "bg-accent text-accent-fg" : "text-muted hover:text-foreground"}`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {range === "CUSTOM" && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <input type="date" value={from} min={first} max={to || last} onChange={(e) => setFrom(e.target.value)} className="rounded-md border border-border bg-background px-2 py-1" aria-label="Başlangıç" />
          <span className="text-muted">→</span>
          <input type="date" value={to} min={from || first} max={last} onChange={(e) => setTo(e.target.value)} className="rounded-md border border-border bg-background px-2 py-1" aria-label="Bitiş" />
        </div>
      )}

      {!view ? (
        <p className="py-10 text-center text-sm text-muted">Bu aralık için en az iki günlük değer kaydı gerekiyor.</p>
      ) : (
        <>
          <div className={`grid grid-cols-2 gap-px overflow-hidden rounded-md border border-border bg-border text-sm ${showNow ? "sm:grid-cols-4" : "sm:grid-cols-3"}`}>
            {showNow && <Stat label="Şimdi" value={money(view.vEnd, currency)} sub={`${longDate(view.pts[view.pts.length - 1].date)}${view.pts[view.pts.length - 1].live ? " · canlı" : ""}`} />}
            <Stat label="Dönem başı" value={money(view.vStart, currency)} sub={longDate(view.pts[0].date)} />
            <Stat
              className={showNow ? "" : "order-last col-span-2 sm:order-none sm:col-span-1"}
              label="Kâr / zarar"
              value={money(view.profit, currency, true)}
              tone={up ? "text-up" : "text-down"}
              sub={
                <>
                  <span className={up ? "text-up" : "text-down"}>{pct(view.pct)}</span>
                  {/* Para yatırma ve önceden var olup sonradan kaydedilenler tek kalemde: ikisi de kâr değildir */}
                  {Math.abs(view.flow + view.opening) >= 1 && (
                    <span>
                      {" "}
                      · {view.flow + view.opening > 0 ? "dışarıdan eklenen" : "çekilen"} {money(Math.abs(view.flow + view.opening), currency)}{" "}
                      {view.flow + view.opening > 0 ? "kâra" : "zarara"} sayılmadı
                    </span>
                  )}
                </>
              }
            />
            <Stat
              label="Zirveden uzaklık"
              value={view.vEnd >= view.ath.value ? "Zirvede" : pct(view.vEnd / view.ath.value - 1)}
              tone={view.vEnd >= view.ath.value ? "text-up" : "text-down"}
              sub={`Zirve ${money(view.ath.value, currency)} · ${longDate(view.ath.date)}`}
            />
          </div>

          <ResponsiveContainer width="100%" height={260}>
            <ComposedChart data={view.rows} margin={{ top: 10, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="0" />
              <XAxis dataKey="date" tickFormatter={tick} minTickGap={36} axisLine={false} tickLine={false} tick={{ fill: "var(--muted)", fontSize: 11 }} />
              <YAxis domain={view.domain} tickFormatter={(v: number) => compact(v, currency)} width={58} axisLine={false} tickLine={false} tick={{ fill: "var(--muted)", fontSize: 11 }} />
              {view.ath.value <= view.domain[1] && view.ath.value >= view.domain[0] && (
                <ReferenceLine y={view.ath.value} stroke="#f5b14c" strokeDasharray="5 4" strokeOpacity={0.8} label={{ value: "Zirve", position: "insideTopLeft", fill: "#f5b14c", fontSize: 11 }} />
              )}
              {view.vStart > 0 && <ReferenceLine y={view.vStart} stroke="var(--muted)" strokeDasharray="3 4" strokeOpacity={0.7} label={{ value: "baz", position: "insideTopRight", fill: "var(--muted)", fontSize: 11 }} />}
              <Tooltip
                cursor={{ stroke: "var(--muted)", strokeWidth: 1 }}
                content={({ active, payload }) => {
                  const p = active && payload?.[0]?.payload ? (payload[0].payload as PerfPoint) : null;
                  if (!p) return null;
                  const ch = p.value / view.vStart - 1;
                  return (
                    <div className="rounded-md border border-border bg-surface-2 px-3 py-2 text-xs shadow-lg">
                      <div className="text-muted">
                        {longDate(p.date)}
                        {p.live ? " · canlı" : ""}
                      </div>
                      <div className="num text-sm font-bold">{money(p.value, currency)}</div>
                      {view.vStart > 0 && <div className={`num ${ch >= 0 ? "text-up" : "text-down"}`}>{pct(ch)} başa göre</div>}
                      {view.lines.length > 1 && (
                        <ul className="num mt-1.5 space-y-0.5 border-t border-border pt-1.5">
                          {view.lines
                            .filter((c) => (p.parts?.[c.key] ?? 0) > 0)
                            .map((c) => (
                              <li key={c.key} className="flex justify-between gap-4">
                                <span style={{ color: c.color }}>{c.label}</span>
                                <span>{money(p.parts![c.key], currency)}</span>
                              </li>
                            ))}
                        </ul>
                      )}
                    </div>
                  );
                }}
              />
              {view.lines
                .filter((c) => !hidden.has(c.key))
                .map((c) =>
                  view.stacked ? (
                    <Area key={c.key} type="monotone" stackId="s" dataKey={`p_${c.key}`} stroke={c.color} strokeWidth={1} fill={c.color} fillOpacity={0.35} activeDot={false} isAnimationActive={false} />
                  ) : (
                    <Line key={c.key} type="monotone" dataKey={`p_${c.key}`} stroke={c.color} strokeWidth={1.5} strokeOpacity={0.9} dot={false} activeDot={false} isAnimationActive={false} />
                  ),
                )}
              {!hidden.has("value") && (
                <Line type="monotone" dataKey="value" stroke={color} strokeWidth={2.5} dot={false} activeDot={{ r: 4, fill: color, stroke: "var(--background)" }} isAnimationActive={false} />
              )}
            </ComposedChart>
          </ResponsiveContainer>
          {view.lines.length > 1 && (
            <div className="flex flex-wrap gap-1.5 text-xs" aria-label="Çizgiler">
              {[{ key: "value", label: "Toplam", color }, ...view.lines].map((c) => {
                const off = hidden.has(c.key);
                return (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => toggle(c.key)}
                    aria-pressed={!off}
                    className={`flex min-h-9 items-center gap-1.5 rounded-full border px-3 py-1 sm:min-h-0 ${off ? "border-border text-muted opacity-60" : "border-border text-foreground"}`}
                  >
                    <span className={`inline-block w-3 rounded ${c.key !== "value" && view.stacked ? "h-2.5" : "h-0.5"}`} style={{ background: c.color, opacity: off ? 0.4 : 1 }} />
                    {c.label}
                  </button>
                );
              })}
            </div>
          )}
          <p className="text-[11px] text-muted">{view.stacked ? "Alanlar üst üste toplamı verir. " : ""}Kâr/zarar, dönemde dışarıdan eklenen para (yatırılan para ve sonradan kaydedilen eski birikimler) çıkarılarak hesaplanır.</p>
        </>
      )}
    </div>
  );
}

function Stat({ label, value, sub, tone = "", className = "" }: { label: string; value: string; sub?: React.ReactNode; tone?: string; className?: string }) {
  return (
    <div className={`min-w-0 bg-surface-2 px-3 py-2 ${className}`}>
      <div className="text-[11px] uppercase tracking-wide text-muted">{label}</div>
      <div className={`num font-semibold ${tone}`}>{value}</div>
      {sub && <div className="text-[11px] leading-snug text-muted">{sub}</div>}
    </div>
  );
}
