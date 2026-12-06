/** Elle haber çekme: `pnpm haberler` (worker bunu yarım saatte bir kendisi yapar). */
import "../lib/env-file";
import { openDb } from "../lib/db/client";
import { newsJob } from "../lib/news";

async function main() {
  const r = await newsJob(openDb());
  console.log(
    `${r.fetched} başlık çekildi, ${r.enriched} başlık Türkçeye çevrildi.${r.failed.length ? ` Hata: ${r.failed.join(", ")}` : ""}`,
  );
}
void main();
