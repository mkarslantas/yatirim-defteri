import type Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import type { DB } from "../db/client";
import { AiError, FALLBACK, MODEL, getClient, recordUsage, type Feature } from "./client";

type Content = Anthropic.Beta.BetaContentBlockParam[] | string;

export interface StructuredOpts<S extends z.ZodType> {
  feature: Feature;
  system: string;
  content: Content;
  schema: S;
  effort?: "low" | "medium" | "high";
  maxTokens?: number;
  /** Sayacı artırmadan yalnız harcamayı yaz (yeniden deneme) */
  retry?: boolean;
}

/** Şemaya bağlı tek çağrı (structured outputs). Ret ve boş yanıt AiError olur. */
export async function structured<S extends z.ZodType>(db: DB, o: StructuredOpts<S>): Promise<z.infer<S>> {
  const res = await getClient().beta.messages.parse({
    model: MODEL,
    max_tokens: o.maxTokens ?? 16000,
    system: o.system,
    messages: [{ role: "user", content: o.content }],
    output_config: { effort: o.effort ?? "medium", format: betaZodOutputFormat(o.schema) },
    ...FALLBACK,
    betas: [...FALLBACK.betas],
  });
  recordUsage(db, o.feature, res.model, res.usage, o.retry ? 0 : 1);
  if (res.stop_reason === "refusal") throw new AiError("Claude bu isteği yanıtlamadı. Farklı bir görüntü ya da soru deneyin.");
  if (res.stop_reason === "max_tokens") throw new AiError("Yanıt yarıda kesildi; daha kısa bir girdiyle tekrar deneyin.");
  if (res.parsed_output == null) throw new AiError("Claude'un yanıtı okunamadı.");
  return res.parsed_output as z.infer<S>;
}
