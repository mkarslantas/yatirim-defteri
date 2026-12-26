import { afterEach, describe, expect, it } from "vitest";
import type { Quote } from "@/lib/data";
import { nextEarnings } from "@/lib/data/yahoo";
import { upsertBars } from "@/lib/data/sync";
import type { DB } from "@/lib/db/client";
import * as s from "@/lib/db/schema";
import { alarmLevels, dropSeries, levelStart, realizedVolSeries, tradingDays } from "@/lib/engine";
import { earningsSoon, korumaSettings, marketRisk, saveKorumaPlan, saveKorumaSettings, stockDrops, writeKorumaNotifications } from "@/lib/koruma";
import { addTransaction } from "@/lib/ledger-write";
import { pushKinds, setPushKinds } from "@/lib/push";
import { closeAll, emptyLedger, usAccount } from "./helpers";

afterEach(closeAll);

const DAYS = tradingDays("2025-06-02", "2026-12-11");
/** Verilen günün kapanışından sonra (NY 20:00) */
const after = (day: string) => new Date(`${day}T23:59:00.000Z`);
const put = (db: DB, ticker: string, f: (i: number, date: string) => number, days = DAYS) =>
  upsertBars(db, ticker, days.map((date) => ({ date, open: null, high: null, low: null, close: f(DAYS.indexOf(date), date), adjClose: null, volume: null })));
const notes = (db: DB) => db.select().from(s.notifications).all().filter((n) => n.kind === "koruma").map((n) => `${n.title} | ${n.body}`);
const N = DAYS.length;
const day = (back: number) => DAYS[N - 1 - back];
/** Sakin yükseliş; son 40 günde (istenirse) günlük ±%3 dalgayla %30 düşüş */
const index = (crash: boolean) => (i: number) => {
  const k = i - (N - 41);
  const base = 100 * Math.pow(1.0005, Math.min(i, N - 41));
  return crash && k > 0 ? base * (1 - 0.0075 * k) * (k % 2 ? 1.03 : 1) : base * (k > 0 ? Math.pow(1.0005, k) : 1);
};
const buy = (db: DB, ticker: string, date: string) => addTransaction(db, { accountId: usAccount(db, "2025-06-02", `${ticker} · Midas`), date, ticker, type: "BUY", qty: "1", price: "100" });

describe("alarm kademeleri", () => {
  it("açılma ve kapanma sınırı farklı; boş değer kademeyi değiştirmez", () => {
    expect(alarmLevels([null, 0.05, 0.1, 0.07, null, 0.21, 0.12, 0.09, 0.04], [0.1, 0.2], [0.05, 0.1])).toEqual([0, 0, 1, 1, 1, 2, 2, 1, 0]);
    // Tek günde iki kademe birden
    expect(alarmLevels([0.3, 0.01], [0.1, 0.2], [0.05, 0.1])).toEqual([2, 0]);
    expect(levelStart([0, 1, 0, 1, 1])).toBe(3);
    expect(levelStart([1, 0])).toBeNull();
    expect(levelStart([])).toBeNull();
  });

  it("zirveden düşüş ve oynaklık", () => {
    expect(dropSeries([100, 80, 120, 90])).toEqual([0, 1 - 0.8, 0, 0.25]);
    expect(dropSeries([200, 100, 90], 2)[2]).toBeCloseTo(0.1, 10);
    const v = realizedVolSeries([100, 110, 99, 108.9], 3);
    expect(v.slice(0, 3)).toEqual([null, null, null]);
    // Getiriler +%10, −%10, +%10: örneklem standart sapması 0,11547
    expect(v[3]).toBeCloseTo(0.11547 * Math.sqrt(252), 4);
  });
});

