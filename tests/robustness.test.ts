import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { isTradingDay } from "@/lib/engine";
import { restoreBackup, snapshotBackup } from "@/lib/db/backup";
import { applyMigrations } from "@/lib/db/client";
import * as s from "@/lib/db/schema";
import { FixtureProvider } from "@/lib/data/fixture";
import { syncPrices } from "@/lib/data/sync";
import { addDeposit, createAccount } from "@/lib/family-write";
import { addBesContribution, createBesContract } from "@/lib/bes";
import { addCash, addTransaction } from "@/lib/ledger-write";
import { DailyRetry } from "@/lib/retry";
import { catchUpSnapshots, rebuildSnapshots, scopeSeries } from "@/lib/snapshots";
import { taxReport } from "@/lib/tax";
import { writeNotifications } from "@/lib/today";
import { benchmarks, closeAll, emptyLedger, series, usAccount } from "./helpers";

afterEach(closeAll);
const FROM = "2026-10-28";

describe("fiyatı eksik sembol", () => {
  it("hesabın değeri grafikten düşmez; fiyat gelince aradaki günler de yazılır", async () => {
    const db = emptyLedger();
    const a = usAccount(db);
    createAccount(db, { name: "Nakit", kind: "CASH", owners: ["es"], openedAt: "2026-11-02", currency: "USD", openingCash: "5000" });
    addTransaction(db, { accountId: a, date: "2026-11-03", ticker: "MU", type: "BUY", qty: "10", price: "1000" });
    const base = { ...benchmarks(FROM, "2026-12-01"), MU: series(FROM, "2026-12-01", () => 1000) };
    await syncPrices(db, new FixtureProvider(base), { from: FROM });
    addTransaction(db, { accountId: a, date: "2026-11-18", ticker: "YENI", type: "BUY", qty: "1", price: "10" });
    rebuildSnapshots(db, { to: "2026-12-01" });
    const family = () => scopeSeries(db, { kind: "family" }, "USD").filter((p) => p.date >= "2026-11-04");
    expect(new Set(family().map((p) => p.value.toFixed(0)))).toEqual(new Set(["15000"]));
    const missing = () => db.select().from(s.accountSnapshots).where(eq(s.accountSnapshots.accountId, a)).all().filter((x) => x.date >= "2026-11-18").length;
    expect(missing()).toBe(0);

    await syncPrices(db, new FixtureProvider({ ...base, YENI: series(FROM, "2026-12-01", () => 10) }), { from: FROM });
    const r = catchUpSnapshots(db, new Date("2026-12-02T01:00:00Z"))!;
    expect(r.from).toBe("2026-11-17");
    expect(missing()).toBe(9);
    expect(family().at(-1)!.value.toFixed(0)).toBe("15010");
  });
});

describe("eski yedek", () => {
  it("geri yüklenince eksik göçler uygulanır", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "ydg-"));
    const db = emptyLedger();
    const backup = snapshotBackup(db.$client, dir);
    const old = new Database(backup.file);
    // 0006'dan önce alınmış yedek: o göç ve sonrakiler (hedefler tablosu) yok
    old.exec("DROP TABLE goals; ALTER TABLE cash_movements DROP COLUMN linked_tx_id; DELETE FROM __drizzle_migrations WHERE created_at >= 1798228081714");
    old.close();
    await restoreBackup(db.$client, db.$client.name, dir, backup.name);
    expect(() => db.select().from(s.cashMovements).all()).toThrow();
    applyMigrations(db);
    expect(db.select().from(s.cashMovements).all()).toEqual([]);
  });
});

describe("eşitleme denemeleri", () => {
  const min = 60_000;
  it("ağ yoksa ara açılır, saatte bire iner ve sürer", () => {
    const r = new DailyRetry();
    const waits: number[] = [];
    let now = 0;
    for (let i = 0; i < 7; i++) {
      expect(r.due("2026-12-01", now)).toBe(true);
      const next = r.record("2026-12-01", now, { ok: 0, failed: 5 })!;
      expect(r.due("2026-12-01", next - 1)).toBe(false);
      waits.push((next - now) / min);
      now = next;
    }
    expect(waits).toEqual([5, 10, 20, 40, 60, 60, 60]);
  });
  it("tek sembol alınamıyorsa üç denemeden sonra o gün biter; yeni günde yeniden başlar", () => {
    const r = new DailyRetry();
    expect(r.record("2026-12-01", 0, { ok: 9, failed: 1 })).toBe(5 * min);
    expect(r.record("2026-12-01", 5 * min, { ok: 9, failed: 1 })).toBe(15 * min);
    expect(r.record("2026-12-01", 15 * min, { ok: 9, failed: 1 })).toBeNull();
    expect(r.due("2026-12-01", 999 * min)).toBe(false);
    expect(r.due("2026-12-02", 999 * min)).toBe(true);
  });
});

describe("bildirim, vergi ve takvim", () => {
  it("aynı bankadaki iki mevduatın vadesi ayrı ayrı bildirilir", () => {
    const db = emptyLedger();
    const a = createAccount(db, { name: "Banka", kind: "BANK_DEPOSIT", owners: ["mustafa"], openedAt: "2026-11-02", currency: "TRY", openingCash: "200000" });
    for (const [principal, maturityDate] of [["40000", "2026-12-05"], ["50000", "2026-12-07"], ["60000", "2026-12-07"]]) addDeposit(db, { accountId: a, principal, ratePct: "40", startDate: "2026-11-03", maturityDate });
    const now = new Date("2026-12-01T10:00:00Z");
    writeNotifications(db, { now });
    writeNotifications(db, { now });
    expect(db.select().from(s.notifications).where(eq(s.notifications.kind, "vade")).all()).toHaveLength(3);
  });

  it("vergi dökümünde faiz geliri vardır, BES devlet katkısı yoktur", () => {
    const db = emptyLedger();
    const a = usAccount(db);
    addCash(db, { accountId: a, date: "2026-11-10", type: "INTEREST", amount: "12,50", note: "Nema geliri" });
    const bes = createBesContract(db, { ownerId: "mustafa", startDate: "2024-01-01", asOf: "2026-11-02", ownValue: "1.000" });
    addBesContribution(db, { accountId: bes, date: "2026-11-15", amount: "1.000" });
    expect(db.select().from(s.cashMovements).where(eq(s.cashMovements.accountId, bes)).all().map((c) => c.type)).toContain("INTEREST");
    const inc = taxReport(db, "mustafa", 2026).income;
    expect(inc.map((i) => [i.kind, i.net.toNumber(), i.detail])).toEqual([["Faiz", 12.5, "Nema geliri"]]);
  });

  it("geçmiş ve gelecek yılların borsa tatilleri işlem günü sayılmaz", () => {
    for (const d of ["2023-04-07", "2024-06-19", "2025-01-09", "2026-12-25", "2028-04-14"]) expect(isTradingDay(d), d).toBe(false);
    for (const d of ["2025-01-10", "2028-01-03"]) expect(isTradingDay(d), d).toBe(true);
  });
});
