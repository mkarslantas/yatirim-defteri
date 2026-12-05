import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { AiError, checkQuota } from "./ai/client";
import { structured } from "./ai/call";
import { textsOf, unknownNumbers } from "./ai/validateNumbers";
import type { DB } from "./db/client";
import { analyses, owners } from "./db/schema";
import type { Currency, Scope } from "./engine";
import { classShares, evaluateRules, getRules } from "./rules";
import { getOverview } from "./family";
import { getPorttech } from "./porttech";
import { getRisk } from "./risk";
import { scopeKey } from "./prefs";
import { sectorLabel } from "./sectors";

const r2 = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const r4 = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10000) / 10000);

/** §9.5 payload: tüm sayılar burada, deterministik koddan. Oranlar kesir (0,337 = %33,7). */
export async function buildPayload(db: DB, scope: Scope, currency: Currency) {
  const [risk, tech, overview] = await Promise.all([getRisk(db, scope, currency), getPorttech(db, scope, currency), getOverview(db, scope, currency).catch(() => null)]);
  const p = risk.portfolio;
  const classes = scope.kind === "family" && overview ? classShares(overview.allocation) : null;
  const violations = evaluateRules(getRules(db, scope), risk, classes);
  const techBy = new Map(tech.rows.map((r) => [r.ticker, r]));
  const riskBy = new Map(risk.positions.map((r) => [r.ticker, r]));
  const owner = scope.kind === "owner" ? db.select().from(owners).where(eq(owners.id, scope.ownerId)).get() : null;

  const positions = p.positions
    .filter((x) => x.value.gt(0))
    .map((x) => {
      const t = techBy.get(x.ticker);
      const rk = riskBy.get(x.ticker);
      return {
        ticker: x.ticker,
        weight: r4(rk?.weight ?? x.weight.toNumber()),
        valueUsd: r2(x.value.toNumber()),
        todayPct: r4(x.todayPct?.toNumber()),
        pnlUsd: r2(x.unrealized.toNumber()),
        pnlPct: r4(x.unrealizedPct.toNumber()),
        sector: rk?.sector ? sectorLabel(rk.sector) : null,
        beta: r2(rk?.beta),
        fromHigh52: r4(rk?.fromHigh),
        trend: t?.trend ? { score: t.trend.score, label: t.trend.label } : null,
        stage: t?.stage ?? null,
        exitPrice: r2(t?.exit?.price),
        exitDist: r4(t?.exit?.dist),
      };
    });

  const prev = previousAnalysis(db, scope);
  return {
    date: risk.asOf,
    scope: scope.kind === "family" ? "Aile" : (owner?.name ?? "Kişi"),
    portfolio: {
      totalUsd: r2(risk.totalUsd),
      equityUsd: r2(risk.equityUsd),
      cashShare: r4(risk.cashShare),
      todayUsd: r2(p.todayUsd.toNumber()),
      todayPct: r4(p.todayPct?.toNumber()),
      unrealizedUsd: r2(p.unrealizedUsd.toNumber()),
      realizedUsd: r2(p.realizedUsd.toNumber()),
      count: risk.count,
      usdTry: r2(p.usdTry?.toNumber()),
    },
    health: risk.health ? { score: risk.health.score, deductions: risk.health.parts } : null,
    concentration: {
      maxPosition: risk.maxPosition ? { ...risk.maxPosition, share: r4(risk.maxPosition.share) } : null,
      maxSector: risk.maxSector ? { ...risk.maxSector, sector: sectorLabel(risk.maxSector.sector), share: r4(risk.maxSector.share) } : null,
      top3: r4(risk.top3),
      effN: r2(risk.effN),
    },
    market: {
      beta: risk.beta ? { value: r2(risk.beta.value), r2: r2(risk.beta.r2), level: risk.beta.level } : null,
      vol: r4(risk.vol),
      vix: risk.vix ? r2(risk.vix.value) : null,
      typicalDayUsd: r2(risk.typicalDay),
      hardDayUsd: r2(risk.hardDay),
    },
    technical: tech.summary,
    positions,
    rules: violations.map((v) => v.detail),
    family: classes && overview ? { classes: overview.allocation.map((a) => ({ label: a.label, share: r4(a.value / Math.max(1, overview.allocation.reduce((s, b) => s + b.value, 0))) })) } : null,
    previous: prev
      ? {
          date: prev.createdAt.slice(0, 10),
          healthScore: prev.healthScore,
          beta: prev.payload?.market?.beta?.value ?? null,
          maxSector: prev.payload?.concentration?.maxSector ?? null,
          added: positions.filter((x) => !prev.payload?.positions?.some((y) => y.ticker === x.ticker)).map((x) => x.ticker),
          removed: (prev.payload?.positions ?? []).filter((y) => !positions.some((x) => x.ticker === y.ticker)).map((y) => y.ticker),
        }
      : null,
  };
}
export type Payload = Awaited<ReturnType<typeof buildPayload>>;

