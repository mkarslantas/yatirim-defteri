"use client";

import { useTransition } from "react";
import { setCurrency, setScope } from "@/app/actions";

interface Props {
  owners: { id: string; short: string; color: string }[];
  scope: string;
  currency: "USD" | "TRY";
}

/** Her ekranda kapsam seçici (Ben · Eşim · Aile) ve ₺/$ anahtarı (§0). */
export function ScopeBar({ owners, scope, currency }: Props) {
  const [pending, start] = useTransition();
  const opts = [...owners.map((o) => ({ key: `owner:${o.id}`, label: o.short, color: o.color })), { key: "family", label: "Aile", color: "#e8edf5" }];
  const pill = "rounded-full px-3 py-1 text-sm transition-colors";
  return (
    <div className={`flex items-center gap-2 ${pending ? "opacity-60" : ""}`}>
      <div role="radiogroup" aria-label="Kapsam" className="flex max-w-full overflow-x-auto rounded-full border border-border bg-surface p-0.5">
        {opts.map((o) => (
          <button
            key={o.key}
            role="radio"
            aria-checked={scope === o.key}
            onClick={() => start(() => setScope(o.key))}
            className={`${pill} ${scope === o.key ? "bg-background font-medium" : "text-muted hover:text-foreground"}`}
            style={scope === o.key ? { color: o.color } : undefined}
          >
            {o.label}
          </button>
        ))}
      </div>
      <div role="radiogroup" aria-label="Para birimi" className="flex rounded-full border border-border bg-surface p-0.5">
        {(["TRY", "USD"] as const).map((c) => (
          <button
            key={c}
            role="radio"
            aria-checked={currency === c}
            onClick={() => start(() => setCurrency(c))}
            className={`${pill} num ${currency === c ? "bg-background font-medium" : "text-muted hover:text-foreground"}`}
          >
            {c === "TRY" ? "₺" : "$"}
          </button>
        ))}
      </div>
    </div>
  );
}
