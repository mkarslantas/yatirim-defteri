"use server";

import { requireSession } from "@/lib/session";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db/client";
import { notificationUrl } from "@/lib/push";
import { clearRead, markAllRead, markRead } from "@/lib/today";

export async function readAllNotifications() {
  await requireSession();
  markAllRead(getDb());
  revalidatePath("/", "layout");
}

export async function clearReadNotifications() {
  await requireSession();
  clearRead(getDb());
  revalidatePath("/", "layout");
}

/** Listede bir bildirime tıklanınca: okundu say, ilgili sayfayı aç. */
export async function openNotification(fd: FormData) {
  await requireSession();
  const id = Number(fd.get("id"));
  if (Number.isInteger(id) && id > 0) markRead(getDb(), id);
  revalidatePath("/", "layout");
  redirect(notificationUrl(String(fd.get("kind") ?? "")));
}
