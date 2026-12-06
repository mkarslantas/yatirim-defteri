"use client";

import { useTransition } from "react";
import { setScope } from "@/app/actions";

interface Props {
  owners: { id: string; short: string; color: string }[];
  scope: string;
}

/**
 * Sol menünün altında kişi seçici (tablet ve masaüstü; ₺/$, gizle ve zil üst çubukta kalır).
 * Geniş menüde kişiler iki satırlık ızgara; dar menüde (yalnız ikon) seçili kişinin baş harfi, dokununca liste açılır.
 */
export function YanKontroller({ owners, scope }: Props) {
  const [pending, start] = useTransition();
  const opts = [...owners.map((o) => ({ key: `owner:${o.id}`, label: o.short, color: o.color })), { key: "family", label: "Aile", color: "#e8edf5" }];
  const cur = opts.find((o) => o.key === scope) ?? opts[opts.length - 1];
  const pick = (k: string) => start(() => setScope(k));
  return (
    <div className={`border-t border-border px-3 py-2.5 ${pending ? "opacity-60" : ""}`}>
      {/* Geniş menü */}
      <div className="nav-label">
        <div role="radiogroup" aria-label="Kapsam" className="grid grid-cols-3 gap-1">
          {opts.map((o) => (
            <button
              key={o.key}
              role="radio"
              aria-checked={scope === o.key}
              onClick={() => pick(o.key)}
              className={`truncate rounded-md px-1.5 py-1.5 text-[13px] ${scope === o.key ? "bg-white/[0.08] font-semibold" : "text-foreground/75 hover:bg-white/[0.04] hover:text-foreground"}`}
              style={scope === o.key ? { color: o.color } : undefined}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>

      {/* Dar menü */}
      <div className="nav-dar flex flex-col items-center gap-2">
        <details className="group relative">
          <summary
            title="Kişi seç"
            className="flex h-9 w-9 cursor-pointer list-none items-center justify-center rounded-full border border-border bg-surface text-sm font-semibold [&::-webkit-details-marker]:hidden"
            style={{ color: cur.color }}
          >
            {cur.label.slice(0, 1)}
          </summary>
          <div role="radiogroup" aria-label="Kapsam" className="absolute bottom-0 left-full z-40 ml-2 w-36 rounded-xl border border-border bg-surface-2 p-1 shadow-xl">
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
        </details>
      </div>
    </div>
  );
}
