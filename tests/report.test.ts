import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { addCryptoTx } from "@/lib/crypto";
import { FixtureProvider } from "@/lib/data/fixture";
import { syncPrices } from "@/lib/data/sync";
import { openDb, type DB } from "@/lib/db/client";
import * as s from "@/lib/db/schema";
import { D, tradingDays, type ScopePoint } from "@/lib/engine";
import { createAccount } from "@/lib/family-write";
import { commentPayload, defaultMonth, monthLabel, monthResult, monthWindow, monthlyReport, prevMonth, reportMonths, writeMonthNotification } from "@/lib/report";
import { runSeed } from "@/lib/seed/run";
import { rebuildSnapshots } from "@/lib/snapshots";

const pt = (date: string, value: number, flow = 0, opening = 0): ScopePoint => ({ date, value: D(value), flow: D(flow), opening: D(opening) });

describe("aylık rapor: pencere ve getiri", () => {
  const series = [pt("2026-09-29", 90), pt("2026-09-30", 100), pt("2026-10-01", 105), pt("2026-10-15", 160, 50), pt("2026-10-30", 165), pt("2026-11-02", 170)];

  it("ay başı = önceki ayın son kaydı, ay sonu = ayın son kaydı", () => {
    expect(monthWindow(series, "2026-10")).toEqual({ base: 1, end: 4 });
    // İlk ay: ay başı ayın ilk kaydı
    expect(monthWindow(series, "2026-09")).toEqual({ base: 0, end: 1 });
    expect(monthWindow(series, "2026-12")).toBeNull();
  });

  it("para girişi getiriye sayılmaz: 100 → 165, 50 giriş → 15 getiri, %10", () => {
    const r = monthResult(series, monthWindow(series, "2026-10")!);
    expect(r.vStart.toNumber()).toBe(100);
    expect(r.vEnd.toNumber()).toBe(165);
    expect(r.netFlow.toNumber()).toBe(50);
    expect(r.profit.toNumber()).toBe(15);
    expect(r.pct.toNumber()).toBe(0.1);
  });

  it("ay adları ve varsayılan ay", () => {
    expect(monthLabel("2026-11")).toBe("Kasım 2026");
    expect(prevMonth("2026-01")).toBe("2025-12");
    expect(defaultMonth(["2026-12", "2026-11", "2026-10"], "2026-12-06")).toBe("2026-11");
    expect(defaultMonth(["2026-12"], "2026-12-06")).toBe("2026-12");
    expect(defaultMonth([], "2026-12-06")).toBeNull();
  });
});

const opened: DB[] = [];
afterAll(() => opened.forEach((d) => d.$client.close()));

/** BTC Ekim sonuna kadar 90.000 $, Kasım'dan itibaren 99.000 $ (+%10); kur sabit 40. */
async function fresh() {
  const db = openDb(path.join(mkdtempSync(path.join(os.tmpdir(), "ydr-")), "p.db"));
  opened.push(db);
  runSeed(db, path.join(__dirname, "..", "seed"));
  const days = tradingDays("2026-08-28", "2026-12-02");
  const bar = (v: (d: string) => number) => days.map((d) => ({ date: d, open: v(d), high: v(d), low: v(d), close: v(d), adjClose: v(d), volume: 1 }));
  await syncPrices(db, new FixtureProvider({ "GC=F": bar(() => 4000), "USDTRY=X": bar(() => 40), "BTC-USD": bar((d) => (d < "2026-11-01" ? 90000 : 99000)) }), {
    from: "2026-08-28",
    extra: ["BTC-USD"],
  });
  const a = createAccount(db, { name: "Kripto", kind: "CRYPTO", owner: "mustafa", openedAt: "2026-09-01" });
  await addCryptoTx(db, { accountId: a, date: "2026-09-10", coin: "BTC", type: "OPEN", qty: "0,5" }, null);
  rebuildSnapshots(db, { to: "2026-12-02" });
  return { db, account: a };
}

describe("aylık rapor: veritabanından", () => {
  it("Kasım: 0,5 BTC 45.000 $ → 49.500 $, getiri +%10; TL'de 1.800.000 → 1.980.000", async () => {
    const { db, account } = await fresh();
    const fam = { kind: "family" } as const;
    expect(reportMonths(db, fam).slice(0, 2)).toEqual(["2026-12", "2026-11"]);

    const r = monthlyReport(db, fam, "USD", "2026-11", "2026-12-06")!;
    expect(r.complete).toBe(true);
    expect(r.startDate).toBe("2026-10-30");
    expect(r.endDate).toBe("2026-11-30");
    expect(r.main.vStart.toNumber()).toBe(45000);
    expect(r.main.vEnd.toNumber()).toBe(49500);
    expect(r.main.profit.toNumber()).toBe(4500);
    expect(r.main.pct.toNumber()).toBe(0.1);
    expect(r.other!.vEnd.toNumber()).toBe(1_980_000);

    // Dağılım: tamamı kripto
    expect(r.classes.map((c) => [c.key, c.shareEnd])).toEqual([["crypto", 1]]);
    // Varlık: BTC +%10
    expect(r.assets[0].label).toBe("BTC");
    expect(r.assets[0].pct.toNumber()).toBe(0.1);
    expect(r.assets[0].value.toNumber()).toBe(49500);
    // Hesap: tek hesap, getirisi ailenin getirisi
    expect(r.accounts.map((x) => [x.id, x.result.profit.toNumber()])).toEqual([[account, 4500]]);
    // Kişiler: yalnız Mustafa'nın payı var
    expect(r.people.map((p) => [p.id, p.result.profit.toNumber()])).toEqual([["mustafa", 4500]]);
    // Ekim'de fiyat değişmedi
    expect(r.prev!.pct.toNumber()).toBe(0);
    // Örnek defterdeki 4 Kasım işlemleri: 4 alım, 2 satış (TSLA 10 × 389,45 + 23,48… × 389,79)
    expect(r.activity.buys.n).toBe(4);
    expect(r.activity.sells.n).toBe(2);
    expect(r.activity.sells.amount.toDecimalPlaces(2).toNumber()).toBe(D(10).times(389.45).plus(D("23.484117333").times(389.79)).toDecimalPlaces(2).toNumber());

    // Claude'a giden veri yuvarlanmış sayılar
    const p = commentPayload(r);
    expect(p.toplam.getiri).toBe(4500);
    expect(p.toplam.getiriOrani).toBe(0.1);
    expect(p.enCokYukselen).toEqual([{ varlik: "BTC", degisim: 0.1 }]);
  });

  it("ay sonu bildirimi yeni ayın ilk kaydından sonra bir kez yazılır", async () => {
    const { db } = await fresh();
    // Aralık'ın ilk kaydı (1 Ara) var → Kasım raporu hazır
    expect(writeMonthNotification(db, new Date("2026-12-02T20:00:00Z"))).toBe(true);
    expect(writeMonthNotification(db, new Date("2026-12-03T20:00:00Z"))).toBe(false);
    const n = db.select().from(s.notifications).all().filter((x) => x.kind === "rapor");
    expect(n.map((x) => x.title)).toEqual(["Kasım 2026 raporu hazır"]);
    expect(n[0].body).toContain("+%10,00");
    // Ocak'ta değer kaydı yokken (Aralık son kayıt) bildirim yazılmaz
    expect(writeMonthNotification(db, new Date("2027-01-01T08:00:00Z"))).toBe(false);
  });
});
