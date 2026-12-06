"use server";

import { requireSession } from "@/lib/session";
import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { addBesContribution, addBesState, createBesContract, setBesValue, updateBesContract } from "@/lib/bes";
import { getDb } from "@/lib/db/client";
import { backfillFrom } from "@/lib/jobs";
import { LedgerError } from "@/lib/ledger-write";
import { money } from "@/lib/format";
import type { FormState } from "./actions";

const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return v === null || String(v).trim() === "" ? undefined : String(v);
};

async function run(f: () => string | void, message: string, date?: string): Promise<FormState> {
  try {
    const m = f();
    if (date) await backfillFrom(getDb(), date);
    revalidatePath("/", "layout");
    return { ok: true, message: m || message };
  } catch (e) {
    if (e instanceof ZodError) return { ok: false, message: e.issues.map((i) => i.message).join(" · ") };
    if (e instanceof LedgerError) return { ok: false, message: e.message };
    console.error(e);
    return { ok: false, message: "Kaydedilemedi. Ayrıntı sunucu günlüğünde." };
  }
}

export async function submitBesContract(_: FormState, fd: FormData): Promise<FormState> {
  await requireSession();
  return run(
    () => {
      createBesContract(getDb(), {
        ownerId: String(fd.get("ownerId") ?? ""),
        name: str(fd, "name"),
        institution: str(fd, "institution") ?? "AgeSA",
        contractNo: str(fd, "contractNo"),
        startDate: String(fd.get("startDate") ?? ""),
        asOf: String(fd.get("asOf") ?? ""),
        ownValue: str(fd, "ownValue"),
        ownPaid: str(fd, "ownPaid"),
        stateValue: str(fd, "stateValue"),
        statePaid: str(fd, "statePaid"),
        monthlyAmount: str(fd, "monthlyAmount"),
        birthYear: str(fd, "birthYear"),
      });
    },
    "Sözleşme eklendi.",
    str(fd, "asOf"),
  );
}

export async function submitBesContribution(_: FormState, fd: FormData): Promise<FormState> {
  await requireSession();
  return run(() => {
    const r = addBesContribution(getDb(), {
      accountId: String(fd.get("accountId") ?? ""),
      date: String(fd.get("date") ?? ""),
      amount: str(fd, "amount"),
      withState: fd.get("withState") === "on",
      stateAmount: str(fd, "stateAmount"),
    });
    return `Katkı kaydedildi: ${money(Number(r.amount), "TRY", 2)}${Number(r.state) > 0 ? ` + devlet katkısı ${money(Number(r.state), "TRY", 2)}` : ""}.`;
  }, "Kaydedildi.");
}

export async function submitBesState(_: FormState, fd: FormData): Promise<FormState> {
  await requireSession();
  return run(
    () => addBesState(getDb(), { accountId: String(fd.get("accountId") ?? ""), date: String(fd.get("date") ?? ""), amount: String(fd.get("amount") ?? "") }),
    "Devlet katkısı kaydedildi.",
  );
}

export async function submitBesValue(_: FormState, fd: FormData): Promise<FormState> {
  await requireSession();
  return run(
    () =>
      setBesValue(getDb(), {
        accountId: String(fd.get("accountId") ?? ""),
        date: String(fd.get("date") ?? ""),
        ownValue: String(fd.get("ownValue") ?? ""),
        stateValue: str(fd, "stateValue"),
      }),
    "Birikim güncellendi.",
  );
}

export async function submitBesSettings(_: FormState, fd: FormData): Promise<FormState> {
  await requireSession();
  return run(
    () =>
      updateBesContract(getDb(), {
        accountId: String(fd.get("accountId") ?? ""),
        startDate: String(fd.get("startDate") ?? ""),
        monthlyAmount: str(fd, "monthlyAmount"),
        birthYear: str(fd, "birthYear"),
        contractNo: str(fd, "contractNo"),
      }),
    "Sözleşme bilgileri kaydedildi.",
  );
}