describe("Nasdaq risk durumu", () => {
  it("sakin yükselişte 0; çöküşte iki alarm birden, zirveden %20 kademesi", () => {
    const db = emptyLedger();
    put(db, "^IXIC", index(false));
    expect(marketRisk(db, after(day(0)))).toMatchObject({ level: 0, since: null, asOf: day(0) });
    put(db, "^IXIC", index(true));
    const m = marketRisk(db, after(day(0)));
    expect(m.level).toBe(2);
    expect(m.since! > day(40)).toBe(true);
    expect(m.alarms.map((a) => [a.key, a.level])).toEqual([["trend", 1], ["vol", 1], ["drop", 2], ["curve", 0]]);
    expect(m.alarms[0].value!).toBeLessThan(-0.03);
  });

  it("geçmiş yetersizse durum boş kalır", () => {
    const db = emptyLedger();
    put(db, "^IXIC", index(false), DAYS.slice(-120));
    expect(marketRisk(db, after(day(0))).level).toBeNull();
    expect(writeKorumaNotifications(db, new Map(), after(day(0)))).toBe(0);
  });

  it("gün içindeki yarım bar sayılmaz", () => {
    const db = emptyLedger();
    put(db, "^IXIC", (i) => (i === N - 1 ? 50 : index(false)(i)));
    expect(marketRisk(db, new Date(`${day(0)}T16:00:00.000Z`))).toMatchObject({ level: 0, asOf: day(1) });
    expect(marketRisk(db, after(day(0))).alarms.find((a) => a.key === "drop")!.level).toBe(2);
  });

  it("korku eğrisi üç kapanış ister", () => {
    const db = emptyLedger();
    put(db, "^VIX3M", () => 20);
    put(db, "^VIX", (i) => (i >= N - 2 ? 21 : 16));
    const curve = () => marketRisk(db, after(day(0))).alarms.find((a) => a.key === "curve")!;
    expect(curve()).toMatchObject({ level: 0, value: 1.05 });
    put(db, "^VIX", (i) => (i >= N - 3 ? 21 : 16));
    expect(curve()).toMatchObject({ level: 1, since: day(0) });
  });
});

describe("hisse alarmı", () => {
  it("zirve alış gününden başlar; ilk sınır ayardan gelir", () => {
    const db = emptyLedger();
    buy(db, "AAA", day(20));
    // Alıştan önce 300 idi: o zirve sayılmaz
    put(db, "AAA", (i) => (i < N - 21 ? 300 : i === N - 11 ? 120 : i > N - 11 ? 100 : 110));
    const [a] = stockDrops(db, { kind: "family" }, after(day(0)));
    expect(a).toMatchObject({ ticker: "AAA", peak: 120, peakDate: day(10), level: 0, stopPrice: 96 });
    expect(a.drop).toBeCloseTo(1 / 6, 10);
    saveKorumaSettings(db, { ...korumaSettings(db), stop: 0.15 });
    expect(stockDrops(db, { kind: "family" }, after(day(0)))[0]).toMatchObject({ level: 1, since: day(9) });
    expect(() => saveKorumaSettings(db, { ...korumaSettings(db), stop: 0.01 })).toThrow();
  });
});

