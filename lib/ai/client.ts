import { existsSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { and, eq, gte, lt, sql } from "drizzle-orm";
import type { DB } from "../db/client";
import { aiUsage, appSettings } from "../db/schema";
import { istanbulToday } from "../family-write";

export type Feature = "ask" | "analysis" | "vision" | "news" | "porttech" | "rapor";

/** Varsayılan model (§1). `ANTHROPIC_MODEL` ile değişir. */
export const MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";

/** ABD doları / 1M token. Bilinmeyen modelde Opus fiyatı (üst sınır) kullanılır. */
const PRICES: Record<string, { input: number; output: number }> = {
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-opus-5-5": { input: 4, output: 20 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
};

export class AiError extends Error {}

let client: Anthropic | null = null;

/** `ant auth login` oturumu: ~/.config/anthropic/credentials/*.json (SDK bunu kendisi okur). */
function hasAntProfile() {
  const dir = process.env.ANTHROPIC_CONFIG_DIR || (process.platform === "win32" ? path.join(process.env.APPDATA ?? "", "Anthropic") : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "anthropic"));
  try {
    const creds = path.join(dir, "credentials");
    return existsSync(creds) && readdirSync(creds).some((f) => f.endsWith(".json"));
  } catch {
    return false;
  }
}

/** Anahtar ya da `ant` oturumu yoksa false: özellikler "kurulum gerekli" uyarısı gösterir. */
export function aiConfigured() {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE || hasAntProfile());
}

export function getClient(): Anthropic {
  if (!aiConfigured()) throw new AiError("Claude bağlantısı yok. Mac'te Terminal'de `ant auth login` çalıştırın ya da .env.local dosyasına ANTHROPIC_API_KEY ekleyin.");
  client ??= new Anthropic();
  return client;
}

export function costOf(model: string, input: number, output: number) {
  const p = PRICES[model] ?? PRICES["claude-opus-5-5"];
  return (input * p.input + output * p.output) / 1_000_000;
}

/** Günlük sınır; null = sınırsız (varsayılan). */
export function limitFor(db: DB, feature: Feature): number | null {
  const v = db.select().from(appSettings).where(eq(appSettings.key, `ai.limit.${feature}`)).get()?.value;
  const n = v != null && v !== "" ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Sınır koyar; null sınırı kaldırır. */
export function setLimit(db: DB, feature: Feature, n: number | null) {
  if (n == null) {
    db.delete(appSettings).where(eq(appSettings.key, `ai.limit.${feature}`)).run();
    return;
  }
  const value = String(Math.max(0, Math.min(500, Math.round(n))));
  db.insert(appSettings).values({ key: `ai.limit.${feature}`, value }).onConflictDoUpdate({ target: appSettings.key, set: { value } }).run();
}

export function usedToday(db: DB, feature: Feature, day = istanbulToday()) {
  return db.select().from(aiUsage).where(and(eq(aiUsage.date, day), eq(aiUsage.feature, feature))).get()?.count ?? 0;
}

/** Sınır konmuşsa ve dolduysa AiError. Sayaç başarılı çağrıdan sonra `recordUsage` ile artar. */
export function checkQuota(db: DB, feature: Feature) {
  const limit = limitFor(db, feature);
  if (limit != null && usedToday(db, feature) >= limit) throw new AiError(`Bugünkü hakkın doldu (${limit}/${limit}). Yarın yenilenir; sınırı Analiz sayfasından değiştirebilirsin.`);
}

export interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
}

/** Bir özelliğin günlük sayacını ve harcamasını yazar. `calls=0` ile yalnız harcama eklenir (yeniden deneme). */
export function recordUsage(db: DB, feature: Feature, model: string, u: Usage, calls = 1) {
  const input = u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
  const cost = costOf(model, u.input_tokens + (u.cache_creation_input_tokens ?? 0) * 1.25 + (u.cache_read_input_tokens ?? 0) * 0.1, u.output_tokens);
  const day = istanbulToday();
  db.insert(aiUsage)
    .values({ date: day, feature, count: calls, inputTokens: input, outputTokens: u.output_tokens, costUsd: cost })
    .onConflictDoUpdate({
      target: [aiUsage.date, aiUsage.feature],
      set: {
        count: sql`${aiUsage.count} + ${calls}`,
        inputTokens: sql`${aiUsage.inputTokens} + ${input}`,
        outputTokens: sql`${aiUsage.outputTokens} + ${u.output_tokens}`,
        costUsd: sql`${aiUsage.costUsd} + ${cost}`,
      },
    })
    .run();
}

/** Bu ayın (İstanbul) toplam harcaması ve özellik başına sayım. */
export function monthSpend(db: DB, day = istanbulToday()) {
  const from = day.slice(0, 8) + "01";
  const [y, m] = day.split("-").map(Number);
  const to = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-01`;
  const rows = db.select().from(aiUsage).where(and(gte(aiUsage.date, from), lt(aiUsage.date, to))).all();
  const byFeature = new Map<string, { count: number; cost: number }>();
  for (const r of rows) {
    const x = byFeature.get(r.feature) ?? { count: 0, cost: 0 };
    byFeature.set(r.feature, { count: x.count + r.count, cost: x.cost + r.costUsd });
  }
  return { total: rows.reduce((a, r) => a + r.costUsd, 0), byFeature };
}

/** Sunucu taraflı yedek model (ret durumunda); Sonnet 5.5 için önerilen "default" biçimi. */
export const FALLBACK = { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } as const;
