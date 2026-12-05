import { z } from "zod";
import type { DB } from "../db/client";
import { checkQuota } from "./client";
import { structured } from "./call";

/** §7 görüntüden işlem okuma çıktısı. Sayılar görüntüden okunur; hiçbir şey kaydedilmez. */
export const VisionSchema = z.object({
  kind: z.enum(["positions", "trades", "unknown"]).describe("positions: pozisyon listesi, trades: işlem geçmişi"),
  rows: z.array(
    z.object({
      ticker: z.string().describe("ABD borsa sembolü, büyük harf (ör. NVDA)"),
      side: z.enum(["BUY", "SELL"]),
      qty: z.number().describe("Adet, kesirli olabilir"),
      price: z.number().describe("Hisse başı fiyat, ABD doları. Pozisyon listesinde ortalama maliyet"),
      date: z.string().nullable().describe("YYYY-AA-GG; görüntüde yoksa null"),
      fee: z.number().nullable().describe("Komisyon, dolar; yoksa null"),
    }),
  ),
  confidence: z.number().describe("0 ile 1 arası genel okuma güveni"),
  note: z.string().describe("Okunamayan ya da şüpheli kısımlar için kısa Türkçe not; yoksa boş"),
});
export type VisionResult = z.infer<typeof VisionSchema>;

const SYSTEM = `Bir aracı kurum uygulamasının ekran görüntüsünden hisse işlemlerini ya da pozisyonları okuyorsun.
Yalnız görüntüde açıkça yazanı aktar; tahmin etme, hesap yapma. Okuyamadığın satırı atla ve not alanında belirt.
Pozisyon listesinde her satır için side BUY, price ortalama maliyet olsun. İşlem geçmişinde alış BUY, satış SELL.
Tarihleri YYYY-AA-GG biçimine çevir (Türkçe ay adlarını tanı). Sembolleri büyük harfle yaz; şirket adı yazıyorsa bildiğin ABD sembolünü kullan, emin değilsen adı olduğu gibi yaz.
Tutarlar Türk biçiminde olabilir (1.234,56 = 1234.56).`;

export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
export type ImageType = (typeof IMAGE_TYPES)[number];

export async function readTradesFromImage(db: DB, data: Buffer, mediaType: ImageType): Promise<VisionResult> {
  checkQuota(db, "vision");
  const r = await structured(db, {
    feature: "vision",
    system: SYSTEM,
    effort: "medium",
    schema: VisionSchema,
    content: [
      { type: "image", source: { type: "base64", media_type: mediaType, data: data.toString("base64") } },
      { type: "text", text: "Bu görüntüdeki işlemleri ya da pozisyonları çıkar." },
    ],
  });
  return { ...r, rows: r.rows.filter((x) => x.qty > 0 && x.price > 0).map((x) => ({ ...x, ticker: x.ticker.trim().toUpperCase() })) };
}
