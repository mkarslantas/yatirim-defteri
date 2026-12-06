"use server";

import { requireSession } from "@/lib/session";
import { revalidatePath } from "next/cache";
import { AiError } from "@/lib/ai/client";
import { writeMonthComment } from "@/lib/ai/report";
import { getDb } from "@/lib/db/client";
import { getPrefs } from "@/lib/prefs";
import { isMonth } from "@/lib/report";

/** Aylık rapora Claude yorumu yazdırır (kapsam ve birim çerezden). */
export async function monthCommentAction(month: string): Promise<{ ok: true } | { ok: false; message: string }> {
  await requireSession();
  if (!isMonth(month)) return { ok: false, message: "Geçersiz ay." };
  try {
    const { scope, currency } = await getPrefs();
    await writeMonthComment(getDb(), scope, currency, month);
    revalidatePath("/rapor");
    return { ok: true };
  } catch (e) {
    if (e instanceof AiError) return { ok: false, message: e.message };
    console.error(e);
    return { ok: false, message: "Claude'a ulaşılamadı. Ayrıntı sunucu günlüğünde." };
  }
}
