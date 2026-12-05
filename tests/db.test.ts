import { mkdtempSync, writeFileSync, cpSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { count } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { openDb, type DB } from "@/lib/db/client";
import { backupDb, listBackups, pruneBackups, restoreBackup, snapshotBackup, verifyBackup } from "@/lib/db/backup";
import { loadLedger } from "@/lib/db/ledger";
import * as s from "@/lib/db/schema";
import { cashBalance, replayLedger, totalRealized, ShareError } from "@/lib/engine";
import { runSeed } from "@/lib/seed/run";

const SEED = path.join(__dirname, "..", "seed");
const ACC = "mustafa-us-broker";
const tmp = () => mkdtempSync(path.join(os.tmpdir(), "ydf-"));
const opened: DB[] = [];
const open = (f: string) => {
  const db = openDb(f);
  opened.push(db);
  return db;
};
afterEach(() => {
  while (opened.length) opened.pop()!.$client.close();
});

const noTime = <T extends { createdAt: string }>(r: T) => ({ ...r, createdAt: undefined });
const dump = (db: DB) =>
  JSON.stringify({
    tx: db.select().from(s.transactions).all().map(noTime),
    cash: db.select().from(s.cashMovements).all().map(noTime),
    owners: db.select().from(s.accountOwners).all(),
    instruments: db.select().from(s.instruments).all(),
  });

describe("seed içe aktarma", () => {
  it("seed sonrası defter §12 ile tutar ve nakit 20,00 $", () => {
    const db = open(path.join(tmp(), "p.db"));
    const rep = runSeed(db, SEED);
    expect(rep.transactionsInserted).toBe(40);
    expect(rep.adjustments).toHaveLength(1);
    expect(Number(rep.adjustments[0].amount)).toBeCloseTo(-0.2, 2);
    const l = loadLedger(db);
    expect(totalRealized(replayLedger(l.txs)).toNumber()).toBeCloseTo(-1789.21, 2);
    expect(cashBalance(ACC, l.txs, l.cash).toNumber()).toBe(20);
  });

  it("iki kez çalıştırmak aynı veritabanını verir", () => {
    const db = open(path.join(tmp(), "p.db"));
    runSeed(db, SEED);
    const first = dump(db);
    const rep = runSeed(db, SEED);
    expect(rep.transactionsInserted).toBe(0);
    expect(rep.adjustments).toEqual([]);
    expect(dump(db)).toBe(first);
  });

  it("pay toplamı %100 olmayan ortak hesap reddedilir ve hiçbir şey yazılmaz", () => {
    const dir = tmp();
    cpSync(SEED, path.join(dir, "seed"), { recursive: true });
    const owners = {
      owners: [{ id: "a", name: "A", short: "Ben", color: "#000", sort: 1 }],
      accounts: [{ id: "x", name: "X", kind: "GOLD", currency: "TRY", opened_at: "2026-01-01", owners: [{ owner_id: "a", share: 0.6 }] }],
      display_currency_default: "TRY",
      scope_default: "family",
    };
    writeFileSync(path.join(dir, "seed", "owners.json"), JSON.stringify(owners));
    const db = open(path.join(dir, "p.db"));
    expect(() => runSeed(db, path.join(dir, "seed"))).toThrow(ShareError);
    expect(db.select({ n: count() }).from(s.accounts).get()!.n).toBe(0);
  });
});

describe("yedekleme", () => {
  it("yedek alınır, doğrulanır ve geri yüklenince aynı defteri verir", () => {
    const dir = tmp();
    const db = open(path.join(dir, "p.db"));
    runSeed(db, SEED);
    const file = backupDb(db.$client, path.join(dir, "backups"), "2026-12-03");
    expect(verifyBackup(file).ok).toBe(true);

    const restored = open(file);
    expect(dump(restored)).toBe(dump(db));
  });

  it("açık uygulama bağlantısıyla geri yükleme: önce ara yedek alınır, bağlantı geri yüklenen veriyi görür", async () => {
    const dir = tmp();
    const live = path.join(dir, "p.db");
    const db = open(live);
    runSeed(db, SEED);
    const before = dump(db);
    const bdir = path.join(dir, "backups");
    const snap = snapshotBackup(db.$client, bdir);
    expect(snap.kind).toBe("Elle");
    db.delete(s.cashMovements).run();
    expect(dump(db)).not.toBe(before);

    const r = await restoreBackup(db.$client, live, bdir, snap.name);
    expect(dump(db)).toBe(before);
    expect(listBackups(bdir).map((b) => b.kind).sort()).toEqual(["Elle", "Geri yükleme öncesi"]);
    expect(r.safety).toMatch(/^geri-yukleme-oncesi-/);
    await expect(restoreBackup(db.$client, live, bdir, "../p.db")).rejects.toThrow("Geçersiz");
  });

  it("30 günden eski yedekler silinir", () => {
    const dir = tmp();
    for (let d = 1; d <= 35; d++) writeFileSync(path.join(dir, `portfolio-2026-01-${String(d).padStart(2, "0")}.db`), "");
    writeFileSync(path.join(dir, "notlar.txt"), "");
    const removed = pruneBackups(dir, 30);
    expect(removed).toHaveLength(5);
    expect(readdirSync(dir)).toHaveLength(31);
  });
});
