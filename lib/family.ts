import { and, asc, desc, eq, lt } from "drizzle-orm";
import type { DB } from "./db/client";
import { loadLedger } from "./db/ledger";
import { DbPriceBook } from "./db/pricebook";
import { accountOwners, accountSnapshots, accounts, benchmarks, goldPriceOverrides, instruments, owners } from "./db/schema";
import { SYMBOLS } from "./data/provider";
import { isExchangeTicker } from "./data/sync";
import {
  ASSET_CLASSES,
  D,
  Decimal,
  GOLD_UNITS,
  GRAMS_PER_TROY_OUNCE,
  ZERO,
  addDays,
  benchmarkChange,
  classOf,
  computeAccountSnapshots,
  daysBetween,
  depositCycles,
  periodFromSeries,
  rateOn,
  replayLedger,
  sameAsAll,
  sum,
  valueDeposit,
  weightOf,
  type AssetClass,
  type Currency,
  type PeriodKey,
  type Parts,
  type Scope,
} from "./engine";
import { istanbulToday } from "./family-write";
import { money } from "./format";
import { liveQuotes } from "./quotes";
import { goldSpread, loadDeposits, openingMode, scopeSeries } from "./snapshots";

export const CLASS_LABELS: Record<AssetClass, { label: string; color: string; href: string }> = {
  stock: { label: "Hisse", color: "#5aa2ff", href: "/hisse-portfoy" },
  gold: { label: "Altın", color: "#f5b14c", href: "/altin" },
  deposit: { label: "Mevduat", color: "#a78bfa", href: "/mevduat" },
  fund: { label: "Fon", color: "#34d399", href: "/fonlar" },
  bes: { label: "BES", color: "#e879f9", href: "/bes" },
  crypto: { label: "Kripto", color: "#22d3ee", href: "/kripto" },
  cash: { label: "Nakit", color: "#8a95ad", href: "/hesaplar" },
};

export const KIND_HREF: Record<string, string> = {
  BROKER_US: "/hisse-portfoy",
  CRYPTO: "/kripto",
  BANK_DEPOSIT: "/mevduat",
  GOLD: "/altin",
  FUND: "/fonlar",
  BES: "/bes",
  CASH: "/hesaplar",
};

export type AccountRow = typeof accounts.$inferSelect;
export interface OwnerTag {
  id: string;
  short: string;
  color: string;
  shareBp: number;
}

/** Hesap → sahipleri (güncel paylarla). */
export function accountOwnersMap(db: DB, onDate: string): Map<string, OwnerTag[]> {
  const os = new Map(db.select().from(owners).all().map((o) => [o.id, o]));
  const rows = db.select().from(accountOwners).all().filter((r) => r.effectiveFrom <= onDate);
  const latest = new Map<string, string>();
  for (const r of rows) if (!latest.has(r.accountId) || r.effectiveFrom > latest.get(r.accountId)!) latest.set(r.accountId, r.effectiveFrom);
  const m = new Map<string, OwnerTag[]>();
  for (const r of rows) {
    if (r.effectiveFrom !== latest.get(r.accountId)) continue;
    const o = os.get(r.ownerId);
    if (!o) continue;
    m.set(r.accountId, [...(m.get(r.accountId) ?? []), { id: o.id, short: o.short, color: o.color, shareBp: r.shareBp }]);
  }
  // Hesap henüz açılmadıysa (gelecek tarihli pay) en erken paylar
  for (const r of db.select().from(accountOwners).all())
    if (!m.has(r.accountId)) {
      const o = os.get(r.ownerId);
      if (o) m.set(r.accountId, [{ id: o.id, short: o.short, color: o.color, shareBp: r.shareBp }]);
    }
  return m;
}

