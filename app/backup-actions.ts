"use server";

import { requireSession } from "@/lib/session";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { DEFAULT_DB_PATH, applyMigrations, getDb } from "@/lib/db/client";
import { backupConfig, restoreBackup, snapshotBackup } from "@/lib/db/backup";

const dir = () => backupConfig().dir;
const back = (msg: string, ok = true): never => redirect(`/yedekler?${ok ? "ok" : "hata"}=${encodeURIComponent(msg)}`);

/** Şimdi yedek al. */
export async function takeBackup() {
  await requireSession();
  let msg: string;
  try {
    msg = `Yedek alındı: ${snapshotBackup(getDb().$client, dir()).name}`;
  } catch (e) {
    return back(e instanceof Error ? e.message : String(e), false);
  }
  back(msg);
}

/** Seçilen yedeği geri yükle (önce mevcut hâlin yedeği alınır). */
export async function restoreFromBackup(form: FormData) {
  await requireSession();
  const name = String(form.get("name") ?? "");
  if (form.get("onay") !== "evet") return back("Geri yüklemek için onay kutusunu işaretle.", false);
  let msg: string;
  try {
    const r = await restoreBackup(getDb().$client, DEFAULT_DB_PATH, dir(), name);
    applyMigrations(getDb());
    msg = `${r.restored} geri yüklendi. Önceki hâl ${r.safety} olarak saklandı.`;
  } catch (e) {
    return back(e instanceof Error ? e.message : String(e), false);
  }
  revalidatePath("/", "layout");
  back(msg);
}
