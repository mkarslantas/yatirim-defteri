import type Anthropic from "@anthropic-ai/sdk";
import type { DB } from "../db/client";
import type { Currency, Scope } from "../engine";
import { COMMENT_SYSTEM, commentPayload, monthlyReport, saveComment, type StoredComment } from "../report";
import { AiError, FALLBACK, MODEL, checkQuota, getClient, recordUsage } from "./client";
import { unknownNumbers } from "./validateNumbers";

/** Ayın raporu için Claude'un kısa yorumu; sayılar doğrulanır, uymazsa bir kez yeniden yazdırılır. */
export async function writeMonthComment(db: DB, scope: Scope, currency: Currency, month: string): Promise<StoredComment> {
  checkQuota(db, "rapor");
  const r = monthlyReport(db, scope, currency, month);
  if (!r) throw new AiError("Bu ay için değer kaydı yok; yorum yazılamadı.");
  const payload = commentPayload(r);
  const client = getClient();
  const ask = async (extra: string, retry: boolean) => {
    const res = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 2000,
      system: COMMENT_SYSTEM,
      messages: [{ role: "user", content: `Aylık rapor verisi:\n${JSON.stringify(payload)}${extra}` }],
      output_config: { effort: "low" },
      ...FALLBACK,
      betas: [...FALLBACK.betas],
    });
    recordUsage(db, "rapor", res.model, res.usage, retry ? 0 : 1);
    if (res.stop_reason === "refusal") throw new AiError("Claude bu isteği yanıtlamadı.");
    const text = res.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();
    if (!text) throw new AiError("Boş yanıt geldi; tekrar deneyin.");
    return text;
  };
  let text = await ask("", false);
  let bad = unknownNumbers(text, payload);
  if (bad.length) {
    text = await ask(`\n\nÖnceki denemende verilerde olmayan sayılar vardı: ${bad.join(", ")}. Yalnız verideki sayıları kullanarak yeniden yaz.`, true);
    bad = unknownNumbers(text, payload);
  }
  const c: StoredComment = { text, at: new Date().toISOString(), unverified: bad };
  saveComment(db, scope, month, c);
  return c;
}