/** Formlar için hesap listesi: kapsamdaki hesaplar önce, sahip etiketiyle. */
export function accountChoices(db: DB, scope: Scope, kinds?: string[]) {
  const day = istanbulToday();
  const { shares } = loadLedger(db);
  const om = accountOwnersMap(db, day);
  return db
    .select()
    .from(accounts)
    .orderBy(asc(accounts.name))
    .all()
    .filter((a) => !a.archived && (!kinds || kinds.includes(a.kind)))
    .map((a) => ({
      id: a.id,
      name: a.name,
      kind: a.kind,
      currency: a.currency,
      owners: (om.get(a.id) ?? []).map((o) => ({ short: o.short, color: o.color })),
      inScope: !weightOf(scope, a.id, day, shares).isZero(),
      solo: (om.get(a.id) ?? []).length === 1,
    }))
    // Önce formun asıl türü (ör. altın formunda altın hesabı), sonra kapsamdaki, sonra tek sahipli hesaplar
    .sort((a, b) => {
      const k = (x: { kind: string }) => (kinds ? kinds.indexOf(x.kind) : 0);
      return k(a) - k(b) || Number(b.inScope) - Number(a.inScope) || Number(b.solo) - Number(a.solo);
    })
    .map((a) => ({ id: a.id, name: a.name, kind: a.kind, currency: a.currency, owners: a.owners, inScope: a.inScope }));
}

/**
 * Canlı fiyat defteri: veritabanındaki kapanışlar + bugünün canlı fiyatları (hisse, GC=F, USDTRY),
 * `today` gününe bindirilmiş. Böylece anlık değer, değer kayıtlarıyla aynı motordan çıkar.
 */
export async function liveBook(db: DB, today: string) {
  const { txs } = loadLedger(db);
  const tickers = [...new Set(txs.map((t) => t.ticker).filter(isExchangeTicker)), SYMBOLS.gold];
  const live = await liveQuotes(db, tickers);
  const book = new DbPriceBook(db, goldSpread(db));
  for (const [t, q] of live.quotes) {
    if (t === SYMBOLS.usdtry) book.overlay("USDTRY", today, q.last);
    else book.overlay(t, today, q.last);
  }
  const usdTry = book.fxOn(today)?.v ?? null;
  return { book, live, usdTry };
}

export interface LiveAccount {
  account: AccountRow;
  owners: OwnerTag[];
  weight: Decimal;
  value: Decimal;
  parts: Parts;
  /** Son değer kaydından bu yana değişim (akış ve açılış hariç), hesap para biriminde */
  change: Decimal;
  lastSnapshot: string | null;
  missing: string[];
}

/** Kapsamdaki her hesabın anlık değeri (pay uygulanmamış, hesap para biriminde). */
export function liveAccounts(db: DB, scope: Scope, book: DbPriceBook, today: string): LiveAccount[] {
  const ledger = loadLedger(db);
  const deps = loadDeposits(db);
  const om = accountOwnersMap(db, today);
  const mode = openingMode(db);
  const out: LiveAccount[] = [];
  for (const a of db.select().from(accounts).orderBy(asc(accounts.name)).all()) {
    const weight = weightOf(scope, a.id, today, ledger.shares);
    if (weight.isZero()) continue;
    const prev = db
      .select()
      .from(accountSnapshots)
      .where(and(eq(accountSnapshots.accountId, a.id), lt(accountSnapshots.date, today)))
      .orderBy(desc(accountSnapshots.date))
      .get();
    const [row] = computeAccountSnapshots(
      { id: a.id, currency: a.currency },
      [today],
      { txs: ledger.txs, cash: ledger.cash, deposits: deps, prices: book, openingMode: mode },
      prev?.date,
    );
    if (a.archived && row.value.isZero()) continue;
    const change = prev ? row.value.minus(prev.valueNative).minus(row.netFlow).minus(row.openingAdded) : ZERO;
    out.push({ account: a, owners: om.get(a.id) ?? [], weight, value: row.value, parts: row.parts, change, lastSnapshot: prev?.date ?? null, missing: row.missing });
  }
  return out;
}

export interface PeriodPair {
  key: PeriodKey;
  label: string;
  startDate: string;
  TRY: { profit: Decimal; pct: Decimal } | null;
  USD: { profit: Decimal; pct: Decimal } | null;
  bench: { usdtry: Decimal | null; gold: Decimal | null; ndx: Decimal | null };
}

export interface Overview {
  today: string;
  currency: Currency;
  usdTry: Decimal | null;
  delayed: boolean;
  asOf: string | null;
  total: { TRY: Decimal | null; USD: Decimal | null };
  change: { TRY: Decimal | null; USD: Decimal | null; pct: Decimal | null };
  /** Son kaydedilmiş işlem gününün hareketi (hafta sonu / tatil ve piyasa açılmadan önce gösterilir) */
  lastDay: { date: string; TRY: Decimal; USD: Decimal | null; pct: Decimal | null } | null;
  allocation: { key: AssetClass; label: string; color: string; value: number; display: Decimal }[];
  byOwner: { id: string; short: string; color: string; value: Decimal; pct: Decimal }[];
  periods: PeriodPair[];
  series: Record<string, number | string>[];
  upcoming: { kind: "deposit" | "fund"; title: string; detail: string; href: string; date: string }[];
  accounts: (LiveAccount & { display: Decimal | null })[];
  missing: string[];
}

