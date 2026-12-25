import type Anthropic from "@anthropic-ai/sdk";
import type { DB } from "../db/client";
import type { Currency, Scope } from "../engine";
import { buildPayload } from "../analysis";
import { getRules, RULES } from "../rules";
import { simulate, type Leg } from "../simulate";
import { AiError, FALLBACK, MODEL, checkQuota, getClient, recordUsage } from "./client";
import { unknownNumbers } from "./validateNumbers";

export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
}

const SYSTEM = `Ailenin yatırım defterindeki portföy hakkında soruları yanıtlıyorsun.
- Türkçe, kısa ve sade yaz (en çok 6 cümle). Finans uzmanı olmayan biri okuyor.
- Gerekirse kısa madde listesi (- ) ve **kalın** kullanabilirsin; başlık ve tablo kullanma.
- Tavsiye verme ("al", "sat" deme); koşullu ve betimleyici yaz.
- Yalnız verilen JSON'daki ve araç sonuçlarındaki sayıları kullan. Kendin hesap yapma; "şunu yaparsam ne olur" sorularında simulate aracını çağır.
- Oranlar kesir: 0.337 → "%33,7". Türk sayı biçimi kullan.
- Veride olmayan bir şey sorulursa bilmediğini söyle.`;

const TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: "simulate",
    description: "Varsayımsal al/sat işlemlerinin portföy riskine etkisini hesaplar; hiçbir şey kaydetmez. Önce/sonra sağlık skoru, beta, en büyük pozisyon ve sektör payı, kural ihlallerini döndürür.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        legs: {
          type: "array",
          items: {
            type: "object",
            properties: {
              side: { type: "string", enum: ["BUY", "SELL"] },
              ticker: { type: "string" },
              mode: { type: "string", enum: ["qty", "amount", "all"], description: "qty: adet, amount: dolar tutarı, all: tamamını sat" },
              value: { type: "number", description: "Adet ya da dolar; mode=all ise 0" },
            },
            required: ["side", "ticker", "mode", "value"],
            additionalProperties: false,
          },
        },
      },
      required: ["legs"],
      additionalProperties: false,
    },
  },
  {
    name: "get_position",
    description: "Tek bir hissenin adet, ortalama maliyet, değer, ağırlık ve kâr/zarar bilgisini döndürür.",
    strict: true,
    input_schema: { type: "object", properties: { ticker: { type: "string" } }, required: ["ticker"], additionalProperties: false },
  },
  {
    name: "get_rules",
    description: "Kullanıcının bu kapsam için koyduğu kuralları (sınırları) döndürür.",
    strict: true,
    input_schema: { type: "object", properties: {}, required: [], additionalProperties: false },
  },
];

const r = (x: number | null | undefined, d = 4) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d);

async function runTool(db: DB, scope: Scope, currency: Currency, name: string, input: Record<string, unknown>): Promise<unknown> {
  if (name === "simulate") {
    const legs = ((input.legs as Leg[]) ?? []).slice(0, 6).map((l) => ({ ...l, ticker: String(l.ticker).toUpperCase(), value: l.mode === "all" ? undefined : l.value }));
    const s = await simulate(db, scope, currency, legs);
    const m = (x: typeof s.before) => ({
      healthScore: x.health?.score ?? null,
      beta: r(x.beta?.value, 2),
      maxPosition: x.maxPosition ? { ticker: x.maxPosition.ticker, share: r(x.maxPosition.share) } : null,
      maxSector: x.maxSector ? { sector: x.maxSector.sector, share: r(x.maxSector.share) } : null,
      cashShare: r(x.cashShare),
      effN: r(x.effN, 2),
    });
    return {
      legs: s.legs.map((l) => ({ ...l, qty: r(l.qty), amount: r(l.amount, 2), price: r(l.price, 2), realized: r(l.realized, 2), realizedPct: r(l.realizedPct) })),
      errors: s.errors,
      before: m(s.before),
      after: m(s.after),
      verdict: s.verdict,
      rulesAfter: s.rulesAfter.map((v) => v.detail),
    };
  }
  if (name === "get_position") {
    const t = String(input.ticker ?? "").toUpperCase();
    const p = (await buildPayload(db, scope, currency)).positions.find((x) => x.ticker === t);
    return p ?? { error: `${t} bu kapsamda yok` };
  }
  if (name === "get_rules") {
    const set = getRules(db, scope);
    return RULES.filter((x) => set[x.key] != null).map((x) => ({ rule: x.label, limit: set[x.key] }));
  }
  return { error: "bilinmeyen araç" };
}

/** Portföyüne sor (§9.5): güncel portföy verisi + soru + son 6 mesaj; gerekirse araç çağırır. */
export async function askPortfolio(db: DB, scope: Scope, currency: Currency, question: string, history: ChatTurn[]) {
  checkQuota(db, "ask");
  const q = question.trim().slice(0, 600);
  if (!q) throw new AiError("Bir soru yazın.");
  // Kayıtlı son analiz günler öncesine ait olabilir; cevap bugünkü portföye göre verilmeli
  const payload = await buildPayload(db, scope, currency);
  const known: unknown[] = [payload, q, history.map((h) => h.text)];

  const messages: Anthropic.Beta.BetaMessageParam[] = [
    { role: "user", content: `Portföy verisi (${payload.date}):\n${JSON.stringify(payload)}` },
    { role: "assistant", content: "Veriyi aldım. Sorunu bekliyorum." },
    ...history.slice(-6).map((h) => ({ role: h.role, content: h.text.slice(0, 2000) })),
    { role: "user", content: q },
  ];

  const client = getClient();
  let counted = false;
  for (let i = 0; i < 5; i++) {
    const res = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 8000,
      system: SYSTEM,
      tools: TOOLS,
      messages,
      output_config: { effort: "medium" },
      ...FALLBACK,
      betas: [...FALLBACK.betas],
    });
    recordUsage(db, "ask", res.model, res.usage, counted ? 0 : 1);
    counted = true;
    if (res.stop_reason === "refusal") throw new AiError("Claude bu soruyu yanıtlamadı.");
    if (res.stop_reason === "tool_use") {
      messages.push({ role: "assistant", content: res.content });
      const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const b of res.content) {
        if (b.type !== "tool_use") continue;
        try {
          const out = await runTool(db, scope, currency, b.name, b.input as Record<string, unknown>);
          known.push(out);
          results.push({ type: "tool_result", tool_use_id: b.id, content: JSON.stringify(out) });
        } catch (e) {
          results.push({ type: "tool_result", tool_use_id: b.id, content: e instanceof Error ? e.message : "Hata", is_error: true });
        }
      }
      messages.push({ role: "user", content: results });
      continue;
    }
    const answer = res.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();
    if (!answer) throw new AiError("Boş yanıt geldi; tekrar deneyin.");
    return { answer, unverified: unknownNumbers(answer, known) };
  }
  throw new AiError("Yanıt çok uzun sürdü; soruyu daraltıp tekrar deneyin.");
}