export const NarrativeSchema = z.object({
  headline: z.string().describe("Tek cümlelik karar başlığı"),
  sections: z.array(
    z.object({
      key: z.enum(["degisim", "cebinden", "skor", "pozisyonlar", "riskler"]),
      verdict: z.enum(["green", "yellow", "red"]),
      body: z.string().describe("2–4 cümle, sade Türkçe"),
    }),
  ),
  followUps: z.array(z.object({ q: z.string().describe("Koşullu soru: '… olursa?'"), then: z.string() })).describe("3–5 takip sorusu"),
});
export type Narrative = z.infer<typeof NarrativeSchema>;

export const SECTION_TITLES: Record<Narrative["sections"][number]["key"], string> = {
  degisim: "Dünden bugüne",
  cebinden: "Cebinden ne çıkar",
  skor: "Neden bu skor",
  pozisyonlar: "Pozisyonların",
  riskler: "Riskler",
};

export const SYSTEM = `Bir ailenin kişisel yatırım defteri için portföy analizi anlatısı yazıyorsun.
Kurallar:
- Türkçe, sade, eğitici bir dil. Okuyan finans uzmanı değil.
- "Al", "sat", "azalt" gibi tavsiye verme. Koşullu ve betimleyici yaz ("… olursa", "… görünüyor").
- Yalnız verilen JSON'daki sayıları kullan; yeni sayı hesaplama, toplama, tahmin etme. Sayıyı yazarken JSON'daki değeri yuvarlayabilirsin.
- Oranlar JSON'da kesir: 0.337 → "%33,7". Tutarlar dolar: 1234.5 → "1.234,50 $". Türk sayı biçimi kullan.
- "previous" boşsa ilk analiz olduğunu söyle, karşılaştırma yapma.
- Bölümler: degisim (önceki analizden beri), cebinden (toplam, bugün, tipik gün, sert gün, nakit), skor (sağlık skoru ve kesintiler), pozisyonlar (trend etiketlerine göre özet, öne çıkanlar), riskler (yoğunlaşma, kural ihlalleri, zayıf trendler).
- verdict: green iyi, yellow izle, red dikkat.
- Tavsiye olmadığına dair not yazma; arayüz ekliyor.`;

/** Önceki analizden okunan alanlar (eski kayıtlarda eksik olabilir). */
interface PrevPayload {
  market?: { beta?: { value: number | null } | null };
  concentration?: { maxSector?: { sector: string; share: number | null } | null };
  positions?: { ticker: string }[];
}

function previousAnalysis(db: DB, scope: Scope) {
  const row = db.select().from(analyses).where(eq(analyses.scope, scopeKey(scope))).orderBy(desc(analyses.id)).limit(1).get();
  if (!row) return null;
  let payload: PrevPayload | null = null;
  try {
    payload = JSON.parse(row.payloadJson);
  } catch {}
  return { ...row, payload };
}

export interface StoredNarrative extends Narrative {
  unverified: string[];
  attempts: number;
}

/** Bugünkü analizi çalıştırır: payload → Claude → sayı doğrulama (bir kez yeniden dener) → kayıt. */
export async function runAnalysis(db: DB, scope: Scope, currency: Currency) {
  checkQuota(db, "analysis");
  const payload = await buildPayload(db, scope, currency);
  if (!payload.positions.length) throw new AiError("Bu kapsamda hisse pozisyonu yok; analiz edilecek bir şey bulunamadı.");
  const json = JSON.stringify(payload);
  let n = await structured(db, { feature: "analysis", system: SYSTEM, schema: NarrativeSchema, effort: "medium", content: `Portföy verisi:\n${json}` });
  let bad = unknownNumbers(textsOf(n), payload);
  let attempts = 1;
  if (bad.length) {
    attempts = 2;
    n = await structured(db, {
      feature: "analysis",
      retry: true,
      system: SYSTEM,
      schema: NarrativeSchema,
      effort: "medium",
      content: `Portföy verisi:\n${json}\n\nÖnceki denemende verilerde olmayan sayılar vardı: ${bad.join(", ")}. Yalnız verideki sayıları kullanarak yeniden yaz.`,
    });
    bad = unknownNumbers(textsOf(n), payload);
  }
  const stored: StoredNarrative = { ...n, unverified: bad, attempts };
  const row = db
    .insert(analyses)
    .values({ scope: scopeKey(scope), healthScore: payload.health?.score ?? null, payloadJson: json, narrativeMd: JSON.stringify(stored), label: n.headline })
    .returning()
    .get();
  return row.id;
}

export function listAnalyses(db: DB, scope: Scope) {
  return db
    .select({ id: analyses.id, createdAt: analyses.createdAt, healthScore: analyses.healthScore, label: analyses.label })
    .from(analyses)
    .where(eq(analyses.scope, scopeKey(scope)))
    .orderBy(desc(analyses.id))
    .all();
}

export function getAnalysis(db: DB, scope: Scope, id?: number) {
  const row = db
    .select()
    .from(analyses)
    .where(id ? and(eq(analyses.scope, scopeKey(scope)), eq(analyses.id, id)) : eq(analyses.scope, scopeKey(scope)))
    .orderBy(desc(analyses.id))
    .limit(1)
    .get();
  if (!row) return null;
  return { ...row, payload: JSON.parse(row.payloadJson) as Payload, narrative: row.narrativeMd ? (JSON.parse(row.narrativeMd) as StoredNarrative) : null };
}
