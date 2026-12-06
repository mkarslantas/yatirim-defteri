import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDb, type DB } from "@/lib/db/client";
import { copyOffsite, offsiteConfig, OFFSITE_FOLDER, pruneBackups } from "@/lib/db/backup";
import { backupJob } from "@/lib/jobs";
import { listNotifications } from "@/lib/today";

const tmp = () => mkdtempSync(path.join(os.tmpdir(), "ydf-off-"));
const opened: DB[] = [];
afterEach(() => {
  while (opened.length) opened.pop()!.$client.close();
});
const open = (f: string) => {
  const db = openDb(f);
  opened.push(db);
  return db;
};
const day = (d: Date) => d.toISOString().slice(0, 10);

describe("yedek döndürme", () => {
  it("son N gün + son M ayın birer yedeği kalır", () => {
    const dir = tmp();
    const start = new Date("2025-06-01T12:00:00Z");
    for (let i = 0; i < 400; i++) writeFileSync(path.join(dir, `portfolio-${day(new Date(start.getTime() + i * 86_400_000))}.db`), "");
    writeFileSync(path.join(dir, "elle-2025-06-01T10-00-00.db"), "");
    pruneBackups(dir, 30, 12);
    const left = readdirSync(dir).filter((f) => f.startsWith("portfolio-")).sort();
    // 400 gün: 2025-06-01 → 2026-07-05. Son 30 gün + 12 ayın son yedeği (Temmuz 2026'nınki zaten son 30 günde).
    expect(left.slice(-30)[0]).toBe("portfolio-2026-06-06.db");
    const monthly = left.slice(0, -30);
    expect(monthly).toEqual([
      "portfolio-2025-08-31.db",
      "portfolio-2025-09-30.db",
      "portfolio-2025-10-31.db",
      "portfolio-2025-11-30.db",
      "portfolio-2025-12-31.db",
      "portfolio-2026-01-31.db",
      "portfolio-2026-02-28.db",
      "portfolio-2026-03-31.db",
      "portfolio-2026-04-30.db",
      "portfolio-2026-05-31.db",
    ]);
    expect(readdirSync(dir)).toContain("elle-2025-06-01T10-00-00.db");
  });
});

describe("makine dışı kopya ayarı", () => {
  it("macOS'ta iCloud Drive varsa varsayılan oradadır", () => {
    const icloud = tmp();
    expect(offsiteConfig({}, icloud, "darwin").dir).toBe(path.join(icloud, OFFSITE_FOLDER));
    expect(offsiteConfig({}, path.join(icloud, "yok"), "darwin").dir).toBeNull();
    expect(offsiteConfig({}, icloud, "linux").dir).toBeNull();
  });
  it("BACKUP_COPY_DIR yolu ya da 'kapali' kazanır; ~ ev klasörüdür", () => {
    const icloud = tmp();
    expect(offsiteConfig({ BACKUP_COPY_DIR: "kapali" }, icloud, "darwin").dir).toBeNull();
    expect(offsiteConfig({ BACKUP_COPY_DIR: "/Volumes/Yedek" }, icloud, "darwin").dir).toBe("/Volumes/Yedek");
    expect(offsiteConfig({ BACKUP_COPY_DIR: "~/Yedek" }, icloud, "linux").dir).toBe(path.join(os.homedir(), "Yedek"));
    expect(offsiteConfig({ BACKUP_COPY_KEEP_DAYS: "7" }, icloud, "darwin").keepDays).toBe(7);
  });
});

describe("gece yedeği", () => {
  it("yerel yedek + doğrulanmış kopya yazar, geçici dosya kalmaz", () => {
    const dir = tmp();
    const db = open(path.join(dir, "p.db"));
    const env = { BACKUP_DIR: path.join(dir, "backups"), BACKUP_COPY_DIR: path.join(dir, "icloud", "Yedekler") };
    const r = backupJob(db, new Date("2026-12-06T01:00:00Z"), env);
    expect(path.basename(r.file)).toBe("portfolio-2026-12-06.db");
    expect(r.copy?.file).toBe(path.join(env.BACKUP_COPY_DIR, "portfolio-2026-12-06.db"));
    expect(readdirSync(env.BACKUP_COPY_DIR)).toEqual(["portfolio-2026-12-06.db"]);
    expect(r.copyError).toBeNull();
  });

  it("kopya yazılamazsa yerel yedek yine alınır ve bildirim düşer", () => {
    const dir = tmp();
    const db = open(path.join(dir, "p.db"));
    const blocker = path.join(dir, "dosya");
    writeFileSync(blocker, "");
    const env = { BACKUP_DIR: path.join(dir, "backups"), BACKUP_COPY_DIR: path.join(blocker, "alt") };
    const r = backupJob(db, new Date("2026-12-06T01:00:00Z"), env);
    expect(readdirSync(env.BACKUP_DIR)).toContain("portfolio-2026-12-06.db");
    expect(r.copy).toBeNull();
    expect(r.copyError).toBeTruthy();
    const notes = listNotifications(db);
    expect(notes.map((n) => n.kind)).toEqual(["yedek"]);
    // Aynı gün ikinci hata yeni bildirim yazmaz
    backupJob(db, new Date("2026-12-06T02:00:00Z"), env);
    expect(listNotifications(db)).toHaveLength(1);
  });

  it("bozuk kopya hedefe taşınmaz", () => {
    const dir = tmp();
    const bad = path.join(dir, "portfolio-2026-12-06.db");
    writeFileSync(bad, "bu bir sqlite dosyası değil");
    const target = path.join(dir, "hedef");
    mkdirSync(target);
    expect(() => copyOffsite(bad, target)).toThrow();
    expect(readdirSync(target)).toEqual([]);
  });
});
