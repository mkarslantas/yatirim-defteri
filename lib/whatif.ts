/**
 * "Ya öyle olsaydı?": aynı günlerde eklenen aynı para başka bir yere konsaydı bugün ne olurdu?
 *
 * Gölge portföy: başlangıç değeri ve sonraki her giriş, o günün fiyatından seçilen araca çevrilir; çekilen
 * para o günün fiyatından satılır. Genel Bakış'taki karşılaştırma yüzde getirileri yan yana koyar; burada
 * paranın NE ZAMAN eklendiği de hesaba girer, sonuç doğrudan ₺ / $ farkıdır.
 */
import { asc } from "drizzle-orm";
import type { DB } from "./db/client";
import { loadLedger } from "./db/ledger";
import { memo } from "./db/memo";
import { DbPriceBook } from "./db/pricebook";
import { benchmarks } from "./db/schema";
import { D, Decimal, GRAMS_PER_TROY_OUNCE, ZERO, addDays, classOf, replayLedger, sum, weightOf, type Currency, type Scope, type ScopePoint } from "./engine";
import { scopeKey } from "./prefs";
import { scopeSeries } from "./snapshots";
import { tickerLabel } from "./today";

export type AltKey = "gold" | "usd" | "spx" | "ndx" | "tl";

export const ALTS: { key: AltKey; label: string; olsaydi: string; color: string }[] = [
  { key: "gold", label: "Gram altın", olsaydi: "Hepsi altında olsaydı", color: "var(--amber)" },
  { key: "usd", label: "Dolar", olsaydi: "Hepsi dolarda dursaydı", color: "var(--up)" },
  { key: "spx", label: "S&P 500", olsaydi: "Hepsi S&P 500'de olsaydı", color: "var(--seafoam)" },
  { key: "ndx", label: "Nasdaq-100", olsaydi: "Hepsi Nasdaq-100'de olsaydı", color: "#e46fd8" },
  { key: "tl", label: "Yastık altı ₺", olsaydi: "Yastık altında ₺ olarak dursaydı", color: "var(--muted)" },
];

/**
 * Bir aracın gölge değeri, her gün için. `price` aynı sırada ve aynı para biriminde. İlk günün değeri (o günkü
 * girişler dahil) başlangıçtır. Gölge, çekilen parayı karşılayamazsa sıfırda kalır (eksiye düşmez).
 */
export function shadow(series: Pick<ScopePoint, "value" | "flow" | "opening">[], price: Decimal[]): Decimal[] {
  let units = ZERO;
  return series.map((p, i) => {
    units = i === 0 ? p.value.div(price[0]) : Decimal.max(0, units.plus(p.flow.plus(p.opening).div(price[i])));
    return units.times(price[i]);
  });
}

export interface WhatIf {
  from: string;
  to: string;
  currency: Currency;
  start: Decimal;
  /** Başlangıçtan sonra eklenen net para */
  added: Decimal;
  actual: Decimal;
  alts: { key: AltKey; value: Decimal; /** gerçek − gölge: artı ise senin seçimin önde */ diff: Decimal }[];
  /** Grafik noktaları (en çok ~260) */
  points: ({ date: string; real: number } & Partial<Record<AltKey, number>>)[];
}

/** `from` verilirse o günden önceki son kayıttan başlar (yıl özeti için), `to` o günü geçmez. */
export function getWhatIf(db: DB, scope: Scope, currency: Currency, from?: string, to?: string): WhatIf | null {
  return memo(db, `yaoyle:${scopeKey(scope)}:${currency}:${from ?? ""}:${to ?? ""}`, () => build(db, scope, currency, from, to));
}

function build(db: DB, scope: Scope, currency: Currency, from?: string, to?: string): WhatIf | null {
  let s = scopeSeries(db, scope, "TRY").filter((p) => !to || p.date <= to);
  if (from) s = s.slice(Math.max(0, s.findLastIndex((p) => p.date < from)));
  const bench = db.select().from(benchmarks).orderBy(asc(benchmarks.date)).all();

  // Her günün fiyatları (TL), o gün yoksa son bilinen; hepsi bilinene kadarki günler atlanır
  const last: { fx?: Decimal; xau?: Decimal; spx?: Decimal; ndx?: Decimal } = {};
  let b = 0;
  const rows: { p: ScopePoint; fx: Decimal; px: Record<AltKey, Decimal> }[] = [];
  for (const p of s) {
    for (; b < bench.length && bench[b].date <= p.date; b++) {
      const r = bench[b];
      if (r.usdtry) last.fx = D(r.usdtry);
      if (r.xauUsd) last.xau = D(r.xauUsd);
      if (r.spxClose) last.spx = D(r.spxClose);
      if (r.ndxClose) last.ndx = D(r.ndxClose);
    }
    const { fx, xau, spx, ndx } = last;
    if (!fx || !xau || !spx || !ndx) continue;
    if (!rows.length && !p.value.gt(0)) continue;
    rows.push({ p, fx, px: { gold: xau.times(fx).div(GRAMS_PER_TROY_OUNCE), usd: fx, spx: spx.times(fx), ndx: ndx.times(fx), tl: D(1) } });
  }
  if (rows.length < 2) return null;

  const out = (v: Decimal, i: number) => (currency === "TRY" ? v : v.div(rows[i].fx));
  const pts = rows.map((r) => r.p);
  const sh = Object.fromEntries(ALTS.map(({ key }) => [key, shadow(pts, rows.map((r) => r.px[key]))])) as Record<AltKey, Decimal[]>;
  const end = rows.length - 1;
  const actual = out(pts[end].value, end);
  const step = Math.max(1, Math.ceil(rows.length / 260));
  const idx = rows.map((_, i) => i).filter((i) => i % step === 0 || i === end);
  return {
    from: pts[0].date,
    to: pts[end].date,
    currency,
    start: out(pts[0].value, 0),
    added: sum(pts.slice(1).map((p, i) => out(p.flow.plus(p.opening), i + 1))),
    actual,
    alts: ALTS.map(({ key }) => {
      const value = out(sh[key][end], end);
      return { key, value, diff: actual.minus(value) };
    }),
    points: idx.map((i) => ({
      date: pts[i].date,
      real: Math.round(out(pts[i].value, i).toNumber()),
      ...Object.fromEntries(ALTS.map(({ key }) => [key, Math.round(out(sh[key][i], i).toNumber())])),
    })),
  };
}

