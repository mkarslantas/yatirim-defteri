import { readFileSync } from "node:fs";
import { backupConfig, resolveBackup } from "@/lib/db/backup";

export const dynamic = "force-dynamic";

/** Yedek dosyasını indir (giriş yapılmış oturum gerekir; middleware korur). */
export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  try {
    const file = resolveBackup(backupConfig().dir, name);
    return new Response(readFileSync(file), {
      headers: { "Content-Type": "application/vnd.sqlite3", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" },
    });
  } catch {
    return new Response("Yedek bulunamadı", { status: 404 });
  }
}
