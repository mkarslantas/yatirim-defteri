import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { count } from "drizzle-orm";
import { expect, it } from "vitest";
import { openDb } from "@/lib/db/client";
import * as s from "@/lib/db/schema";
import { runSeed } from "@/lib/seed/run";
import { rebuildSnapshots } from "@/lib/snapshots";

it("fiyatı hiç olmayan sembol varken değer kaydı yazılmaz (sıfır değer kaydedilmez)", () => {
  const db = openDb(path.join(mkdtempSync(path.join(os.tmpdir(), "ydf-")), "p.db"));
  runSeed(db, path.join(__dirname, "..", "seed"));
  const r = rebuildSnapshots(db, { to: "2026-09-04" })!;
  expect(r.rows).toBe(0);
  expect(r.blockedFrom).toBe("2026-08-31");
  expect(r.missing).toContain("NVDA");
  expect(db.select({ n: count() }).from(s.accountSnapshots).get()!.n).toBe(0);
  db.$client.close();
});
