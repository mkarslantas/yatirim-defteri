"use client";

import { useEffect, useState } from "react";
import type { TickerItem } from "@/lib/ticker";

const REFRESH_MS = 60_000;
const pctText = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}%${new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(v * 100))}`;

/**
 * Canlı kayan bant (her sayfanın en üstünde, saat satırının altında sabit): piyasa göstergeleri ve elindeki varlıkların fiyatı, dakikada bir yenilenir.
 * Üzerine gelince ya da parmak basılıyken durur, bırakınca devam eder. "Hareketi azalt" ayarı açıkken de kayar
 * (bandın işi bu), yalnızca yarı hızda.
 */
export function Ticker({ initial, delayed: delayed0 }: { initial: TickerItem[]; delayed: boolean }) {
  const [items, setItems] = useState(initial);
  const [delayed, setDelayed] = useState(delayed0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const r = await fetch("/api/bant", { cache: "no-store" });
        if (!r.ok) return;
        const j = (await r.json()) as { items: TickerItem[]; delayed: boolean };
        if (alive && j.items.length) {
          setItems(j.items);
          setDelayed(j.delayed);
        }
      } catch {
        /* ağ yok: son değerler kalır */
      }
    };
    // Sayfa eldeki (belki eski) fiyatlarla açılır; canlısı hemen ardından istenir.
    if (delayed0) load();
    const id = setInterval(load, REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!items.length) return null;
  const row = (hidden: boolean) => (
    <ul aria-hidden={hidden || undefined} className="flex shrink-0 items-center">
      {items.map((x) => (
        <li key={x.key} className="num flex shrink-0 items-baseline gap-1.5 border-r border-border px-3.5 text-[13px]">
          <span className={x.held ? "font-medium" : "text-muted"}>{x.label}</span>
          <span>{x.price}</span>
          {x.pct != null && <span className={`text-xs ${x.pct > 0 ? "text-up" : x.pct < 0 ? "text-down" : "text-muted"}`}>{pctText(x.pct)}</span>}
        </li>
      ))}
    </ul>
  );
  return (
    <section
      data-acik // piyasa fiyatları kişisel değil: rakamlar gizliyken de görünür
      aria-label={delayed ? "Fiyat bandı (gecikmeli)" : "Canlı fiyat bandı"}
      className="ticker flex h-[var(--bant)] items-center overflow-hidden border-b border-border bg-background"
      // Dokunmatik ekranda dokunuştan sonra tarayıcı sahte bir "fare geldi" olayı üretir; ona bakılırsa bant
      // bir dokunuşla kalıcı durur. Bu yüzden fare ile parmak ayrı ele alınır.
      onPointerEnter={(e) => e.pointerType === "mouse" && setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onPointerDown={(e) => e.pointerType !== "mouse" && setPaused(true)}
      onPointerUp={(e) => e.pointerType !== "mouse" && setPaused(false)}
      onPointerCancel={() => setPaused(false)}
    >
      <span className="z-[1] flex shrink-0 items-center gap-1.5 self-stretch border-r border-border bg-[#080c12] px-3 text-[10px] uppercase tracking-wide text-muted">
        <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${delayed ? "bg-amber-400" : "ticker-dot bg-[var(--up)]"}`} />
        {delayed ? "Gecikmeli" : "Canlı"}
      </span>
      <div className="ticker-view min-w-0 flex-1 overflow-hidden">
        <div className="ticker-track flex w-max" style={{ "--ticker-sure": `${Math.max(30, items.length * 4)}s`, animationPlayState: paused ? "paused" : "running" } as React.CSSProperties}>
          {row(false)}
          {row(true)}
        </div>
      </div>
    </section>
  );
}
