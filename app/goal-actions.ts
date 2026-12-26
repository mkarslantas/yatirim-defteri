"use server";

import { requireSession } from "@/lib/session";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db/client";
import { addGoal, deleteGoal, setGoalMonthly, updateGoal, type GoalForm } from "@/lib/goals";

function read(form: FormData): GoalForm {
  const s = (k: string) => String(form.get(k) ?? "").trim();
  return {
    name: s("name"),
    icon: s("icon") as GoalForm["icon"],
    target: s("target"),
    currency: s("currency") as GoalForm["currency"],
    targetDate: s("targetDate"),
    scope: s("scope"),
    basis: s("basis") as GoalForm["basis"],
    sharePct: s("sharePct") || "100",
    monthly: s("monthly") || "0",
  };
}

export type GoalState = { error: string | null };

/** Ekle ya da (id varsa) güncelle. Hata formda gösterilir, yazılanlar kaybolmaz. */
export async function saveGoalAction(_: GoalState, form: FormData): Promise<GoalState> {
  await requireSession();
  try {
    const id = Number(form.get("id") ?? 0);
    if (id) updateGoal(getDb(), id, read(form));
    else addGoal(getDb(), read(form));
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  revalidatePath("/hedefler");
  redirect("/hedefler");
}

export async function saveGoalMonthly(id: number, monthly: number): Promise<string | null> {
  await requireSession();
  try {
    setGoalMonthly(getDb(), id, monthly);
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
  revalidatePath("/hedefler");
  return null;
}

export async function deleteGoalAction(form: FormData) {
  await requireSession();
  deleteGoal(getDb(), Number(form.get("id")));
  revalidatePath("/hedefler");
  redirect("/hedefler");
}
