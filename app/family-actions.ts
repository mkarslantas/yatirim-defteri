"use server";

import { requireSession } from "@/lib/session";
import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { getDb } from "@/lib/db/client";
import {
  addDeposit,
  addFundTx,
  addGoldTx,
  addOwner,
  addTransfer,
  breakDeposit,
  createAccount,
  renewOrCloseDeposit,
  setArchived,
  setFundPrice,
  setGoldPrice,
  setGoldSpread,
  updateOwner,
} from "@/lib/family-write";
import { backfillFrom } from "@/lib/jobs";
import { LedgerError } from "@/lib/ledger-write";
import type { FormState } from "./actions";

function fail(e: unknown): FormState {
  if (e instanceof ZodError) return { ok: false, message: e.issues.map((i) => i.message).join(" · ") };
  if (e instanceof LedgerError) return { ok: false, message: e.message };
  console.error(e);
  return { ok: false, message: "Kaydedilemedi. Ayrıntı sunucu günlüğünde." };
}

const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return v === null || v === "" ? undefined : String(v);
};
const on = (fd: FormData, k: string) => fd.get(k) === "on";

/** Kaydeder; geçmiş tarihliyse o günden önceki fiyat/kur geçmişini de çeker. */
export async function submitCrypto(_: FormState, fd: FormData): Promise<FormState> {
  await requireSession();
  try {
    const { addCryptoTx } = await import("@/lib/crypto");
    await addCryptoTx(getDb(), {
      accountId: String(fd.get("accountId") ?? ""),
      date: String(fd.get("date")),
      coin: String(fd.get("coin") ?? ""),
      type: String(fd.get("type")) as "BUY",
      qty: String(fd.get("qty") ?? "").trim(),
      amount: String(fd.get("amount") ?? "").trim(),
      price: String(fd.get("price") ?? "").trim(),
      note: str(fd, "note"),
    });
    revalidatePath("/", "layout");
    return { ok: true, message: "Kaydedildi." };
  } catch (e) {
    return fail(e);
  }
}

async function run(f: () => unknown, message = "Kaydedildi.", date?: unknown): Promise<FormState> {
  try {
    f();
    if (typeof date === "string" && date) await backfillFrom(getDb(), date);
    revalidatePath("/", "layout");
    return { ok: true, message };
  } catch (e) {
    return fail(e);
  }
}

export async function submitAccount(_: FormState, fd: FormData): Promise<FormState> {
  await requireSession();
  return run(
    () =>
      createAccount(getDb(), {
        name: String(fd.get("name") ?? ""),
        kind: String(fd.get("kind")) as "BANK_DEPOSIT",
        currency: (str(fd, "currency") as "TRY" | "USD" | undefined) ?? undefined,
        institution: str(fd, "institution"),
        owners: fd.getAll("owners").map(String),
        openedAt: String(fd.get("openedAt")),
        openingCash: str(fd, "openingCash"),
      }),
    "Hesap eklendi.",
    fd.get("openedAt"),
  );
}

export async function toggleArchive(fd: FormData) {
  await requireSession();
  setArchived(getDb(), String(fd.get("id")), fd.get("archived") === "1");
  revalidatePath("/", "layout");
}

export async function submitTransfer(_: FormState, fd: FormData): Promise<FormState> {
  await requireSession();
  return run(() =>
    addTransfer(getDb(), {
      fromId: String(fd.get("fromId") ?? ""),
      toId: String(fd.get("toId") ?? ""),
      date: String(fd.get("date")),
      amount: String(fd.get("amount") ?? ""),
      toAmount: str(fd, "toAmount"),
      note: str(fd, "note"),
    }),
    undefined,
    fd.get("date"),
  );
}

