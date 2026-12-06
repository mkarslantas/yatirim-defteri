"use server";

import { requireSession } from "@/lib/session";
import { getDb } from "@/lib/db/client";
import { getPrefs } from "@/lib/prefs";
import { simulate, type Leg, type Simulation } from "@/lib/simulate";

export type SimState = { result: Simulation | null; error: string | null } | null;

/** Karar Simülatörü: formdaki bacakları hesaplar, hiçbir şey kaydetmez. */
export async function runSimulation(_prev: SimState, form: FormData): Promise<SimState> {
  await requireSession();
  const legs: Leg[] = [];
  for (let i = 0; i < 6; i++) {
    const ticker = String(form.get(`ticker${i}`) ?? "").trim();
    if (!ticker) continue;
    const mode = String(form.get(`mode${i}`) ?? "amount") as Leg["mode"];
    const value = Number(String(form.get(`value${i}`) ?? "").replace(/\./g, "").replace(",", "."));
    legs.push({ side: form.get(`side${i}`) === "BUY" ? "BUY" : "SELL", ticker, mode, value: Number.isFinite(value) ? value : undefined });
  }
  if (!legs.length) return { result: null, error: "En az bir hisse yaz." };
  try {
    const { scope, currency } = await getPrefs();
    return { result: await simulate(getDb(), scope, currency, legs), error: null };
  } catch (e) {
    console.error(e);
    return { result: null, error: "Hesaplanamadı. Ayrıntı sunucu günlüğünde." };
  }
}
