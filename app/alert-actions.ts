"use server";

import { requireSession } from "@/lib/session";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { addAlert, alertPrice, deleteAlert, parseLevel, quoteTickersFor, rearmAlert, type Direction } from "@/lib/alerts";
import { getDb } from "@/lib/db/client";
import { PUSH_KINDS, removeSubscription, saveSubscription, sendToAll, setMacNotify, setPushGizli, setPushKinds, type SubscriptionJson } from "@/lib/push";
import { liveQuotes } from "@/lib/quotes";

async function currentPrice(ticker: string) {
  const db = getDb();
  const live = await liveQuotes(db, quoteTickersFor([ticker]));
  return alertPrice(db, ticker, live.quotes)?.price ?? null;
}

const back = (q: Record<string, string>) => redirect(`/uyarilar?${new URLSearchParams(q)}`);

export async function addAlertAction(form: FormData) {
  await requireSession();
  const ticker = String(form.get("ticker") ?? "").trim().toUpperCase();
  const dirRaw = String(form.get("direction") ?? "auto");
  let message: string | null = null;
  try {
    if (!ticker) throw new Error("Sembol seç.");
    const current = await currentPrice(ticker);
    const level = parseLevel(String(form.get("level") ?? ""), current);
    if (!level) throw new Error("Seviye geçersiz. Örnek: 350, 4.250,5 ya da %-10.");
    const direction = dirRaw === "up" || dirRaw === "down" ? (dirRaw as Direction) : undefined;
    addAlert(getDb(), { ticker, level, direction, current, note: String(form.get("note") ?? "") });
  } catch (e) {
    message = e instanceof Error ? e.message : String(e);
  }
  revalidatePath("/uyarilar");
  if (message) back({ hata: message, sembol: ticker });
  back({ eklendi: "1" });
}

export async function deleteAlertAction(form: FormData) {
  await requireSession();
  deleteAlert(getDb(), Number(form.get("id")));
  revalidatePath("/uyarilar");
}

export async function rearmAlertAction(form: FormData) {
  await requireSession();
  const db = getDb();
  const ticker = String(form.get("ticker") ?? "");
  rearmAlert(db, Number(form.get("id")), ticker ? await currentPrice(ticker) : null);
  revalidatePath("/uyarilar");
}

// ── Telefona bildirim (Web Push) ──────────────────────────────────────────────

export async function savePushSubscription(sub: SubscriptionJson, label: string) {
  await requireSession();
  saveSubscription(getDb(), sub, label.slice(0, 60) || null);
  revalidatePath("/bildirimler");
}

/** Bu cihazın göz düğmesi: telefona giden bildirimlerde tutarlar gizlensin mi. */
export async function setPushPrivacy(endpoint: string, on: boolean) {
  await requireSession();
  setPushGizli(getDb(), endpoint, on);
}

export async function removePushSubscription(endpoint: string) {
  await requireSession();
  removeSubscription(getDb(), endpoint);
  revalidatePath("/bildirimler");
}

export async function sendTestPush(): Promise<string> {
  await requireSession();
  try {
    const r = await sendToAll(getDb(), { title: "Deneme bildirimi", body: "Yatırım Defteri bildirimleri bu cihaza ulaşıyor.", url: "/bildirimler", tag: "deneme" });
    if (r.errors.length) return `Gönderilemedi: ${r.errors.join("; ")}`;
    return r.sent ? `${r.sent} cihaza gönderildi.` : "Kayıtlı cihaz yok.";
  } catch (e) {
    return `Gönderilemedi: ${e instanceof Error ? e.message : String(e)}`;
  }
}

export async function savePushPrefs(form: FormData) {
  await requireSession();
  const db = getDb();
  setPushKinds(
    db,
    PUSH_KINDS.filter((k) => form.get(`k:${k}`) === "1"),
  );
  setMacNotify(db, form.get("mac") === "1");
  revalidatePath("/bildirimler");
  redirect("/bildirimler?kaydedildi=1");
}
