"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts";
import { Icon, type IconName } from "@/components/nav-items";

const nf = (d = 0) => new Intl.NumberFormat("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d });
const usd = (v: number, d = 2, signed = false) => `${signed && v > 0 ? "+" : v < 0 ? "−" : ""}${nf(d).format(Math.abs(v))} $`;
const pct = (v: number | null, d = 2) => (v == null ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : ""}%${nf(d).format(Math.abs(v * 100))}`);
const tone = (v: number | null) => (v == null || v === 0 ? "" : v > 0 ? "text-up" : "text-down");
const qtyFmt = (v: number) => new Intl.NumberFormat("tr-TR", { maximumFractionDigits: v >= 100 ? 2 : 4 }).format(v);

export interface PosRow {
  ticker: string;
  pockets: string;
  qty: number;
  avgCost: number;
  price: number | null;
  value: number;
  today: number;
  todayPct: number | null;
  unrealized: number;
  unrealizedPct: number;
  weight: number;
}

type Col = { key: keyof PosRow; label: string; title?: string };
const COLS: Col[] = [
  { key: "ticker", label: "Hisse" },
  { key: "qty", label: "Adet" },
  { key: "avgCost", label: "Ort. maliyet" },
  { key: "price", label: "Fiyat" },
  { key: "value", label: "Değer" },
  { key: "today", label: "Günlük $", title: "Son seansın değişimi (dolar)" },
  { key: "todayPct", label: "Günlük %", title: "Son seansın değişimi (yüzde)" },
  { key: "unrealizedPct", label: "K/Z %" },
  { key: "unrealized", label: "K/Z $", title: "Açık pozisyon kâr/zararı" },
  { key: "weight", label: "Pay" },
];

/** Pozisyon tablosu: başlığa dokununca sıralar; sol kenar rengi kâr/zarar yönünü gösterir. */
export function PositionsTable({ rows, cash, total }: { rows: PosRow[]; cash: number; total: number }) {
  const [sort, setSort] = useState<{ key: keyof PosRow; dir: 1 | -1 }>({ key: "value", dir: -1 });
  const sorted = useMemo(() => {
    const r = [...rows];
    r.sort((a, b) => {
      const x = a[sort.key];
      const y = b[sort.key];
      if (typeof x === "string" || typeof y === "string") return String(x).localeCompare(String(y)) * sort.dir;
      return ((x ?? -Infinity) - (y ?? -Infinity)) * sort.dir;
    });
    return r;
  }, [rows, sort]);
  const click = (key: keyof PosRow) => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: key === "ticker" ? 1 : -1 }));

  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full min-w-[860px] text-sm">
        <thead className="bg-surface-2 text-muted">
          <tr>
            {COLS.map((c, i) => (
              <th key={c.key} title={c.title} className={`whitespace-nowrap px-3 py-2 text-xs font-normal uppercase tracking-wide ${i === 0 ? "text-left" : "text-right"}`}>
                <button onClick={() => click(c.key)} className={`hover:text-foreground ${sort.key === c.key ? "text-seafoam" : ""}`}>
                  {c.label}
                  {sort.key === c.key ? (sort.dir === 1 ? " ↑" : " ↓") : ""}
                </button>
              </th>
            ))}
            <th className="px-3 py-2" />
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={r.ticker} className="group border-t border-border hover:bg-surface-2/60">
              <td className={`border-l-[3px] px-3 py-2 ${r.unrealized > 0 ? "border-l-[var(--up)]" : r.unrealized < 0 ? "border-l-[var(--down)]" : "border-l-transparent"}`}>
                <Link href={`/porttech/${encodeURIComponent(r.ticker)}`} title={`${r.ticker} grafiği ve teknik göstergeleri`} className="font-bold hover:text-seafoam">
                  {r.ticker}
                </Link>
                <span className="ml-2 text-xs text-muted">{r.pockets}</span>
              </td>
              <Td gizle>{qtyFmt(r.qty)}</Td>
              <Td>{usd(r.avgCost)}</Td>
              <Td>{r.price == null ? "—" : usd(r.price)}</Td>
              <Td>{usd(r.value, 0)}</Td>
              <Td cls={tone(r.today)}>{usd(r.today, 0, true)}</Td>
              <Td cls={tone(r.todayPct)}>{pct(r.todayPct)}</Td>
              <Td cls={tone(r.unrealizedPct)}>{pct(r.unrealizedPct)}</Td>
              <Td cls={tone(r.unrealized)}>{usd(r.unrealized, 0, true)}</Td>
              <Td>{pct(r.weight, 1).replace("+", "")}</Td>
              <td className="whitespace-nowrap px-2 py-1 text-right">
                {/* Fareli ekranda yalnız satırın üstüne gelince görünür; dokunmatikte hep görünür */}
                <span className="inline-flex gap-0.5 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:hover)]:opacity-0">
                  <SatirDugme href={`/islem-ekle?tur=hisse&sembol=${r.ticker}`} icon="swap" title={`${r.ticker} al / sat`} />
                  <SatirDugme href={`/simulator?sembol=${r.ticker}`} icon="sliders" title="Dene: satsam / alsam riske etkisi ne olur?" />
                  <SatirDugme href={`/islemler?sembol=${r.ticker}`} icon="list" title={`${r.ticker} işlemleri`} />
                </span>
              </td>
            </tr>
          ))}
          <tr className="border-t border-border text-muted">
            <td className="border-l-[3px] border-l-transparent px-3 py-2">Nakit</td>
            <td colSpan={3} />
            <Td>{usd(cash, 0)}</Td>
            <td colSpan={4} />
            <Td>{total > 0 ? pct(cash / total, 1).replace("+", "") : "—"}</Td>
            <td />
          </tr>
        </tbody>
      </table>
    </div>
  );
}

const Td = ({ children, cls = "", gizle }: { children: React.ReactNode; cls?: string; gizle?: boolean }) => (
  <td data-gizle={gizle || undefined} className={`num whitespace-nowrap px-3 py-2 text-right ${cls}`}>
    {children}
  </td>
);

export interface AllocRow {
  label: string;
  color: string;
  value: number;
}

/** Dağılım kartı: Sektör / Cep / Tema arasında geçiş, halka + tablo. */
export function AllocationCard({ pockets, themes, sectors, cash }: { pockets: AllocRow[]; themes: AllocRow[]; sectors: AllocRow[]; cash: number }) {
  const [mode, setMode] = useState<"pocket" | "sector" | "theme">("sector");
  const rows = mode === "pocket" ? [...pockets, ...(cash > 0 ? [{ label: "Nakit", color: "#8a95ad", value: cash }] : [])] : mode === "sector" ? sectors : themes;
  const total = rows.reduce((a, r) => a + r.value, 0);
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-bold uppercase tracking-wide text-muted">Dağılım</h2>
        <div className="flex rounded-md border border-border text-xs">
          {(
            [
              ["sector", "Sektör"],
              ["pocket", "Cep"],
              ["theme", "Tema"],
            ] as const
          ).map(([k, l]) => (
            <button key={k} onClick={() => setMode(k)} className={`px-2.5 py-1 ${mode === k ? "bg-accent text-accent-fg" : "text-muted hover:text-foreground"}`}>
              {l}
            </button>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-4">
        <div className="relative h-32 w-32 shrink-0">
          <ResponsiveContainer>
            <PieChart>
              <Pie data={rows} dataKey="value" nameKey="label" innerRadius="68%" outerRadius="100%" stroke="none" isAnimationActive={false}>
                {rows.map((r) => (
                  <Cell key={r.label} fill={r.color} />
                ))}
              </Pie>
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-[10px] uppercase text-muted">Toplam</span>
            <span className="num text-sm font-bold">{total >= 1000 ? `${nf(0).format(total / 1000)} bin $` : usd(total, 0)}</span>
          </div>
        </div>
        <table className="w-full text-sm">
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-b border-border/60 last:border-0">
                <td className="py-1.5 pr-2">
                  <span className="mr-2 inline-block h-2.5 w-2.5 rounded-full align-middle" style={{ background: r.color }} />
                  {r.label}
                </td>
                <td className="num py-1.5 text-right text-muted">{usd(r.value, 0)}</td>
                <td className="num w-16 py-1.5 text-right">{total > 0 ? `%${nf(1).format((r.value / total) * 100)}` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const SatirDugme = ({ href, icon, title }: { href: string; icon: IconName; title: string }) => (
  <Link href={href} title={title} aria-label={title} className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-foreground">
    <Icon name={icon} className="h-4 w-4" />
  </Link>
);
