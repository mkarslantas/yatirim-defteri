"use server";

import { requireSession } from "@/lib/session";
import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db/client";
import { clearRead, markAllRead } from "@/lib/today";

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

