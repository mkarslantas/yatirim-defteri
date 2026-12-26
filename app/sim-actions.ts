"use server";

import { requireSession } from "@/lib/session";
import { getDb } from "@/lib/db/client";
import { parseTrNumber } from "@/lib/number-input";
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
    const raw = String(form.get(`value${i}`) ?? "");
    const value = parseTrNumber(raw);
    if (value === null && mode !== "all") return { result: null, error: `${ticker.toUpperCase()} için sayı okunamadı: "${raw}". Örnek: 2.000 ya da 12,5` };
    legs.push({ side: form.get(`side${i}`) === "BUY" ? "BUY" : "SELL", ticker, mode, value: value === null ? undefined : Number(value) });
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
