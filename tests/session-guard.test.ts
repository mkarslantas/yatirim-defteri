import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LOCK_MS, MAX_FAILS, WINDOW_MS, clearFails, lockedFor, recordFail } from "@/lib/login-limit";

const APP = path.join(__dirname, "..", "app");

describe("sunucu işlemleri oturum ister", () => {
  const files = readdirSync(APP).filter((f) => /actions\.ts$/.test(f));
  it("işlem dosyaları bulundu", () => expect(files.length).toBeGreaterThan(5));
  for (const f of files) {
    it(`${f}: her işlemin ilk satırı requireSession()`, () => {
      const lines = readFileSync(path.join(APP, f), "utf8").split("\n");
      const missing: string[] = [];
      lines.forEach((l, i) => {
        const m = l.match(/^export async function (\w+)/);
        if (m && lines[i + 1]?.trim() !== "await requireSession();") missing.push(m[1]);
      });
      expect(missing).toEqual([]);
    });
  }
});

describe("yanlış şifre sınırı", () => {
  it(`${MAX_FAILS}. yanlış denemede kilitlenir, süre dolunca açılır`, () => {
    const k = "test-1";
    const t0 = 1_000_000;
    for (let i = 1; i < MAX_FAILS; i++) expect(recordFail(k, t0 + i)).toBe(false);
    expect(lockedFor(k, t0 + MAX_FAILS)).toBe(0);
    expect(recordFail(k, t0 + MAX_FAILS)).toBe(true);
    expect(lockedFor(k, t0 + MAX_FAILS + 1)).toBeGreaterThan(0);
    expect(lockedFor(k, t0 + MAX_FAILS + LOCK_MS + 1)).toBe(0);
  });
  it("eski yanlışlar unutulur; doğru giriş sayacı sıfırlar", () => {
    const k = "test-2";
    for (let i = 0; i < MAX_FAILS - 1; i++) recordFail(k, i);
    expect(recordFail(k, WINDOW_MS + 10)).toBe(false);
    for (let i = 0; i < MAX_FAILS - 1; i++) recordFail("test-3", i);
    clearFails("test-3");
    expect(recordFail("test-3", 10)).toBe(false);
  });
});