export async function submitDeposit(_: FormState, fd: FormData): Promise<FormState> {
  await requireSession();
  return run(
    () =>
      addDeposit(getDb(), {
        accountId: String(fd.get("accountId") ?? ""),
        principal: String(fd.get("principal") ?? ""),
        ratePct: String(fd.get("ratePct") ?? ""),
        withholdingPct: str(fd, "withholdingPct"),
        startDate: String(fd.get("startDate")),
        maturityDate: str(fd, "maturityDate"),
        termDays: str(fd, "termDays") as unknown as number,
        autoRenew: on(fd, "autoRenew"),
        isOpening: on(fd, "isOpening"),
        note: str(fd, "note"),
      }),
    "Mevduat eklendi.",
    fd.get("startDate"),
  );
}

export async function submitRenew(_: FormState, fd: FormData): Promise<FormState> {
  await requireSession();
  const mode = String(fd.get("mode")) === "close" ? "close" : "renew";
  return run(
    () =>
      renewOrCloseDeposit(getDb(), {
        id: Number(fd.get("id")),
        mode,
        ratePct: str(fd, "ratePct"),
        withholdingPct: str(fd, "withholdingPct"),
        termDays: str(fd, "termDays") as unknown as number,
        autoRenew: on(fd, "autoRenew"),
      }),
    mode === "renew" ? "Yeni dönem açıldı." : "Mevduat kapandı, tutar hesaba geçti.",
  );
}

export async function submitBreak(_: FormState, fd: FormData): Promise<FormState> {
  await requireSession();
  return run(
    () => breakDeposit(getDb(), { id: Number(fd.get("id")), date: String(fd.get("date")), amount: String(fd.get("amount") ?? "") }),
    "Bozdurma kaydedildi.",
    fd.get("date"),
  );
}

export async function submitGold(_: FormState, fd: FormData): Promise<FormState> {
  await requireSession();
  return run(() =>
    addGoldTx(getDb(), {
      accountId: String(fd.get("accountId") ?? ""),
      date: String(fd.get("date")),
      unit: String(fd.get("unit")),
      type: String(fd.get("type")) as "BUY",
      qty: String(fd.get("qty") ?? ""),
      // Boşsa o tarihin fiyatı kullanılır (addGoldTx)
      price: String(fd.get("price") ?? "").trim(),
      note: str(fd, "note"),
    }),
    undefined,
    fd.get("date"),
  );
}

export async function submitGoldPrice(_: FormState, fd: FormData): Promise<FormState> {
  await requireSession();
  return run(() => setGoldPrice(getDb(), { unit: String(fd.get("unit")), date: String(fd.get("date")), price: String(fd.get("price") ?? "") }), "Fiyat kaydedildi.");
}

export async function submitGoldSpread(_: FormState, fd: FormData): Promise<FormState> {
  await requireSession();
  return run(() => setGoldSpread(getDb(), String(fd.get("spread") ?? "0")), "Makas kaydedildi, geçmiş yeniden hesaplandı.");
}

export async function submitFund(_: FormState, fd: FormData): Promise<FormState> {
  await requireSession();
  return run(() =>
    addFundTx(getDb(), {
      accountId: String(fd.get("accountId") ?? ""),
      date: String(fd.get("date")),
      code: String(fd.get("code") ?? ""),
      name: str(fd, "name"),
      fundType: str(fd, "fundType"),
      type: String(fd.get("type")) as "BUY",
      qty: String(fd.get("qty") ?? ""),
      price: String(fd.get("price") ?? ""),
      note: str(fd, "note"),
    }),
    undefined,
    fd.get("date"),
  );
}

export async function submitFundPrice(_: FormState, fd: FormData): Promise<FormState> {
  await requireSession();
  return run(() => setFundPrice(getDb(), { code: String(fd.get("code") ?? ""), date: String(fd.get("date")), price: String(fd.get("price") ?? "") }), "Fiyat güncellendi.");
}

export async function submitOwner(_: FormState, fd: FormData): Promise<FormState> {
  await requireSession();
  const id = str(fd, "id");
  const form = { name: String(fd.get("name") ?? ""), short: str(fd, "short"), color: str(fd, "color") };
  return run(() => (id ? updateOwner(getDb(), id, form) : addOwner(getDb(), form)), id ? "Kaydedildi." : "Kişi eklendi.");
}
