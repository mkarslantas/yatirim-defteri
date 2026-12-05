import { NextResponse, type NextRequest } from "next/server";
import { sql } from "drizzle-orm";
import { getProvider } from "@/lib/data";
import { getDb } from "@/lib/db/client";
import { instruments, transactions } from "@/lib/db/schema";

export const dynamic = "force-dynamic";

export interface SymbolHit {
  symbol: string;
  name: string;
  /** Defterde geçen sembol mü */
  known: boolean;
}

/** Yazdıkça sembol önerisi: önce defterde geçenler, sonra Yahoo araması (2,5 sn sınır, ağ yoksa yalnız yerel). */
export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
  if (!q) return NextResponse.json([]);
  const db = getDb();
  const names = new Map(db.select({ t: instruments.ticker, n: instruments.name }).from(instruments).all().map((r) => [r.t, r.n]));
  const used = db.selectDistinct({ t: transactions.ticker }).from(transactions).where(sql`${transactions.ticker} NOT LIKE 'XAU_%' AND ${transactions.ticker} NOT LIKE 'TEFAS:%' AND ${transactions.ticker} NOT LIKE 'BES:%'`).all().map((r) => r.t);
  const up = q.toUpperCase();
  const lower = q.toLocaleLowerCase("tr-TR");
  const local: SymbolHit[] = used
    .filter((t) => t.startsWith(up) || (names.get(t) ?? "").toLocaleLowerCase("tr-TR").includes(lower))
    .sort((a, b) => Number(!a.startsWith(up)) - Number(!b.startsWith(up)) || a.localeCompare(b))
    .slice(0, 6)
    .map((t) => ({ symbol: t, name: names.get(t) ?? "", known: true }));

  let remote: SymbolHit[] = [];
  try {
    const p = getProvider();
    if (p.search) {
      const hits = await Promise.race([p.search(q), new Promise<never>((_, rej) => setTimeout(() => rej(new Error("zaman aşımı")), 2500))]);
      remote = hits.map((h) => ({ symbol: h.symbol, name: h.name, known: false }));
      // Bulunan adları sakla: sonraki aramalar ve listeler için
      for (const h of hits) if (names.has(h.symbol) && !names.get(h.symbol)) db.update(instruments).set({ name: h.name }).where(sql`${instruments.ticker} = ${h.symbol}`).run();
    }
  } catch {
    // ağ yok: yalnız yerel öneriler
  }
  const seen = new Set(local.map((h) => h.symbol));
  const merged = [...local, ...remote.filter((h) => !seen.has(h.symbol))].slice(0, 8);
  // Yerel sonuçta ad yoksa Yahoo'dan geleni kullan
  for (const h of merged) if (!h.name) h.name = remote.find((r) => r.symbol === h.symbol)?.name ?? "";
  return NextResponse.json(merged);
}
