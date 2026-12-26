import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { count } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { openDb, type DB } from "@/lib/db/client";
import * as s from "@/lib/db/schema";
import { FixtureProvider } from "@/lib/data/fixture";
import { checkTickers, syncPrices } from "@/lib/data/sync";
import type { Bar } from "@/lib/data/provider";
import { tradingDays } from "@/lib/engine";
import { runSeed } from "@/lib/seed/run";
import { catchUpSnapshots, rebuildSnapshots, scopeSeries } from "@/lib/snapshots";
import { periodFromSeries } from "@/lib/engine";

const SEED = path.join(__dirname, "..", "seed");
const TICKERS = ["SMH", "NVDA", "AMD", "TSLA", "GOOGL", "PLTR", "CEG", "EOSE", "CLS", "AMZN", "NASA", "RKLB", "SPCX", "MU", "TEM", "ORCL", "META", "NBIS", "BE"];
const DAYS = tradingDays("2026-08-28", "2026-12-02");

/** Sabit fiyatlı sentetik seri: her sembol 100 $, kur 40 → 42 doğrusal. */
const flat = (v: number): Bar[] => DAYS.map((date) => ({ date, open: v, high: v, low: v, close: v, adjClose: v, volume: 1 }));
const bars: Record<string, Bar[]> = Object.fromEntries(TICKERS.map((t) => [t, flat(100)]));
bars["^GSPC"] = flat(6000);
bars["^NDX"] = flat(21000);
bars["^IXIC"] = flat(19000);
bars["GC=F"] = flat(4000);
bars["^VIX"] = flat(16);
bars["^VIX3M"] = flat(18);
bars["QQQM"] = flat(250);
bars["USDTRY=X"] = DAYS.map((date, i) => ({ date, open: null, high: null, low: null, close: 40 + (2 * i) / (DAYS.length - 1), adjClose: null, volume: null }));

const opened: DB[] = [];
afterEach(() => {
  while (opened.length) opened.pop()!.$client.close();
});
const fresh = () => {
  const db = openDb(path.join(mkdtempSync(path.join(os.tmpdir(), "ydf-")), "p.db"));
  opened.push(db);
  runSeed(db, SEED);
  return db;
};