const LABEL: Partial<Record<PeriodKey, string>> = { MTD: "Ay başından", YTD: "Yıl başından", ALL: "Kayıttan beri" };

/** Genel Bakış (§9.0): kapsamdaki tüm birikim, gösterim biriminde ve diğer birimde. */
export async function getOverview(db: DB, scope: Scope, currency: Currency): Promise<Overview> {
  const today = istanbulToday();
  const { book, live, usdTry } = await liveBook(db, today);
  const accs = liveAccounts(db, scope, book, today);

  const conv = (v: Decimal, from: Currency, to: Currency): Decimal | null =>
    from === to ? v : !usdTry ? null : from === "USD" ? v.times(usdTry) : v.div(usdTry);
  const totalIn = (to: Currency, pick: (a: LiveAccount) => Decimal) => {
    let t = ZERO;
    for (const a of accs) {
      const c = conv(pick(a).times(a.weight), a.account.currency, to);
      if (c === null) return null;
      t = t.plus(c);
    }
    return t;
  };
  const total = { TRY: totalIn("TRY", (a) => a.value), USD: totalIn("USD", (a) => a.value) };
  const chTRY = totalIn("TRY", (a) => a.change);
  const chUSD = totalIn("USD", (a) => a.change);
  const base = total.TRY && chTRY ? total.TRY.minus(chTRY) : null;

  const shown = currency === "USD" || !usdTry ? (usdTry ? "USD" : "TRY") : "TRY";
  const allocation = ASSET_CLASSES.map((k) => {
    const v = accs.reduce<Decimal>((s, a) => s.plus(conv(a.parts[k].times(a.weight), a.account.currency, shown) ?? ZERO), ZERO);
    return { key: k, ...CLASS_LABELS[k], value: v.toNumber(), display: v };
  });
  const allocTotal = allocation.reduce((t, x) => t + Math.max(0, x.value), 0);
  const allocShown = allocation.filter((x) => x.value > allocTotal * 0.0005);

  const ownerRows = db.select().from(owners).orderBy(asc(owners.sort)).all();
  const { shares } = loadLedger(db);
  const byOwnerRaw = ownerRows.map((o) => {
    const v = accs.reduce<Decimal>(
      (s, a) => s.plus(conv(a.value.times(weightOf({ kind: "owner", ownerId: o.id }, a.account.id, today, shares)), a.account.currency, shown) ?? ZERO),
      ZERO,
    );
    return { id: o.id, short: o.short, color: o.color, value: v };
  });
  const ownerTotal = sum(byOwnerRaw.map((o) => o.value));
  const byOwner = byOwnerRaw.map((o) => ({ ...o, pct: ownerTotal.isZero() ? ZERO : o.value.div(ownerTotal) }));

  // Dönem kartları: TL ve USD ayrı serilerden (her gün kendi kuruyla)
  const sTRY = scopeSeries(db, scope, "TRY");
  const sUSD = scopeSeries(db, scope, "USD");
  const merged = sameAsAll(sTRY);
  const keys: PeriodKey[] = merged ? ["MTD", "ALL"] : ["MTD", "YTD", "ALL"];
  const bench = db.select().from(benchmarks).orderBy(asc(benchmarks.date)).all();
  const fxCol = bench.filter((b) => b.usdtry).map((b) => ({ date: b.date, close: b.usdtry! }));
  const goldCol = bench.filter((b) => b.usdtry && b.xauUsd).map((b) => ({ date: b.date, close: D(b.xauUsd!).times(b.usdtry!).div(GRAMS_PER_TROY_OUNCE) }));
  const ndxCol = bench.filter((b) => b.ndxClose).map((b) => ({ date: b.date, close: b.ndxClose! }));
  const end = sTRY[sTRY.length - 1]?.date;
  const periods: PeriodPair[] = keys.flatMap((k) => {
    const t = periodFromSeries(sTRY, k);
    const u = periodFromSeries(sUSD, k);
    if (!t && !u) return [];
    const start = (t ?? u)!.startDate;
    return [
      {
        key: k,
        label: merged && k === "ALL" ? "Yıl başından · kayıttan beri" : LABEL[k]!,
        startDate: start,
        TRY: t && { profit: t.profit, pct: t.pct },
        USD: u && { profit: u.profit, pct: u.pct },
        bench: {
          usdtry: benchmarkChange(fxCol, start, end!),
          gold: benchmarkChange(goldCol, start, end!),
          ndx: benchmarkChange(ndxCol, start, end!),
        },
      },
    ];
  });

  const dayMove = (sr: typeof sTRY) => {
    const [prev, last] = sr.slice(-2);
    if (!prev || !last) return null;
    const ch = last.value.minus(prev.value).minus(last.flow).minus(last.opening);
    const b = prev.value.plus(Decimal.max(last.flow, 0)).plus(last.opening);
    return { date: last.date, ch, pct: b.gt(0) ? ch.div(b) : null };
  };
  const dT = dayMove(sTRY);
  const dU = dayMove(sUSD);
  const lastDay = dT ? { date: dT.date, TRY: dT.ch, USD: dU && dU.date === dT.date ? dU.ch : null, pct: dT.pct } : null;

  const disp = shown === "USD" ? sUSD : sTRY;
  const series = disp.map((p) => {
    const row: Record<string, number | string> = { date: p.date, value: p.value.toDecimalPlaces(2).toNumber(), f: p.flow.toNumber(), o: p.opening.toNumber() };
    if (p.parts) for (const k of ASSET_CLASSES) row[k] = Math.max(0, p.parts[k].toDecimalPlaces(0).toNumber());
    else row.stock = p.value.toDecimalPlaces(0).toNumber();
    return row;
  });
  // Bugünün canlı noktası: değer kayıtları iş günü kapanışında yazılır; bugün eklenen hesap (ör. BES)
  // ve günün hareketi grafikte de görünsün. Yeni hesap "zaten vardı", kalan fark para girişi sayılır.
  const lastRow = series[series.length - 1];
  const liveTotal = total[shown];
  const liveChange = shown === "USD" ? chUSD : chTRY;
  if (liveTotal && liveChange && (!lastRow || String(lastRow.date) < today)) {
    let opening = ZERO;
    for (const a of accs) if (!a.lastSnapshot) opening = opening.plus(conv(a.value.times(a.weight), a.account.currency, shown) ?? ZERO);
    const prev = lastRow ? D(lastRow.value as number) : ZERO;
    const flow = liveTotal.minus(prev).minus(liveChange).minus(opening);
    const row: Record<string, number | string> = {
      date: today,
      value: liveTotal.toDecimalPlaces(2).toNumber(),
      f: flow.abs().lt(0.5) ? 0 : flow.toDecimalPlaces(2).toNumber(),
      o: opening.toDecimalPlaces(2).toNumber(),
      live: 1,
    };
    for (const x of allocation) row[x.key] = Math.max(0, Math.round(x.value));
    series.push(row);
  }

  const upcoming: Overview["upcoming"] = [
    ...depositsView(db, scope, today).rows
      .filter((d) => d.daysLeft <= 30 && !d.daily)
      .map((d) => ({
        kind: "deposit" as const,
        title: `${d.accountName} · ${money(d.principal.times(d.weight), d.currency, 0)}`,
        detail: d.daysLeft <= 0 ? "Vadesi doldu: yenile ya da kapat" : `${d.daysLeft} gün sonra vade${d.autoRenew ? " (otomatik yenilenir)" : ""}`,
        href: "/mevduat",
        date: d.maturityDate,
      })),
    ...holdingsView(db, scope, book, usdTry, today, "fund").rows
      .filter((f) => f.stale)
      .map((f) => ({ kind: "fund" as const, title: `${f.code} fon fiyatı eski`, detail: `Son fiyat ${f.priceDate ?? "yok"}`, href: "/fonlar", date: f.priceDate ?? "" })),
  ].sort((a, b) => (a.date < b.date ? -1 : 1));

  return {
    today,
    currency: shown,
    usdTry,
    delayed: live.delayed,
    asOf: live.asOf,
    total,
    change: { TRY: chTRY, USD: chUSD, pct: base && !base.isZero() && chTRY ? chTRY.div(base) : null },
    lastDay,
    allocation: allocShown,
    byOwner,
    periods,
    series,
    upcoming,
    accounts: accs.map((a) => ({ ...a, display: conv(a.value.times(a.weight), a.account.currency, shown) })),
    missing: [...new Set(accs.flatMap((a) => a.missing))],
  };
}

