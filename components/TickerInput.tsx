"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { SymbolHit } from "@/app/api/semboller/route";

/** Sembol alanı: yazdıkça altta öneri listesi (önce defterdekiler, sonra Yahoo araması). */
export function TickerInput({ name = "ticker", defaultValue = "", className = "" }: { name?: string; defaultValue?: string; className?: string }) {
  const [value, setValue] = useState(defaultValue);
  const [hits, setHits] = useState<SymbolHit[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [loading, setLoading] = useState(false);
  const typed = useRef(false);
  const listId = useId();
  const ref = useRef<HTMLInputElement>(null);

  // Kontrollü alan form.reset() ile boşalmaz: formun sıfırlanmasını dinle
  useEffect(() => {
    const form = ref.current?.form;
    if (!form) return;
    const onReset = () => {
      typed.current = false;
      setValue(defaultValue);
    };
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, [defaultValue]);

  useEffect(() => {
    const q = value.trim();
    if (!typed.current || !q) {
      setHits([]);
      return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/semboller?q=${encodeURIComponent(q)}`, { signal: ctrl.signal });
        if (res.ok) {
          setHits(await res.json());
          setActive(-1);
        }
      } catch {
        /* iptal ya da ağ yok */
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, 200);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [value]);

  const pick = (h: SymbolHit) => {
    typed.current = false;
    setValue(h.symbol);
    setHits([]);
    setOpen(false);
  };

  return (
    <div className="relative">
      <input
        ref={ref}
        name={name}
        value={value}
        onChange={(e) => {
          typed.current = true;
          setValue(e.target.value.toUpperCase());
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (!open || !hits.length) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, hits.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter" && active >= 0) {
            e.preventDefault();
            pick(hits[active]);
          } else if (e.key === "Escape") setOpen(false);
        }}
        placeholder="NVDA ya da şirket adı"
        required
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        role="combobox"
        aria-expanded={open && hits.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        className={className}
      />
      {open && (hits.length > 0 || loading) && (
        <ul id={listId} role="listbox" className="absolute left-0 right-0 top-full z-20 mt-1 max-h-72 overflow-auto rounded-md border border-border bg-background shadow-lg">
          {hits.map((h, i) => (
            <li
              key={h.symbol}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(h);
              }}
              className={`flex cursor-pointer items-baseline gap-2 px-3 py-2 text-sm ${i === active ? "bg-sky-500/15" : "hover:bg-white/5"}`}
            >
              <span className="num font-medium">{h.symbol}</span>
              <span className="truncate text-muted">{h.name}</span>
              {h.known && <span className="ml-auto shrink-0 text-xs text-muted">defterde</span>}
            </li>
          ))}
          {loading && !hits.length && <li className="px-3 py-2 text-sm text-muted">Aranıyor…</li>}
        </ul>
      )}
    </div>
  );
}
