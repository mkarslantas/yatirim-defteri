import Link from "next/link";
import type { Violation } from "@/lib/rules";

/** Kural ihlali kutusu (§9.7): Genel Bakış ve Risk sayfasında. Kural yoksa ya da ihlal yoksa hiçbir şey çizmez. */
export function RuleAlerts({ violations, compact = false }: { violations: Violation[]; compact?: boolean }) {
  if (!violations.length) return null;
  return (
    <div className="rounded-lg border border-[var(--down)]/40 bg-[var(--down)]/10 px-4 py-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-bold text-down">
          {violations.length} kural sınırı aşılmış
        </span>
        <Link href="/kurallar" className="text-xs text-seafoam hover:underline">
          Kurallarım →
        </Link>
      </div>
      <ul className={`mt-1 ${compact ? "flex flex-wrap gap-x-4 gap-y-0.5" : "space-y-0.5"} text-xs text-foreground/90`}>
        {violations.slice(0, compact ? 4 : 50).map((v, i) => (
          <li key={`${v.key}-${v.ticker ?? i}`}>
            <span className="text-muted">{v.label}:</span> {v.detail}
          </li>
        ))}
        {compact && violations.length > 4 && <li className="text-muted">+{violations.length - 4} daha</li>}
      </ul>
    </div>
  );
}
