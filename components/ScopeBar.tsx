"use client";

import { useTransition } from "react";
import { setCurrency, setScope } from "@/app/actions";

interface Props {
  owners: { id: string; short: string; color: string }[];
  scope: string;
  currency: "USD" | "TRY";
}

/** Üst çubukta kapsam seçici (Ben · Eşim · Aile; yalnız telefonda) ve ₺/$ anahtarı (§0). */
export function ScopeBar({ owners, scope, currency }: Props) {
  const [pending, start] = useTransition();
  const opts = [...owners.map((o) => ({ key: `owner:${o.id}`, label: o.short, color: o.color })), { key: "family", label: "Aile", color: "#e8edf5" }];
  const pill = "shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-sm transition-colors";
  return (
    <div className={`flex min-w-0 max-w-full items-center gap-2 ${pending ? "opacity-60" : ""}`}>
      {/* Tablet ve masaüstünde kişi listesi sol menünün altında (YanKontroller); burada yalnız telefonda */}
      <div role="radiogroup" aria-label="Kapsam" className="flex min-w-0 max-w-full flex-wrap rounded-2xl border border-border bg-surface p-0.5 md:hidden">
        {opts.map((o) => (
          <button
            key={o.key}
            role="radio"
            aria-checked={scope === o.key}
            onClick={() => start(() => setScope(o.key))}
            className={`${pill} ${scope === o.key ? "bg-background font-medium" : "text-foreground"}`}
            style={scope === o.key ? { color: o.color } : undefined}
          >
            {o.label}
          </button>
        ))}
      </div>
      <div role="radiogroup" aria-label="Para birimi" className="flex shrink-0 rounded-full border border-border bg-surface p-0.5">
        {(["TRY", "USD"] as const).map((c) => (
          <button
            key={c}
            role="radio"
            aria-checked={currency === c}
            onClick={() => start(() => setCurrency(c))}
            className={`${pill} num ${currency === c ? "bg-background font-medium" : "text-foreground"}`}
          >
            {c === "TRY" ? "₺" : "$"}
          </button>
        ))}
      </div>
    </div>
  );
}