describe("bildirimler", () => {
  it("ilk çalıştırma açık alarmları tek bildirimde özetler, tekrarlamaz", () => {
    const db = emptyLedger();
    setPushKinds(db, ["fiyat"]); // tür seçimini daha önce kaydetmiş kullanıcı
    buy(db, "AAA", day(60));
    put(db, "^IXIC", index(true));
    put(db, "AAA", (i) => (i > N - 11 ? 75 : 100));
    expect(writeKorumaNotifications(db, new Map(), after(day(0)))).toBe(1);
    expect(notes(db)[0]).toMatch(/^Kayıp alarmları açıldı \| .*Nasdaq: Yüksek risk.*AAA zirvesinden %25 aşağıda/);
    expect(pushKinds(db)).toEqual(["fiyat", "koruma"]);
    expect(writeKorumaNotifications(db, new Map(), after(day(0)))).toBe(0);
  });

  it("durum kötüleşince ve sakinleşince birer kez; hissede her kademe bir kez, planla", () => {
    const db = emptyLedger();
    buy(db, "AAA", day(60));
    saveKorumaPlan(db, "AAA", "Yarısını sat");
    put(db, "^IXIC", index(true));
    put(db, "AAA", (i) => (i > N - 6 ? 60 : i > N - 11 ? 78 : 100));
    // Düşüş başlamadan önce durum kaydı
    expect(writeKorumaNotifications(db, new Map(), after(day(45)))).toBe(0);
    for (let b = 44; b >= 0; b--) writeKorumaNotifications(db, new Map(), after(day(b)));
    const all = notes(db);
    const count = (re: RegExp) => all.filter((x) => re.test(x)).length;
    expect(count(/^Nasdaq risk durumu: Yüksek risk/)).toBe(1);
    expect(count(/^Nasdaq zirvesinden %10 düştü/)).toBe(1);
    expect(count(/^Nasdaq zirvesinden %20 düştü/)).toBe(1);
    expect(all.filter((x) => x.startsWith("AAA")).map((x) => x.split(" | ")[0])).toEqual(["AAA zirvesinden %22 düştü", "AAA zirvesinden %40 düştü"]);
    expect(all.find((x) => x.startsWith("AAA"))).toContain("Planın: Yarısını sat");
    expect(all.length).toBeLessThanOrEqual(6);

    put(db, "^IXIC", index(false));
    writeKorumaNotifications(db, new Map(), after(day(0)));
    expect(notes(db).at(-1)).toMatch(/^Nasdaq sakinleşti/);
  });

  it("kapatılan tür yazılmaz; ayar kaydetmek eski alarmı yeniden çaldırmaz", () => {
    const db = emptyLedger();
    buy(db, "AAA", day(60));
    put(db, "^IXIC", index(true));
    put(db, "AAA", (i) => (i > N - 11 ? 82 : 100));
    writeKorumaNotifications(db, new Map(), after(day(45)));
    saveKorumaSettings(db, { market: false, stock: true, earnings: true, stop: 0.15 }, after(day(0)));
    expect(writeKorumaNotifications(db, new Map(), after(day(0)))).toBe(0);
  });

  it("endeks verisi bir süre eksik kalırsa alarm yeniden çalmaz", () => {
    const db = emptyLedger();
    put(db, "^IXIC", index(true));
    writeKorumaNotifications(db, new Map(), after(day(0)));
    const n = notes(db).length;
    db.delete(s.priceBars).run();
    writeKorumaNotifications(db, new Map(), after(day(0)));
    put(db, "^IXIC", index(true));
    writeKorumaNotifications(db, new Map(), after(day(0)));
    expect(notes(db)).toHaveLength(n);
  });

  it("bilanço 5 gün kala bir kez; tarih oynasa da ikinci kez yazılmaz", () => {
    const db = emptyLedger();
    buy(db, "AAA", day(60));
    put(db, "AAA", () => 100);
    const q = (e: string | null) => new Map<string, Quote>([["AAA", { ticker: "AAA", last: 1, prevClose: null, changePct: null, marketState: null, time: null, currency: "USD", name: null, earnings: e }]]);
    const now = after("2026-12-10");
    expect(earningsSoon(["AAA"], q("2026-12-16T21:00:00.000Z"), now)).toEqual([]);
    expect(earningsSoon(["AAA", "BBB"], q("2026-12-15T21:00:00.000Z"), now)).toEqual([{ ticker: "AAA", date: "2026-12-15", days: 5 }]);
    expect(writeKorumaNotifications(db, q("2026-12-15T21:00:00.000Z"), now)).toBe(1);
    expect(writeKorumaNotifications(db, q("2026-12-14T21:00:00.000Z"), after("2026-12-11"))).toBe(0);
    expect(notes(db)[0]).toContain("AAA bilançosu yaklaşıyor");
  });

  it("geçmiş bilanço tarihi sıradaki sayılmaz", () => {
    const now = Date.parse("2026-12-10T00:00:00Z");
    expect(nextEarnings([new Date("2026-11-20T21:00:00Z"), undefined], now)).toBeNull();
    expect(nextEarnings([new Date("2026-11-20T21:00:00Z"), new Date("2027-02-20T21:00:00Z")], now)).toBe("2027-02-20T21:00:00.000Z");
  });
});