// ── Satış karnesi ────────────────────────────────────────────────────────────

/** Satıştan sonra fiyat bundan az oynadıysa "başa baş" */
export const SALE_FLAT = 0.03;

export interface SaleCheck {
  ticker: string;
  label: string;
  date: string;
  qty: Decimal;
  price: Decimal;
  now: Decimal;
  /** Satıştan bugüne fiyat değişimi */
  since: Decimal;
  /** Aynı sürede S&P 500 */
  spx: Decimal | null;
  /** Satmasaydın bugünkü fark ($): artı ise satmamak daha iyiydi */
  missed: Decimal;
  verdict: "iyi" | "erken" | "notr";
}

export interface SalesReport {
  rows: SaleCheck[];
  /** Güncel fiyatı bulunamayan semboller */
  skipped: string[];
  missed: Decimal;
  good: number;
  early: number;
}

/**
 * Satılan hisse ve coinler sonra ne yaptı? Aynı gün aynı sembolün satışları birleştirilir. Bölünmelerde eski
 * işlemlerin adedi ve fiyatı defterde zaten düzeltildiği için (lib/splits.ts) fiyatlar doğrudan karşılaştırılır.
 */
export function salesReport(db: DB, scope: Scope, today: string): SalesReport {
  return memo(db, `satis-karnesi:${scopeKey(scope)}:${today}`, () => {
    const { txs, shares } = loadLedger(db);
    const book = new DbPriceBook(db);
    const m = new Map<string, { ticker: string; date: string; qty: Decimal; gross: Decimal }>();
    for (const r of replayLedger(txs).realizations) {
      const cls = classOf(r.ticker);
      if (cls !== "stock" && cls !== "crypto") continue;
      const w = weightOf(scope, r.accountId, r.date, shares);
      if (w.isZero()) continue;
      const k = `${r.ticker}|${r.date}`;
      const g = m.get(k) ?? { ticker: r.ticker, date: r.date, qty: ZERO, gross: ZERO };
      g.qty = g.qty.plus(r.qty.times(w));
      g.gross = g.gross.plus(r.qty.times(r.price).times(w));
      m.set(k, g);
    }
    const spx = db.select().from(benchmarks).orderBy(asc(benchmarks.date)).all().filter((x) => x.spxClose);
    const spxNow = spx.at(-1)?.spxClose;
    const skipped = new Set<string>();
    const rows: SaleCheck[] = [];
    for (const g of m.values()) {
      const p = book.priceOn(g.ticker, today);
      // Fiyatı artık gelmeyen (borsadan çıkmış, adı değişmiş) hisse için eski fiyatla hüküm verilmez
      if (!p || p.date < addDays(today, -10) || p.date <= g.date || g.gross.isZero()) {
        if (!p || p.date < addDays(today, -10)) skipped.add(tickerLabel(g.ticker));
        continue;
      }
      const price = g.gross.div(g.qty);
      const since = p.price.div(price).minus(1);
      const s0 = spx.findLast((x) => x.date <= g.date)?.spxClose;
      rows.push({
        ticker: g.ticker,
        label: tickerLabel(g.ticker),
        date: g.date,
        qty: g.qty,
        price,
        now: p.price,
        since,
        spx: s0 && spxNow ? D(spxNow).div(s0).minus(1) : null,
        missed: p.price.minus(price).times(g.qty),
        verdict: since.gt(SALE_FLAT) ? "erken" : since.lt(-SALE_FLAT) ? "iyi" : "notr",
      });
    }
    rows.sort((a, b) => (a.date === b.date ? a.ticker.localeCompare(b.ticker) : a.date < b.date ? 1 : -1));
    return {
      rows,
      skipped: [...skipped].sort(),
      missed: sum(rows.map((r) => r.missed)),
      good: rows.filter((r) => r.verdict === "iyi").length,
      early: rows.filter((r) => r.verdict === "erken").length,
    };
  });
}
