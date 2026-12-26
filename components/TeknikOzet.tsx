import type { LongTerm } from "@/lib/engine";

/** 3 kontrolün kaçı olumlu. Eksik geçmişte yalnız hesaplanabilenler sayılır ve belirtilir. */
export function uzunVadeDurumu(l: LongTerm): { label: string; cls: string } {
  if (l.known < 3) return { label: "Geçmiş yetersiz", cls: "text-muted" };
  if (l.passed === 3) return { label: "Güçlü", cls: "text-up" };
  if (l.passed === 0) return { label: "Zayıf", cls: "text-down" };
  return { label: "Karışık", cls: "text-amber" };
}

const AD = { sma: "200 günlük ortalama", momentum: "12 aylık momentum", relative: "S&P 500'e göre güç" } as const;

export function UzunVadeRozeti({ l }: { l: LongTerm }) {
  const d = uzunVadeDurumu(l);
  const title = (Object.keys(AD) as (keyof typeof AD)[]).map((k) => `${AD[k]}: ${l.checks[k] == null ? "veri yok" : l.checks[k] ? "olumlu" : "olumsuz"}`).join(" · ");
  if (!l.known) return <span className="text-muted">—</span>;
  return (
    <span className={d.cls} title={title}>
      <b className="num">
        {l.passed}/{l.known}
      </b>{" "}
      {d.label}
    </span>
  );
}
