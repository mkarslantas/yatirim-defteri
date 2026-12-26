"use server";

import { requireSession } from "@/lib/session";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ZodError } from "zod";
import { getDb } from "@/lib/db/client";
import { D } from "@/lib/engine";
import { ensureBrokerAccount } from "@/lib/family-write";
import { money, qty } from "@/lib/format";
import { backfillFrom } from "@/lib/jobs";
import { LedgerError, addCash, addTransaction, deleteCash, deleteTransaction, updateCash, updateTransaction } from "@/lib/ledger-write";
import { CURRENCY_COOKIE, SCOPE_COOKIE } from "@/lib/prefs";
import { SESSION_COOKIE } from "@/lib/auth";

const YEAR = 365 * 86_400;

export async function setScope(value: string) {
  await requireSession();
  const jar = await cookies();
  jar.set(SCOPE_COOKIE, value === "family" || value.startsWith("owner:") ? value : "family", { path: "/", maxAge: YEAR, sameSite: "lax" });
  revalidatePath("/", "layout");
}

export async function setCurrency(value: "USD" | "TRY") {
  await requireSession();
  const jar = await cookies();
  jar.set(CURRENCY_COOKIE, value === "USD" ? "USD" : "TRY", { path: "/", maxAge: YEAR, sameSite: "lax" });
  revalidatePath("/", "layout");
}

/** Bu cihazda oturumu kapatır (ortak kullanılan tablet / telefon için). */
export async function logout() {
  await requireSession();
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/giris");
}

export type FormState = { ok: boolean; message: string } | null;

function errorMessage(e: unknown): string {
  if (e instanceof ZodError) return e.issues.map((i) => i.message).join(" · ");
  if (e instanceof LedgerError) return e.message;
  console.error(e);
  return "Kaydedilemedi. Ayrıntı sunucu günlüğünde.";
}

export async function submitTransaction(_: FormState, fd: FormData): Promise<FormState> {
  await requireSession();
  try {
    const db = getDb();
    const accountId = fd.get("accountId") ? String(fd.get("accountId")) : ensureBrokerAccount(db, String(fd.get("ownerId") ?? ""), String(fd.get("date")));
    const r = addTransaction(db, {
      accountId,
      date: String(fd.get("date")),
      ticker: String(fd.get("ticker")),
      type: String(fd.get("type")) as "BUY",
      qty: String(fd.get("qty")),
      price: String(fd.get("price")),
      fee: String(fd.get("fee") || "0"),
      pocketId: String(fd.get("pocketId") || "P1"),
      note: String(fd.get("note") ?? ""),
      coverShortfall: fd.get("coverShortfall") === "on",
    });
    await backfillFrom(db, String(fd.get("date")));
    revalidatePath("/", "layout");
    // Okunan sayılar geri yazılır: "1.912" binlik mi ondalık mı, yanlış okunduysa hemen görülsün
    const read = `${qty(D(r.qty))} × ${money(D(r.price), r.currency)} = ${money(D(r.qty).times(r.price), r.currency)}`;
    return { ok: true, message: `Kaydedildi: ${read}.${Number(r.shortfall) > 0 ? ` Eksik nakit ${money(D(r.shortfall), r.currency)} para yatırma olarak eklendi.` : ""}` };
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
}

export async function submitCash(_: FormState, fd: FormData): Promise<FormState> {
  await requireSession();
  try {
    addCash(getDb(), {
      accountId: String(fd.get("accountId")),
      date: String(fd.get("date")),
      type: String(fd.get("type")) as "DEPOSIT",
      amount: String(fd.get("amount")),
      targetBalance: fd.get("targetBalance") === "on",
      ticker: String(fd.get("ticker") ?? ""),
      note: String(fd.get("note") ?? ""),
    });
    await backfillFrom(getDb(), String(fd.get("date")));
    revalidatePath("/", "layout");
    return { ok: true, message: "Kaydedildi." };
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
}

export async function removeTransaction(fd: FormData) {
  await requireSession();
  try {
    deleteTransaction(getDb(), Number(fd.get("id")));
  } catch (e) {
    redirect(`/islemler?hata=${encodeURIComponent(errorMessage(e))}`);
  }
  revalidatePath("/", "layout");
}

export async function removeCash(fd: FormData) {
  await requireSession();
  try {
    deleteCash(getDb(), Number(fd.get("id")));
  } catch (e) {
    redirect(`/islemler?hata=${encodeURIComponent(errorMessage(e))}`);
  }
  revalidatePath("/", "layout");
}

export async function submitTxEdit(_: FormState, fd: FormData): Promise<FormState> {
  await requireSession();
  const date = String(fd.get("date"));
  try {
    updateTransaction(getDb(), Number(fd.get("id")), {
      date,
      ticker: String(fd.get("ticker") ?? ""),
      type: String(fd.get("type")) as "BUY",
      qty: String(fd.get("qty") ?? ""),
      price: String(fd.get("price") ?? ""),
      fee: String(fd.get("fee") || "0"),
      note: String(fd.get("note") ?? ""),
    });
    await backfillFrom(getDb(), date);
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  revalidatePath("/", "layout");
  redirect("/islemler");
}

export async function submitCashEdit(_: FormState, fd: FormData): Promise<FormState> {
  await requireSession();
  const date = String(fd.get("date"));
  try {
    updateCash(getDb(), Number(fd.get("id")), {
      date,
      type: String(fd.get("type")) as "DEPOSIT",
      amount: String(fd.get("amount") ?? ""),
      ticker: String(fd.get("ticker") ?? ""),
      note: String(fd.get("note") ?? ""),
    });
    await backfillFrom(getDb(), date);
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
  revalidatePath("/", "layout");
  redirect("/islemler");
}