// ---------------------------------------------------------------- Altın ve fon pozisyonları

export interface HoldingRow {
  ticker: string;
  code: string;
  label: string;
  fundType: string | null;
  accountIds: string[];
  qty: Decimal;
  costTry: Decimal;
  costUsd: Decimal | null;
  avgTry: Decimal;
  price: Decimal | null;
  priceDate: string | null;
  priceManual: boolean;
  stale: boolean;
  valueTry: Decimal;
  valueUsd: Decimal | null;
  pnlTry: Decimal;
  pnlUsd: Decimal | null;
  pnlPct: Decimal;
}

/** Hafta içi gün farkı (TEFAS iş günü yaklaşığı). */
function businessDaysBetween(from: string, to: string): number {
  let n = 0;
  for (let d = from; d < to; d = addDays(d, 1)) {
    const w = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (w !== 0 && w !== 6) n++;
  }
  return n;
}

/**
 * Altın (§9.16) ya da fon (§9.18) pozisyonları, kapsam payıyla birleşik.
 * Maliyet TL; USD maliyet her lotun alış günü kuruyla.
 */
export function holdingsView(db: DB, scope: Scope, book: DbPriceBook, usdTry: Decimal | null, today: string, cls: "gold" | "fund") {
  const ledger = loadLedger(db);
  const fx = book.fx.map((r) => ({ date: r.date, rate: r.v }));
  const meta = new Map(db.select().from(instruments).all().map((i) => [i.ticker, i]));
  // Altın sayfası TL birimleri gösterir; altın kripto (XAUT) Kripto sayfasında
  const result = replayLedger(ledger.txs.filter((t) => classOf(t.ticker) === cls && (cls !== "gold" || t.ticker.startsWith("XAU_"))));

  const agg = new Map<string, { qty: Decimal; costTry: Decimal; costUsd: Decimal | null; accountIds: Set<string> }>();
  for (const p of result.positions.values()) {
    const w = weightOf(scope, p.accountId, today, ledger.shares);
    if (w.isZero()) continue;
    const a = agg.get(p.ticker) ?? { qty: ZERO, costTry: ZERO, costUsd: ZERO, accountIds: new Set<string>() };
    a.qty = a.qty.plus(p.qty.times(w));
    a.costTry = a.costTry.plus(p.cost.times(w));
    if (a.costUsd)
      try {
        a.costUsd = a.costUsd.plus(sum(p.lots.map((l) => l.qty.times(l.price).div(rateOn(fx, l.date)))).times(w));
      } catch {
        a.costUsd = null; // o tarih için kur yok
      }
    a.accountIds.add(p.accountId);
    agg.set(p.ticker, a);
  }
  const overrides = new Set(
    cls === "gold"
      ? db
          .select()
          .from(goldPriceOverrides)
          .all()
          .filter((r) => r.date === today)
          .map((r) => r.unit)
      : [],
  );

  const rows: HoldingRow[] = [...agg.entries()].map(([ticker, a]) => {
    const p = book.priceOn(ticker, today);
    const price = p?.price ?? null;
    const valueTry = price ? a.qty.times(price) : ZERO;
    const pnlTry = price ? valueTry.minus(a.costTry) : ZERO;
    const valueUsd = usdTry ? valueTry.div(usdTry) : null;
    const code = cls === "fund" ? ticker.slice(6) : ticker;
    const m = meta.get(ticker);
    return {
      ticker,
      code,
      label: cls === "gold" ? (GOLD_UNITS[ticker]?.label ?? ticker) : (m?.name ?? code),
      fundType: m?.fundType ?? null,
      accountIds: [...a.accountIds],
      qty: a.qty,
      costTry: a.costTry,
      costUsd: a.costUsd,
      avgTry: a.qty.isZero() ? ZERO : a.costTry.div(a.qty),
      price,
      priceDate: p?.date ?? null,
      priceManual: overrides.has(ticker),
      stale: cls === "fund" && (!p || businessDaysBetween(p.date, today) > 3),
      valueTry,
      valueUsd,
      pnlTry,
      pnlUsd: valueUsd && a.costUsd ? valueUsd.minus(a.costUsd) : null,
      pnlPct: a.costTry.isZero() ? ZERO : pnlTry.div(a.costTry),
    };
  });
  rows.sort((x, y) => y.valueTry.comparedTo(x.valueTry));
  const realized = sum(
    result.realizations.map((r) => r.pnl.times(weightOf(scope, r.accountId, today, ledger.shares))),
  );
  return {
    rows,
    totalTry: sum(rows.map((r) => r.valueTry)),
    costTry: sum(rows.map((r) => r.costTry)),
    pnlTry: sum(rows.map((r) => r.pnlTry)),
    realizedTry: realized,
  };
}

