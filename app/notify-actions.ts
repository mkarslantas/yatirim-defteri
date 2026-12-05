"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db/client";
import { clearRead, markAllRead } from "@/lib/today";

export async function readAllNotifications() {
  markAllRead(getDb());
  revalidatePath("/", "layout");
}

export async function clearReadNotifications() {
  clearRead(getDb());
  revalidatePath("/", "layout");
}
