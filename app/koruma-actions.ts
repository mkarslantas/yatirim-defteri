"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db/client";
import { saveKorumaPlan, saveKorumaSettings } from "@/lib/koruma";
import { requireSession } from "@/lib/session";

export async function saveKorumaSettingsAction(form: FormData) {
  await requireSession();
  const on = (k: string) => form.get(k) === "1";
  saveKorumaSettings(getDb(), { market: on("market"), stock: on("stock"), earnings: on("earnings"), stop: Number(form.get("stop")) });
  revalidatePath("/koruma");
  redirect("/koruma?kaydedildi=1#ayar");
}

export async function saveKorumaPlanAction(form: FormData) {
  await requireSession();
  const ticker = String(form.get("ticker") ?? "").trim().toUpperCase();
  if (ticker) saveKorumaPlan(getDb(), ticker, String(form.get("plan") ?? ""));
  revalidatePath("/koruma");
}
