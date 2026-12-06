import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { NewsRaw } from "@/lib/data";
import { FixtureProvider } from "@/lib/data/fixture";
import { openDb, type DB } from "@/lib/db/client";
import {
  MARKET_QUERY,
  heldByWeight,
  mergeNews,
  newsJob,
  readNews,
  type Haber,
} from "@/lib/news";
import { runSeed } from "@/lib/seed/run";

const opened: DB[] = [];
afterAll(() => opened.forEach((d) => d.$client.close()));

const now = new Date("2026-12-06T12:00:00Z");
const n = (id: string, hoursAgo: number, tickers: string[] = []): NewsRaw => ({
  id,
  title: `title ${id}`,
  publisher: "Reuters",
  link: `https://example.com/${id}`,
  time: new Date(now.getTime() - hoursAgo * 3600_000).toISOString(),
  tickers,
});

describe("mergeNews", () => {
  it("ilgili hisseler ağırlık sırasıyla; sembolsüz haber sorgulanan hisseye; eski çeviri korunur; 3 günden eskiler düşer", () => {
    const old: Haber[] = [
      {
        ...n("a", 2, ["MU"]),
        ilgili: ["MU"],
        baslik: "Türkçe a",
        etiket: [{ sembol: "MU", ton: "olumlu" }],
      },
      { ...n("z", 100), ilgili: [] },
    ];
    const m = mergeNews(
      old,
      [
        {
          query: "NVDA",
          items: [n("a", 2, ["MU", "NVDA", "AAPL"]), n("b", 1)],
        },
        { query: MARKET_QUERY, items: [n("c", 3, ["AAPL"])] },
      ],
      ["NVDA", "MU"],
      now,
    );
    expect(m.map((h) => h.id)).toEqual(["b", "a", "c"]);
    const a = m.find((h) => h.id === "a")!;
    expect(a.ilgili).toEqual(["NVDA", "MU"]);
    expect(a.baslik).toBe("Türkçe a");
    expect(m.find((h) => h.id === "b")!.ilgili).toEqual(["NVDA"]);
    expect(m.find((h) => h.id === "c")!.ilgili).toEqual([]);
  });
});

describe("newsJob", () => {
  it("elindeki hisseler ve piyasa için çeker, saklar (Claude kapalı)", async () => {
    const db = openDb(
      path.join(mkdtempSync(path.join(os.tmpdir(), "yda-")), "p.db"),
    );
    opened.push(db);
    runSeed(db, path.join(__dirname, "..", "seed"));
    const held = heldByWeight(db);
    expect(held.length).toBeGreaterThan(0);
    const t = held[0];
    const p = new FixtureProvider(
      {},
      {},
      { [t]: [n("x", 1)], [MARKET_QUERY]: [n("y", 2)] },
    );
    const r = await newsJob(db, p, now, { ai: false, rss: false });
    expect(r.fetched).toBe(2);
    const items = readNews(db);
    expect(items.map((h) => [h.id, h.ilgili])).toEqual([
      ["x", [t]],
      ["y", []],
    ]);
  });
});