// ---------------------------------------------------------------- Mevduat (§9.17)

export interface DepositViewRow {
  id: number;
  accountId: string;
  accountName: string;
  owners: OwnerTag[];
  currency: Currency;
  principal: Decimal;
  rate: Decimal;
  withholding: Decimal;
  startDate: string;
  maturityDate: string;
  daysLeft: number;
  termDays: number;
  netInterest: Decimal;
  value: Decimal;
  maturityNet: Decimal;
  autoRenew: boolean;
  isOpening: boolean;
  weight: Decimal;
  /** Günlük kazandıran hesap: 1 günlük vade, her gün kendiliğinden yenilenir */
  daily: boolean;
  /** İlk yatırılan anapara ve ilk başlangıç (yenilemelerden önce) */
  firstPrincipal: Decimal;
  firstStart: string;
}

export function depositsView(db: DB, scope: Scope, today: string) {
  const { shares } = loadLedger(db);
  const accs = new Map(db.select().from(accounts).all().map((a) => [a.id, a]));
  const om = accountOwnersMap(db, today);
  const rows: DepositViewRow[] = [];
  for (const d of loadDeposits(db)) {
    if (d.status !== "ACTIVE") continue;
    const w = weightOf(scope, d.accountId, today, shares);
    if (w.isZero()) continue;
    const cycles = depositCycles(d, today);
    const cur = cycles[cycles.length - 1];
    const v = valueDeposit(cur, today);
    const a = accs.get(d.accountId)!;
    rows.push({
      id: Number(d.id),
      accountId: d.accountId,
      accountName: a.name,
      owners: om.get(d.accountId) ?? [],
      currency: a.currency,
      principal: D(cur.principal),
      rate: D(d.rateAnnual),
      withholding: D(d.withholdingRate),
      startDate: cur.startDate,
      maturityDate: cur.maturityDate,
      daysLeft: Math.round((Date.parse(cur.maturityDate) - Date.parse(today)) / 86_400_000),
      termDays: Math.round((Date.parse(cur.maturityDate) - Date.parse(cur.startDate)) / 86_400_000),
      netInterest: v.netInterest,
      value: v.value,
      maturityNet: v.maturityNet,
      autoRenew: d.autoRenew,
      isOpening: d.isOpening,
      weight: w,
      daily: d.autoRenew && daysBetween(d.startDate, d.maturityDate) <= 1,
      firstPrincipal: D(d.principal),
      firstStart: d.startDate,
    });
  }
  rows.sort((a, b) => (a.maturityDate < b.maturityDate ? -1 : 1));
  return { rows };
}

/** Hisse formu için kişiler ve hisse hesapları (kişinin sahibi olduğu, arşivlenmemiş). */
export function stockPeople(db: DB) {
  const day = istanbulToday();
  const om = accountOwnersMap(db, day);
  const brokers = db.select().from(accounts).orderBy(asc(accounts.name)).all().filter((a) => a.kind === "BROKER_US" && !a.archived);
  return db
    .select()
    .from(owners)
    .orderBy(asc(owners.sort))
    .all()
    .map((o) => ({
      id: o.id,
      name: o.name,
      short: o.short,
      color: o.color,
      accounts: brokers
        .filter((a) => (om.get(a.id) ?? []).some((x) => x.id === o.id))
        .map((a) => ({ id: a.id, name: (om.get(a.id) ?? []).length > 1 ? `${a.name} (ortak)` : a.name })),
    }));
}
