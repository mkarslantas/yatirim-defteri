import Link from "next/link";
import type { DB } from "@/lib/db/client";
import type { Scope } from "@/lib/engine";
import { pct } from "@/lib/format";
import { MARKET_LABEL, korumaSettings, marketReason, marketRisk, stockDrops } from "@/lib/koruma";

/** Genel Bakış'ta tek satır: yalnız açık bir kayıp alarmı varsa çizilir. */
export function KorumaSeridi({ db, scope }: { db: DB; scope: Scope }) {
  const set = korumaSettings(db);
  const stocks = stockDrops(db, scope);
  if (!stocks.length) return null; // hissesi olmayana Nasdaq durumu gösterilmez
  const market = set.market ? marketRisk(db) : null;
  const on = set.stock ? stocks.filter((s) => s.level) : [];
  const level = market?.level ?? 0;
  if (!level && !on.length) return null;
  const red = level === 2;
  return (
    <Link
      href="/koruma"
      className={`flex flex-wrap items-baseline gap-x-3 gap-y-0.5 rounded-lg border px-4 py-2.5 text-sm ${red ? "border-[var(--down)]/40 bg-[var(--down)]/10" : "border-[var(--amber)]/40 bg-[var(--amber)]/10"}`}
    >
      {level > 0 && (
        <span>
          <b className={red ? "text-down" : "text-amber"}>Nasdaq: {MARKET_LABEL[level]}</b> <span className="text-xs text-muted">{marketReason(market!)}</span>
        </span>
      )}
      {on.length > 0 && (
        <span>
          <b className="text-amber">{on.length} hissede kayıp alarmı</b>{" "}
          <span className="text-xs text-muted">
            {on.slice(0, 4).map((s) => `${s.ticker} ${pct(-s.drop, 0)}`).join(", ")}
            {on.length > 4 && ` +${on.length - 4}`}
          </span>
        </span>
      )}
    </Link>
  );
}
