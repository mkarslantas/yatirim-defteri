"use client";

import { useEffect, useRef, useTransition } from "react";
import { setCurrency, setScope } from "@/app/actions";
import { GizlilikDugmesi } from "./Gizlilik";

interface Props {
  owners: { id: string; short: string; color: string }[];
  scope: string;
  currency: "USD" | "TRY";
  gizli: boolean;
  zil: React.ReactNode;
  /** Telefonda alt sekmelerin üstündeki tek satır (sol menü dışında; geniş/dar ayrımı yok) */
  tek?: boolean;
}

type Opt = { key: string; label: string; color: string };

/**
 * Sol menünün altındaki denetimler (tablet ve masaüstünde üst çubuk yok): kişi seçici, ₺/$, rakamları gizle,
 * bildirimler (telefonda `tek` ile alt sekmelerin üstünde aynı satır). Menüden yer çalmasın diye tek satır: kişi seçici seçili kişiyi gösteren bir düğme, dokununca
 * liste açılır (geniş menüde yukarı, dar menüde sağa). ₺/$ tek düğme, dokununca değişir.
 */
export function YanKontroller({ owners, scope, currency, gizli, zil, tek = false }: Props) {
  const [pending, start] = useTransition();
  const root = useRef<HTMLDivElement>(null);
  const opts: Opt[] = [...owners.map((o) => ({ key: `owner:${o.id}`, label: o.short, color: o.color })), { key: "family", label: "Aile", color: "#e8edf5" }];
  const cur = opts.find((o) => o.key === scope) ?? opts[opts.length - 1];
  const pick = (k: string) => start(() => setScope(k));

  // Liste açıkken dışarı dokununca kapansın
  useEffect(() => {
    const close = (e: PointerEvent) => {
      root.current?.querySelectorAll("details[open]").forEach((d) => {
        if (!d.contains(e.target as Node)) (d as HTMLDetailsElement).open = false;
      });
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);

  const list = (pos: string) => (
    <div role="radiogroup" aria-label="Kapsam" className={`absolute z-40 w-40 rounded-xl border border-border bg-surface-2 p-1 shadow-xl ${pos}`}>
      {opts.map((o) => (
        <button
          key={o.key}
          role="radio"
          aria-checked={scope === o.key}
          onClick={(e) => {
            (e.currentTarget.closest("details") as HTMLDetailsElement).open = false;
            pick(o.key);
          }}
          className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm ${scope === o.key ? "bg-white/[0.08] font-semibold" : "hover:bg-white/[0.04]"}`}
        >
          <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: o.color }} />
          {o.label}
        </button>
      ))}
    </div>
  );
  const para = (
    <button
      type="button"
      title={currency === "TRY" ? "Dolara geç" : "TL'ye geç"}
      aria-label={currency === "TRY" ? "Para birimi TL, dolara geç" : "Para birimi dolar, TL'ye geç"}
      onClick={() => start(() => setCurrency(currency === "TRY" ? "USD" : "TRY"))}
      className="num flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-sm font-semibold"
    >
      {currency === "TRY" ? "₺" : "$"}
    </button>
  );
  const summary = "flex h-9 cursor-pointer list-none items-center rounded-full border border-border bg-surface text-sm font-semibold [&::-webkit-details-marker]:hidden";

  const satir = (
    <div className="flex items-center gap-1.5">
      <details className="relative min-w-0 flex-1">
        <summary title="Kişi seç" className={`${summary} gap-1.5 px-2.5`}>
          <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: cur.color }} />
          <span className="min-w-0 flex-1 truncate">{cur.label}</span>
        </summary>
        {list("bottom-full left-0 mb-2")}
      </details>
      {para}
      <GizlilikDugmesi initial={gizli} />
      {zil}
    </div>
  );

  if (tek)
    return (
      <div ref={root} className={`w-full ${pending ? "opacity-60" : ""}`}>
        {satir}
      </div>
    );

  return (
    <div ref={root} className={`px-3 py-2.5 ${pending ? "opacity-60" : ""}`}>
      {/* Geniş menü: tek satır */}
      <div className="nav-label">{satir}</div>

      {/* Dar menü: alt alta */}
      <div className="nav-dar flex flex-col items-center gap-2">
        <details className="relative">
          <summary title="Kişi seç" className={`${summary} w-9 justify-center`} style={{ color: cur.color }}>
            {cur.label.slice(0, 1)}
          </summary>
          {list("bottom-0 left-full ml-2")}
        </details>
        {para}
        <GizlilikDugmesi initial={gizli} />
        {zil}
      </div>
    </div>
  );
}
