"use client";

import Link from "next/link";
import { useState } from "react";

export interface RuleRow {
  key: string;
  group: string;
  label: string;
  unit: "pct" | "num";
  min: number;
  max: number;
  step: number;
  def: number;
  value: number | null;
  actual: string | null;
  violated: boolean;
}

const fmt = (v: number, unit: "pct" | "num") =>
  unit === "pct" ? `%${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(v * 100)}` : new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);

/** Kaydırıcılar: her biri "Kural yok" ile başlar; açılınca değer görünür (§9.7). */
export function RulesForm({ rows, action }: { rows: RuleRow[]; action: (f: FormData) => void }) {
  const [state, setState] = useState(() => Object.fromEntries(rows.map((r) => [r.key, { on: r.value != null, v: r.value ?? r.def }])));
  const groups = [...new Set(rows.map((r) => r.group))];
  return (
    <form action={action} className="space-y-4">
      {groups.map((g) => (
        <section key={g} className="overflow-hidden rounded-xl border border-border bg-surface">
          <h2 className="border-b border-border bg-surface-2 px-4 py-2 text-xs font-bold uppercase tracking-wide text-muted">{g}</h2>
          <ul className="divide-y divide-border">
            {rows
              .filter((r) => r.group === g)
              .map((r) => {
                const s = state[r.key];
                const shown = r.unit === "pct" ? Math.round(s.v * 1000) / 10 : s.v;
                return (
                  <li key={r.key} className="space-y-2 px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex items-center gap-2 text-sm font-medium">
                        <input
                          type="checkbox"
                          name={`on:${r.key}`}
                          value="1"
                          checked={s.on}
                          onChange={(e) => setState((x) => ({ ...x, [r.key]: { ...s, on: e.target.checked } }))}
                          className="h-4 w-4 accent-[var(--accent)]"
                        />
                        {r.label}
                      </label>
                      <span className={`num text-sm font-bold ${s.on ? "text-foreground" : "text-muted"}`}>{s.on ? fmt(s.v, r.unit) : "Kural yok"}</span>
                    </div>
                    {s.on && (
                      <input
                        type="range"
                        min={r.min}
                        max={r.max}
                        step={r.step}
                        value={s.v}
                        onChange={(e) => setState((x) => ({ ...x, [r.key]: { ...s, v: Number(e.target.value) } }))}
                        className="w-full accent-[var(--accent)]"
                        aria-label={r.label}
                      />
                    )}
                    <input type="hidden" name={r.key} value={String(shown)} />
                    {r.actual && (
                      <div className={`text-xs ${r.violated && s.on ? "text-down" : "text-muted"}`}>
                        Şu an: {r.actual}
                        {r.violated && s.on ? " · sınır aşılmış" : ""}
                      </div>
                    )}
                  </li>
                );
              })}
          </ul>
        </section>
      ))}
      <p className="text-xs text-muted">Dağılım oranları nakit dahil toplam üzerinden; beta yalnız hisse tarafı; zarar/kâr sınırları yalnız hisselerde, maliyetten bugüne. Kurallar sağlık skorunu değiştirmez, aşılınca ayrıca uyarı verir.</p>
      <div className="flex gap-2">
        <button className="rounded-md bg-accent px-4 py-2 text-sm font-bold text-accent-fg hover:bg-accent-strong">Kaydet</button>
        <Link href="/risk" className="rounded-md border border-border px-4 py-2 text-sm text-muted hover:text-foreground">
          Vazgeç
        </Link>
      </div>
    </form>
  );
}
