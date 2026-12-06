import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, verifySessionToken } from "./auth";

/**
 * Her sunucu işleminin (kaydet, sil, yedekten dön…) başında çağrılır. Sayfa korumasına (middleware)
 * ek ikinci kat: Next.js bir işlemi, onu kullanan herhangi bir sayfanın adresinden çalıştırabilir;
 * giriş sayfası da bunlardan biri. Oturum geçerli değilse giriş sayfasına gönderir, işlem çalışmaz.
 */
export async function requireSession(): Promise<void> {
  const secret = process.env.SESSION_SECRET;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!secret || !(await verifySessionToken(secret, token))) redirect("/giris");
}
