"use client";

import { useState, useTransition } from "react";
import { askAction, runAnalysisAction } from "@/app/ai-actions";
import type { ChatTurn } from "@/lib/ai/ask";
import { Md } from "./Md";

/** "Bugünkü analizi çalıştır" düğmesi; hata satır içinde. */
export function RunAnalysisButton({ disabled, left }: { disabled: boolean; left: number | null }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        disabled={disabled || pending}
        onClick={() =>
          start(async () => {
            setErr(null);
            const r = await runAnalysisAction();
            if (r && !r.ok) setErr(r.message);
          })
        }
        className="rounded-md bg-accent px-4 py-2 font-medium text-accent-fg hover:bg-accent-strong disabled:opacity-50"
      >
        {pending ? "Analiz yazılıyor… (yarım dakika kadar)" : "Bugünkü analizi çalıştır"}
      </button>
      {left != null && <span className="text-xs text-muted">Bugün {left} hakkın kaldı</span>}
      {err && <p className="w-full text-sm text-down">{err}</p>}
    </div>
  );
}

const CHIPS = ["En riskli pozisyonum hangisi?", "Sağlık skorum neden bu?", "En büyük hissemi yarıya indirirsem beta ne olur?", "Hangi hisselerde trend zayıf?"];

/** Portföyüne sor (§9.5): sohbet sayfada tutulur, son 6 mesaj bağlam olarak gider. */
export function AskBox({ left, enabled }: { left: number | null; enabled: boolean }) {
  const [turns, setTurns] = useState<(ChatTurn & { unverified?: string[] })[]>([]);
  const [q, setQ] = useState("");
  const [rem, setRem] = useState(left);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const send = (text: string) => {
    const question = text.trim();
    if (!question || pending) return;
    setErr(null);
    const history = turns.map(({ role, text }) => ({ role, text }));
    setTurns((t) => [...t, { role: "user", text: question }]);
    setQ("");
    start(async () => {
      const r = await askAction(question, history);
      if (r.ok) {
        setTurns((t) => [...t, { role: "assistant", text: r.answer, unverified: r.unverified }]);
        setRem((n) => (n == null ? null : Math.max(0, n - 1)));
      } else {
        setErr(r.message);
        setTurns((t) => t.slice(0, -1));
        setQ(question);
      }
    });
  };

  return (
    <section className="space-y-3 rounded-xl border border-border bg-surface p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-medium">💬 Portföyüne sor</h2>
        {rem != null && <span className="text-xs text-muted">Bugün {rem} soru hakkın kaldı</span>}
      </div>
      {turns.length === 0 && (
        <div className="flex flex-wrap gap-1.5">
          {CHIPS.map((c) => (
            <button key={c} disabled={!enabled || pending || rem === 0} onClick={() => send(c)} className="rounded-full border border-border px-3 py-1 text-xs text-muted hover:border-accent hover:text-foreground disabled:opacity-50">
              {c}
            </button>
          ))}
        </div>
      )}
      <div className="space-y-3">
        {turns.map((t, i) => (
          <div key={i} className={t.role === "user" ? "ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-accent/15 px-3 py-2 text-sm" : "max-w-prose space-y-1 border-l-2 border-accent/40 pl-3 text-sm leading-relaxed"}>
            {t.role === "user" ? <p className="whitespace-pre-wrap">{t.text}</p> : <Md text={t.text} />}
            {t.unverified && t.unverified.length > 0 && <p className="text-xs text-amber">Doğrulanamayan sayı: {t.unverified.join(", ")}. Bu sayılara temkinli bak.</p>}
          </div>
        ))}
        {pending && <p className="text-sm text-muted">Düşünüyor…</p>}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(q);
        }}
        className="flex gap-2"
      >
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          disabled={!enabled || rem === 0}
          maxLength={600}
          placeholder={rem === 0 ? "Bugünkü hakkın doldu" : "Örn. NVDA'yı %25'e indirirsem ne olur?"}
          className="min-w-0 flex-1 rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus:border-seafoam"
        />
        <button disabled={!enabled || pending || rem === 0 || !q.trim()} className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-fg hover:bg-accent-strong disabled:opacity-50">
          Sor
        </button>
      </form>
      {err && <p className="text-sm text-down">{err}</p>}
    </section>
  );
}
