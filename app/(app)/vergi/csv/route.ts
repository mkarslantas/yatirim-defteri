import { getDb } from "@/lib/db/client";
import { taxCsv, taxReport } from "@/lib/tax";

export const dynamic = "force-dynamic";

/** Vergi dökümü CSV (Excel tr-TR uyumlu). Oturum çerezi middleware'de denetlenir. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const owner = url.searchParams.get("kisi") ?? "";
  const year = Number(url.searchParams.get("yil")) || new Date().getFullYear();
  const csv = taxCsv(taxReport(getDb(), owner, year));
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="vergi-dokumu-${owner.replace(/[^a-z0-9-]/gi, "")}-${year}.csv"`,
    },
  });
}
