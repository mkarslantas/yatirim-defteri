import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import * as s from "@/lib/db/schema";
import type { DB } from "@/lib/db/client";
import { FixtureProvider } from "@/lib/data/fixture";
import { syncPrices } from "@/lib/data/sync";
import { importMidas } from "@/lib/import/midas-import";
import { addTransaction } from "@/lib/ledger-write";
import { rebuildSnapshots, scopeSeries } from "@/lib/snapshots";
import { registerSplits } from "@/lib/splits";
import { splitFactor } from "@/lib/splits-ratio";
import { writeSplitNotifications } from "@/lib/today";
import { benchmarks, buyRow, closeAll, depositRow, emptyLedger, series, statement, usAccount } from "./helpers";

afterEach(closeAll);
const FROM = "2026-10-28";
const SPLIT = { date: "2026-11-23", ratio: "10" };
/** Bölünmeden önce 1000 $, sonra 100 $. `adjusted`: sağlayıcı geçmişi de 100 $'a çevirmiş */
const provider = (to: string, adjusted: boolean, splits = [SPLIT]) =>
  new FixtureProvider({ ...benchmarks(FROM, to), NVDA: series(FROM, to, (d) => (adjusted || d >= SPLIT.date ? 100 : 1000)) }, {}, {}, { NVDA: splits });
const setCreated = (db: DB, at: string) => db.update(s.transactions).set({ createdAt: at }).run();
const txs = (db: DB) => db.select().from(s.transactions).all().map((t) => [t.date, t.type, Number(t.qty), Number(t.price)]);
const values = (db: DB) => [...new Set(scopeSeries(db, { kind: "family" }, "USD").map((p) => p.value.toFixed(2)))];

