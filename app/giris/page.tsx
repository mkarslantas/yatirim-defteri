import { cookies, headers } from "next/headers";
import { Logo } from "@/components/Logo";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, SESSION_DAYS, checkPasscode, createSessionToken, sessionSecret } from "@/lib/auth";
import { OnbellekTemizle } from "@/components/Cevrimdisi";
import { clearFails, lockedFor, recordFail } from "@/lib/login-limit";

export const metadata = { title: "Giriş" };

async function login(formData: FormData) {
  "use server";
  const code = String(formData.get("passcode") ?? "");
  const h = await headers();
  const who = h.get("x-forwarded-for")?.split(",")[0].trim() || h.get("x-real-ip") || "yerel";
  if (lockedFor(who)) redirect("/giris?hata=bekle");
  if (!(await checkPasscode(code, process.env.APP_PASSCODE))) redirect(recordFail(who) ? "/giris?hata=bekle" : "/giris?hata=1");
  clearFails(who);
  const jar = await cookies();
  // "Secure" çerez yalnız https bağlantıda işaretlenir (Tailscale adresi). Ev ağından düz http ile
  // (http://<mac-adresi>:3000) girildiğinde işaretlenirse tarayıcı çerezi saklamaz ve her sayfa
  // geçişinde yeniden şifre sorulur.
  const https = h.get("x-forwarded-proto")?.split(",")[0].trim() === "https";
  jar.set(SESSION_COOKIE, await createSessionToken(sessionSecret()), {
    httpOnly: true,
    sameSite: "lax",
    secure: https,
    path: "/",
    maxAge: SESSION_DAYS * 86_400,
  });
  redirect("/");
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ hata?: string }> }) {
  const { hata } = await searchParams;
  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <OnbellekTemizle />
      <form action={login} className="w-full max-w-xs space-y-4 rounded-xl border border-border bg-surface p-6">
        <h1 className="flex items-center gap-2 text-lg font-semibold">
          <Logo className="h-8 w-8 shrink-0" />
          Yatırım Defteri
        </h1>
        <label className="block space-y-1 text-sm">
          <span className="text-muted">Hane şifresi</span>
          <input
            name="passcode"
            type="password"
            autoComplete="current-password"
            required
            autoFocus
            className="w-full rounded-md border border-border bg-background px-3 py-2 outline-none focus:border-seafoam"
          />
        </label>
        {hata && (
          <p role="alert" className="text-sm text-down">
            {hata === "bekle" ? "Çok fazla yanlış deneme. 5 dakika sonra yeniden dene." : "Şifre yanlış."}
          </p>
        )}
        <button className="w-full rounded-md bg-accent px-3 py-2 font-medium text-accent-fg hover:bg-accent-strong">Giriş</button>
      </form>
    </main>
  );
}
