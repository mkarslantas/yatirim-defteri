"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { monthCommentAction } from "@/app/report-actions";

/** Ay seçici: değişince sayfa o ayın raporuna gider. */
export function MonthPicker({ months, value }: { months: { value: string; label: string }[]; value: string }) {
  const router = useRouter();
  return (
    <select
      value={value}
      onChange={(e) => router.push(`/rapor?ay=${e.target.value}`)}
      aria-label="Ay seç"
      className="rounded-md border border-border bg-surface px-3 py-1.5 text-sm"
    >
      {months.map((m) => (
        <option key={m.value} value={m.value}>
          {m.label}
        </option>
      ))}
    </select>
  );
}

/** "Claude yorumu yaz" düğmesi; yorum varsa "yeniden yaz". */
export function CommentButton({ month, again, enabled }: { month: string; again: boolean; enabled: boolean }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        disabled={!enabled || pending}
        onClick={() =>
          start(async () => {
            setErr(null);
            const r = await monthCommentAction(month);
            if (!r.ok) setErr(r.message);
          })
        }
        className={
          again
            ? "rounded-md border border-border px-3 py-1.5 text-sm text-muted hover:text-foreground disabled:opacity-50"
            : "rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-fg hover:bg-accent-strong disabled:opacity-50"
        }
      >
        {pending ? "Yorum yazılıyor…" : again ? "Yeniden yaz" : "Claude yorumu yaz"}
      </button>
      {err && <p className="w-full text-sm text-down">{err}</p>}
    </div>
  );
}