describe("hisse bölünmesi", () => {
  it("oran tam kesre çevrilir; bölünüp ayrılma oranı adet değiştirmez", () => {
    expect(splitFactor("10")!.toString()).toBe("10");
    expect(splitFactor("0.3333333333333333")!.times(3).toDecimalPlaces(12).toString()).toBe("1");
    expect(splitFactor("1.5")!.toString()).toBe("1.5");
    expect(splitFactor("1.281")).toBeNull();
    expect(splitFactor("1")).toBeNull();
  });

  it("elde tutulan hisse bölününce adet ve geçmiş fiyat düzeltilir, değer düşmez", async () => {
    const db = emptyLedger();
    const a = usAccount(db);
    addTransaction(db, { accountId: a, date: "2026-11-03", ticker: "NVDA", type: "BUY", qty: "10", price: "1000" });
    setCreated(db, "2026-11-03T20:00:00.000Z");
    db.insert(s.priceAlerts).values({ ticker: "NVDA", direction: "down", level: "900", basePrice: "1000", createdAt: "2026-11-05T10:00:00.000Z" }).run();
    await syncPrices(db, provider("2026-11-20", false, []), { from: FROM });
    const r = await syncPrices(db, provider("2026-12-01", true), { from: FROM });
    expect(r.splits).toEqual([{ ticker: "NVDA", date: SPLIT.date, ratio: "10", trades: 1 }]);
    expect(r.backfilled).toEqual(["NVDA"]);
    expect(txs(db)).toEqual([["2026-11-03", "BUY", 100, 100]]);
    rebuildSnapshots(db, { to: "2026-12-01" });
    expect(values(db).filter((v) => v !== "0.00")).toEqual(["10000.00"]);
    const alert = db.select().from(s.priceAlerts).get()!;
    expect([Number(alert.level), Number(alert.basePrice)]).toEqual([90, 100]);
    expect(writeSplitNotifications(db, r.splits)).toBe(1);
    expect(db.select().from(s.notifications).where(eq(s.notifications.kind, "bolunme")).get()!.title).toBe("NVDA: 1 hisse 10 hisseye bölündü");
    // İkinci eşitlemede yeniden uygulanmaz
    const again = await syncPrices(db, provider("2026-12-02", true), { from: FROM });
    expect([again.splits, again.backfilled]).toEqual([[], []]);
    expect(txs(db)).toEqual([["2026-11-03", "BUY", 100, 100]]);
  });

  it("bölünmeden sonra eklenen eski tarihli alım: o günün gerçek fiyatıysa düzeltilir, düzeltilmiş fiyatsa kalır", async () => {
    const db = emptyLedger();
    const a = usAccount(db);
    addTransaction(db, { accountId: a, date: "2026-11-03", ticker: "NVDA", type: "BUY", qty: "1", price: "990" });
    addTransaction(db, { accountId: a, date: "2026-11-04", ticker: "NVDA", type: "BUY", qty: "10", price: "101" });
    addTransaction(db, { accountId: a, date: "2026-11-05", ticker: "NVDA", type: "OPEN", qty: "7", price: "100" });
    setCreated(db, "2026-12-01T10:00:00.000Z");
    await syncPrices(db, provider("2026-12-01", true), { from: FROM });
    expect(txs(db)).toEqual([["2026-11-03", "BUY", 10, 99], ["2026-11-04", "BUY", 10, 101], ["2026-11-05", "OPEN", 7, 100]]);
    // Bölünme kayıtlıyken eklenen yeni işlem de bir kez denetlenir
    addTransaction(db, { accountId: a, date: "2026-11-06", ticker: "NVDA", type: "BUY", qty: "2", price: "1000" });
    await syncPrices(db, provider("2026-12-02", true), { from: FROM });
    expect(txs(db).at(-1)).toEqual(["2026-11-06", "BUY", 20, 100]);
  });

  it("bölünme bilgisi alınamazsa fiyatlar da yazılmaz, sonraki eşitlemede tamamlanır", async () => {
    const db = emptyLedger();
    const a = usAccount(db);
    addTransaction(db, { accountId: a, date: "2026-11-03", ticker: "NVDA", type: "BUY", qty: "10", price: "1000" });
    setCreated(db, "2026-11-03T20:00:00.000Z");
    await syncPrices(db, provider("2026-11-20", false, []), { from: FROM });
    const broken = provider("2026-12-01", true);
    broken.splits = async () => {
      throw new Error("ağ yok");
    };
    const r = await syncPrices(db, broken, { from: FROM });
    expect(Object.keys(r.failed)).toEqual(["NVDA"]);
    expect(txs(db)[0][2]).toBe(10);
    await syncPrices(db, provider("2026-12-01", true), { from: FROM });
    expect(txs(db)[0][2]).toBe(100);
  });

  it("sağlayıcı bölünmeyi geç listelerse birkaç gün sonra uygulanır", async () => {
    const db = emptyLedger();
    const a = usAccount(db);
    addTransaction(db, { accountId: a, date: "2026-11-03", ticker: "NVDA", type: "BUY", qty: "10", price: "1000" });
    setCreated(db, "2026-11-03T20:00:00.000Z");
    await syncPrices(db, provider("2026-11-20", false, []), { from: FROM });
    expect((await syncPrices(db, provider("2026-11-23", true, []), { from: FROM })).splits).toEqual([]);
    expect((await syncPrices(db, provider("2026-11-24", true), { from: FROM })).splits).toHaveLength(1);
    expect(txs(db)[0][2]).toBe(100);
  });

  it("içe aktarılan işlemler zaten düzeltilmiş yazılır, eşitleme ikinci kez düzeltmez", async () => {
    const db = emptyLedger();
    const a = usAccount(db);
    const st = statement("2026-11", { cash: "998,50", positions: ["NVDA|Nvidia|10|$100,00|$0,00|$1.000,00"], trades: [buyRow("04/11/26 22:58", "NVDA", "1", "1.000,00", "1.000,00")], cashRows: [depositRow("03/11/26 18:16", "2.000,00")] });
    const r = importMidas(db, a, [st], { NVDA: [SPLIT] });
    expect(r.mismatches).toEqual([]);
    expect(r.splitsApplied).toEqual([{ ticker: "NVDA", ...SPLIT, trades: 1 }]);
    registerSplits(db, "NVDA", [SPLIT]);
    await syncPrices(db, provider("2026-12-01", true), { from: FROM });
    expect(txs(db)).toEqual([["2026-11-04", "BUY", 10, 100]]);
  });
});
