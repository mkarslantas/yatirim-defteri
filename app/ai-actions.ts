"use server";

import { requireSession } from "@/lib/session";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { ZodError, z } from "zod";
import { askPortfolio, type ChatTurn } from "@/lib/ai/ask";
import { AiError, setLimit, type Feature } from "@/lib/ai/client";
import { runAnalysis } from "@/lib/analysis";
import { getPrefs } from "@/lib/prefs";
import { redirect } from "next/navigation";
import { IMAGE_TYPES, readTradesFromImage, type ImageType, type VisionResult } from "@/lib/ai/vision";
import { getDb } from "@/lib/db/client";
import { transactions } from "@/lib/db/schema";
import { ensureBrokerAccount } from "@/lib/family-write";
import { backfillFrom } from "@/lib/jobs";
import { LedgerError, addTransaction } from "@/lib/ledger-write";

const MAX_BYTES = 8 * 1024 * 1024;

const aiMessage = (e: unknown) => {
  if (e instanceof AiError || e instanceof LedgerError) return e.message;
  if (e instanceof ZodError) return e.issues.map((i) => i.message).join(" · ");
  console.error(e);
  return "Claude'a ulaşılamadı. Ayrıntı sunucu günlüğünde.";
};

export type ReadState =
  | { ok: true; result: Omit<VisionResult, "rows"> & { rows: (VisionResult["rows"][number] & { dup: boolean })[] } }
  | { ok: false; message: string };

/** Görüntüyü Claude'a okutur; hiçbir şey kaydetmez (§10). */
export async function readImage(fd: FormData): Promise<ReadState> {
  await requireSession();
  const file = fd.get("image");
  if (!(file instanceof File) || file.size === 0) return { ok: false, message: "Bir ekran görüntüsü seçin." };
  if (file.size > MAX_BYTES) return { ok: false, message: "Görüntü 8 MB'tan büyük." };
  if (!IMAGE_TYPES.includes(file.type as ImageType)) return { ok: false, message: "PNG, JPEG, WebP ya da GIF olmalı." };
  try {
    const db = getDb();
    const r = await readTradesFromImage(db, Buffer.from(await file.arrayBuffer()), file.type as ImageType);
    // Defterde aynı gün, aynı sembol, aynı adet ve fiyatla kayıt varsa uyar
    const rows = r.rows.map((x) => {
      const same = x.date
        ? db
            .select()
            .from(transactions)
            .where(and(eq(transactions.date, x.date), eq(transactions.ticker, x.ticker)))
            .all()
            .some((t) => Math.abs(Number(t.qty) - x.qty) < 1e-6 && Math.abs(Number(t.price) - x.price) < 0.005)
        : false;
      return { ...x, dup: same };
    });
    return { ok: true, result: { ...r, rows } };
  } catch (e) {
    return { ok: false, message: aiMessage(e) };
  }
}

const commitSchema = z.object({
  ownerId: z.string().min(1),
  accountId: z.string().optional(),
  pocketId: z.string().default("P1"),
  rows: z
    .array(
      z.object({
        ticker: z.string().min(1),
        type: z.enum(["OPEN", "BUY", "SELL"]),
        qty: z.string(),
        price: z.string(),
        fee: z.string().default("0"),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Her satırda tarih olmalı"),
      }),
    )
    .min(1, "Kaydedilecek satır seçin"),
});
export type CommitInput = z.input<typeof commitSchema>;

/** Kullanıcının onayladığı satırları tarih sırasıyla deftere yazar. İlk hatada durur. */
export async function commitImageRows(input: CommitInput): Promise<{ ok: boolean; message: string; saved: number }> {
  await requireSession();
  let saved = 0;
  try {
    const f = commitSchema.parse(input);
    const db = getDb();
    const rows = [...f.rows].sort((a, b) => a.date.localeCompare(b.date));
    const accountId = f.accountId || ensureBrokerAccount(db, f.ownerId, rows[0].date);
    for (const r of rows) {
      addTransaction(
        db,
        { accountId, date: r.date, ticker: r.ticker, type: r.type, qty: r.qty.replace(",", "."), price: r.price.replace(",", "."), fee: (r.fee || "0").replace(",", "."), pocketId: f.pocketId, note: "Görüntüden eklendi", coverShortfall: true },
        "goruntu",
      );
      saved++;
    }
    await backfillFrom(db, rows[0].date);
    revalidatePath("/", "layout");
    return { ok: true, message: `${saved} işlem kaydedildi.`, saved };
  } catch (e) {
    if (saved > 0) revalidatePath("/", "layout");
    return { ok: false, message: (saved ? `${saved} işlem kaydedildi, sonra durdu: ` : "") + aiMessage(e), saved };
  }
}


export async function runAnalysisAction(): Promise<{ ok: false; message: string } | void> {
  await requireSession();
  let id: number;
  try {
    const { scope, currency } = await getPrefs();
    id = await runAnalysis(getDb(), scope, currency);
  } catch (e) {
    return { ok: false, message: aiMessage(e) };
  }
  revalidatePath("/analiz");
  redirect(`/analiz?id=${id}`);
}

export async function askAction(question: string, history: ChatTurn[]): Promise<{ ok: true; answer: string; unverified: string[] } | { ok: false; message: string }> {
  await requireSession();
  try {
    const { scope, currency } = await getPrefs();
    const r = await askPortfolio(getDb(), scope, currency, question, history);
    revalidatePath("/analiz");
    return { ok: true, ...r };
  } catch (e) {
    return { ok: false, message: aiMessage(e) };
  }
}

export async function saveLimitsAction(fd: FormData) {
  await requireSession();
  const db = getDb();
  for (const f of ["analysis", "ask", "vision"] as Feature[]) {
    const raw = String(fd.get(f) ?? "").trim();
    const v = raw === "" ? null : Number(raw);
    if (v === null || Number.isFinite(v)) setLimit(db, f, v);
  }
  revalidatePath("/analiz");
}
