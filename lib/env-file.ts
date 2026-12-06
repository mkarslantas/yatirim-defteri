/**
 * Komut satırı betikleri ve worker için `.env.local`'ı okur (Next.js bunu kendisi yapar, bunlar yapmaz).
 * Ortamda zaten tanımlı değişkenlerin üstüne yazmaz. Dosya yoksa sessizce geçer.
 * Başka importlardan önce gelmeli: bazı modüller ayarı yüklenirken okur.
 */
import { existsSync } from "node:fs";
import path from "node:path";

for (const f of [".env.local", ".env"]) {
  const file = path.join(process.cwd(), f);
  if (existsSync(file)) {
    try {
      process.loadEnvFile(file);
    } catch {
      // bozuk satır varsa betik yine çalışsın
    }
  }
}