describe("fiyat eşitleme ve değer kayıtları (kayıtlı veriyle, ağsız)", () => {
  it("seed sembolleri ve kıyaslar doldurulur; kur ve kıyas tabloları türetilir", async () => {
    const db = fresh();
    const rep = await syncPrices(db, new FixtureProvider(bars), { from: "2026-08-28" });
    expect(rep.failed).toEqual({});
    expect(Object.keys(rep.updated)).toHaveLength(TICKERS.length + 8);
    expect(db.select({ n: count() }).from(s.fxRates).get()!.n).toBe(DAYS.length);
    expect(db.select({ n: count() }).from(s.benchmarks).get()!.n).toBe(DAYS.length);
  });

  it("bir sembol bulunamazsa diğerleri devam eder ve rapor edilir", async () => {
    const db = fresh();
    const { NASA: _n, ...partial } = bars;
    void _n;
    const rep = await syncPrices(db, new FixtureProvider(partial), { from: "2026-08-28" });
    expect(Object.keys(rep.failed)).toEqual(["NASA"]);
    const chk = await checkTickers(new FixtureProvider(partial), ["NVDA", "NASA"]);
    expect(chk.missing).toEqual(["NASA"]);
  });

  it("kayıt başlangıcından sonra borsaya giren sembol her eşitlemede 'geriye dolduruldu' sayılmaz", async () => {
    const db = fresh();
    // NASA, kayıt başlangıcından iki hafta sonra işlem görmeye başlamış gibi
    const late = { ...bars, NASA: bars.NASA.slice(10) };
    const first = await syncPrices(db, new FixtureProvider(late), { from: "2026-08-28" });
    expect(first.backfilled).toEqual([]);
    const again = await syncPrices(db, new FixtureProvider(late), { from: "2026-08-28" });
    expect(again.backfilled).toEqual([]);
    // Daha eski fiyatlar sonradan gelirse yine geriye doldurma sayılır
    const full = await syncPrices(db, new FixtureProvider(bars), { from: "2026-08-28" });
    expect(full.backfilled).toEqual(["NASA"]);
  });

  it("ilk kayıt 31 Ağustos; kayıtlar tekrar hesaplanınca değişmez", async () => {
    const db = fresh();
    await syncPrices(db, new FixtureProvider(bars), { from: "2026-08-28" });
    const r = rebuildSnapshots(db, { to: "2026-12-02" })!;
    expect(r.from).toBe("2026-08-31");
    expect(r.missing).toEqual([]);
    const first = db.select().from(s.accountSnapshots).orderBy(s.accountSnapshots.date).all();
    expect(first[0].date).toBe("2026-08-31");
    rebuildSnapshots(db, { to: "2026-12-02" });
    const again = db.select().from(s.accountSnapshots).orderBy(s.accountSnapshots.date).all();
    const strip = (rows: typeof first) => rows.map(({ createdAt: _c, ...x }) => (void _c, x));
    expect(strip(again)).toEqual(strip(first));
  });

  it("eksik günler telafi edilir", async () => {
    const db = fresh();
    await syncPrices(db, new FixtureProvider(bars), { from: "2026-08-28" });
    rebuildSnapshots(db, { to: "2026-11-20" });
    const r = catchUpSnapshots(db, new Date("2026-12-02T22:00:00Z"))!;
    expect(r.from).toBe("2026-11-20");
    expect(r.to).toBe("2026-12-02");
    const n = db.select({ n: count() }).from(s.accountSnapshots).get()!.n;
    expect(n).toBe(tradingDays("2026-08-31", "2026-12-02").length);
  });

  it("sabit fiyatta kâr = satışların K/Z'si + nakit; açılışlar kâr sayılmaz", async () => {
    const db = fresh();
    await syncPrices(db, new FixtureProvider(bars), { from: "2026-08-28" });
    rebuildSnapshots(db, { to: "2026-12-02" });
    const series = scopeSeries(db, { kind: "family" }, "USD");
    const all = periodFromSeries(series, "ALL")!;
    // Açılış 08-29 OPEN'ları baz; sonraki OPEN'lar (36,27 adet × 100 $ ... ) açılış eklenen
    const laterOpenQty = 1.35922892 + 13.830276485 + 10.592014522 + 10 + 10 + 6.530510811;
    expect(all.openingAdded.toNumber()).toBeCloseTo(laterOpenQty * 100, 6);
    // Fiyat değişmediği için tek kâr kaynağı: alış-satış farkı 100 $'a karşı, ve seed ADJUST (dış akış).
    expect(all.netFlow.toNumber()).toBeCloseTo(-0.196, 2);
  });

  it("TL gösterimde her gün kendi kuruyla çevrilir", async () => {
    const db = fresh();
    await syncPrices(db, new FixtureProvider(bars), { from: "2026-08-28" });
    rebuildSnapshots(db, { to: "2026-12-02" });
    const usd = scopeSeries(db, { kind: "family" }, "USD");
    const tl = scopeSeries(db, { kind: "family" }, "TRY");
    expect(tl[0].value.div(usd[0].value).toNumber()).toBeCloseTo(40 + 2 / (DAYS.length - 1), 6);
    expect(tl[tl.length - 1].value.div(usd[usd.length - 1].value).toNumber()).toBeCloseTo(42, 6);
    expect(scopeSeries(db, { kind: "owner", ownerId: "es" }, "TRY")).toEqual([]);
  });

  it("geçmişe tarihli işlem: önceki fiyatlar çekilir, değer kayıtları o günden yazılır", async () => {
    const db = fresh();
    const late = Object.fromEntries(Object.entries(bars).map(([t, b]) => [t, b.filter((x) => x.date >= "2026-11-02")]));
    await syncPrices(db, new FixtureProvider(late), { from: "2026-11-02" });
    // Sıradan eşitleme: ilk bar from'a yakınsa geçmiş yeniden istenmez.
    const again = await syncPrices(db, new FixtureProvider(bars), { from: "2026-10-30", backfillOnly: true });
    expect(again.updated).toEqual({});
    const rep = await syncPrices(db, new FixtureProvider(bars), { from: "2026-08-28", backfillOnly: true });
    expect(rep.backfilled).toContain("NVDA");
    expect(rep.backfilled).toContain("USDTRY=X");
    const first = db.select().from(s.priceBars).orderBy(s.priceBars.date).get()!;
    expect(first.date).toBe("2026-08-28");
  });
});
