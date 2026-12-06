"use client";

import Link from "next/link";
import { startTransition, useActionState, useState } from "react";
import { runSimulation } from "@/app/sim-actions";
import { TickerInput } from "@/components/TickerInput";
import type { Simulation } from "@/lib/simulate";

const nf = (d = 0) => new Intl.NumberFormat("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d });
const usd = (v: number, signed = false) => `${signed && v > 0 ? "+" : v < 0 ? "−" : ""}${nf(0).format(Math.abs(v))} $`;
const pc = (v: number | null | undefined, d = 1) => (v == null ? "—" : `${v < 0 ? "−" : ""}%${nf(d).format(Math.abs(v) * 100)}`);
const num = (v: number | null | undefined, d = 2) => (v == null ? "—" : `${v < 0 ? "−" : ""}${nf(d).format(Math.abs(v))}`);
const qtyF = (v: number) => new Intl.NumberFormat("tr-TR", { maximumFractionDigits: v >= 100 ? 2 : 4 }).format(v);

type LegUI = { id: number; side: "SELL" | "BUY"; mode: "qty" | "amount" | "all"; ticker: string };

/** Karar Simülatörü (§9.6): birden çok bacak (ör. NVDA'nın bir kısmını sat + AMD al), önce → sonra. */
export function Simulator({ initial, held }: { initial?: { ticker: string; side: "SELL" | "BUY" }; held: string[] }) {
  const [state, action, pending] = useActionState(runSimulation, null);
  const [legs, setLegs] = useState<LegUI[]>([{ id: 0, side: initial?.side ?? "SELL", mode: "amount", ticker: initial?.ticker ?? "" }]);
  const set = (id: number, patch: Partial<LegUI>) => setLegs((l) => l.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  return (
    <div className="space-y-4">
      <form
        // Form sıfırlanmasın (React 19 action sonrası alanları boşaltır): sonuçla girdiler birlikte görünsün
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          startTransition(() => action(fd));
        }}
        className="space-y-3 rounded-xl border border-border bg-surface p-4"
      >
        {legs.map((l, i) => (
          <div key={l.id} className="flex flex-wrap items-center gap-2">
            <div className="flex overflow-hidden rounded-md border border-border text-sm">
              {(["SELL", "BUY"] as const).map((s) => (
                <button
                  type="button"
                  key={s}
                  onClick={() => set(l.id, { side: s, mode: s === "BUY" && l.mode === "all" ? "amount" : l.mode })}
                  className={`px-3 py-1.5 ${l.side === s ? (s === "SELL" ? "bg-[var(--down)] text-background" : "bg-[var(--up)] text-background") : "text-muted"}`}
                >
                  {s === "SELL" ? "Sat" : "Al"}
                </button>
              ))}
            </div>
            <input type="hidden" name={`side${i}`} value={l.side} />
            <div className="w-44">
              <TickerInput name={`ticker${i}`} defaultValue={l.ticker} className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm uppercase placeholder:normal-case" />
            </div>
            <select
              name={`mode${i}`}
              value={l.mode}
              onChange={(e) => set(l.id, { mode: e.target.value as LegUI["mode"] })}
              className="rounded-md border border-border bg-background px-2 py-1.5 text-sm"
            >
              <option value="amount">Tutar $</option>
              <option value="qty">Adet</option>
              {l.side === "SELL" && <option value="all">Tamamı</option>}
            </select>
            {l.mode !== "all" && (
              <input
                name={`value${i}`}
                inputMode="decimal"
                placeholder={l.mode === "amount" ? "2.000" : "10"}
                required
                className="num w-28 rounded-md border border-border bg-background px-2 py-1.5 text-sm"
              />
            )}
            {legs.length > 1 && (
              <button type="button" onClick={() => setLegs((x) => x.filter((y) => y.id !== l.id))} className="text-xs text-muted hover:text-down">
                Kaldır
              </button>
            )}
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-2">
          {legs.length < 6 && (
            <button
              type="button"
              onClick={() => setLegs((x) => [...x, { id: Math.max(...x.map((y) => y.id)) + 1, side: "BUY", mode: "amount", ticker: "" }])}
              className="rounded-md border border-border px-3 py-1.5 text-sm text-muted hover:text-foreground"
            >
              + Bacak ekle
            </button>
          )}
          <button disabled={pending} className="rounded-md bg-accent px-4 py-1.5 text-sm font-bold text-accent-fg hover:bg-accent-strong disabled:opacity-60">
            {pending ? "Hesaplanıyor…" : "Hesapla"}
          </button>
          <span className="text-xs text-muted">Hiçbir şey kaydedilmez.</span>
        </div>
        {held.length > 0 && <div className="text-xs text-muted">Portföydekiler: {held.join(" · ")}</div>}
      </form>

      {state?.error && <p className="text-sm text-down">{state.error}</p>}
      {state?.result && <Result r={state.result} />}
    </div>
  );
}

function Result({ r }: { r: Simulation }) {
  const head = r.legs.map((l) => `${l.ticker}: ${qtyF(l.qty)} adet ${l.side === "SELL" ? "sat" : "al"} (${usd(l.amount)})`).join(" · ");
  const tone = { red: "border-[var(--down)]/50 bg-[var(--down)]/10 text-down", yellow: "border-[var(--amber)]/50 bg-[var(--amber)]/10 text-amber", green: "border-[var(--up)]/50 bg-[var(--up)]/10 text-up" }[r.verdict];
  const realized = r.legs.filter((l) => l.realized != null);
  const rows: [string, string, string, boolean?][] = [
    ["En büyük pozisyon", `${r.before.maxPosition?.ticker ?? "—"} ${pc(r.before.maxPosition?.share)}`, `${r.after.maxPosition?.ticker ?? "—"} ${pc(r.after.maxPosition?.share)}`],
    ["En büyük 3", pc(r.before.top3), pc(r.after.top3)],
    ["Etkin hisse (effN)", num(r.before.effN, 1), num(r.after.effN, 1)],
    ["En büyük sektör", pc(r.before.maxSector?.share), pc(r.after.maxSector?.share)],
    ["Nakit", `${usd(r.cashBefore)} · ${pc(r.before.cashShare)}`, `${usd(r.cashAfter)} · ${pc(r.after.cashShare)}`],
    ["Piyasa hassasiyeti (beta)", num(r.before.beta?.value), num(r.after.beta?.value), true],
    ["Oynaklık (yıllık)", pc(r.before.vol), pc(r.after.vol), true],
    ["Sağlık skoru", String(r.before.health?.score ?? "—"), String(r.after.health?.score ?? "—")],
    ["Kural ihlali", String(r.rulesBefore.length), String(r.rulesAfter.length)],
  ];
  const firstSell = r.legs.find((l) => l.side === "SELL");
  return (
    <div className="space-y-3">
      {r.errors.map((e) => (
        <p key={e} className="text-sm text-amber">
          {e}
        </p>
      ))}
      {r.legs.length > 0 && (
        <>
          <h2 className="text-base font-bold">Böyle yaparsan: {head}</h2>
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="rounded-full border border-border px-2.5 py-1">
              Nakit {pc(r.before.cashShare)} → {pc(r.after.cashShare)}
            </span>
            {realized.map((l) => (
              <span key={l.ticker} className={`rounded-full border border-border px-2.5 py-1 ${l.realized! >= 0 ? "text-up" : "text-down"}`}>
                {l.ticker} {l.realized! >= 0 ? "kâr" : "zarar"} {usd(l.realized!, true)} ({pc(l.realizedPct)})
              </span>
            ))}
            <span className="rounded-full border border-border px-2.5 py-1">
              Beta {num(r.before.beta?.value)} → {num(r.after.beta?.value)}
            </span>
          </div>
          <div className={`rounded-lg border px-4 py-2.5 text-sm font-medium ${tone}`}>{r.verdictText}</div>
          <div className="overflow-hidden rounded-xl border border-border bg-surface">
            <table className="w-full text-sm">
              <thead className="bg-surface-2 text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-4 py-2 text-left font-normal">Ölçü</th>
                  <th className="px-4 py-2 text-right font-normal">Önce</th>
                  <th className="px-4 py-2 text-right font-normal">Sonra</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(([k, a, b, sep]) => (
                  <tr key={k} className={`border-t border-border ${sep ? "" : ""}`}>
                    <td className="px-4 py-2 text-muted">{k}</td>
                    <td className="num px-4 py-2 text-right">{a}</td>
                    <td className={`num px-4 py-2 text-right ${a !== b ? "font-bold" : ""}`}>{b}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {r.rulesAfter.length > 0 && (
            <div className="text-xs text-muted">
              Sonra da aşılan kurallar: {r.rulesAfter.map((v) => v.detail).join(" · ")}
            </div>
          )}
          {realized.length > 0 && <p className="text-xs text-muted">Kâr/zarar ortalama maliyetle tahmindir; gerçek satışta FIFO uygulanır ve vergi dökümüne o yansır.</p>}
          <div className="flex flex-wrap gap-2">
            {firstSell && (
              <Link href={`/islem-ekle?tur=hisse&sembol=${firstSell.ticker}`} className="rounded-md border border-border px-3 py-1.5 text-sm text-seafoam hover:border-seafoam">
                İşlem Ekle ile kaydet
              </Link>
            )}
          </div>
        </>
      )}
    </div>
  );
}
