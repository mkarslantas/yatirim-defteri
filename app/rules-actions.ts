"use server";

import { requireSession } from "@/lib/session";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db/client";
import { getPrefs } from "@/lib/prefs";
import { rulesFor, saveRules, type RuleSet } from "@/lib/rules";

/** Kurallarım kaydet: işaretli kuralların değeri yazılır, diğerleri "kural yok" olur. */
export async function saveRulesAction(form: FormData) {
  await requireSession();
  const { scope } = await getPrefs();
  const set: RuleSet = {};
  for (const r of rulesFor(scope)) {
    if (form.get(`on:${r.key}`) !== "1") continue;
    const raw = Number(String(form.get(r.key) ?? "").replace(",", "."));
    if (Number.isFinite(raw)) set[r.key] = r.unit === "pct" ? raw / 100 : raw;
  }
  saveRules(getDb(), scope, set);
  revalidatePath("/", "layout");
  redirect("/kurallar?kaydedildi=1");
}
