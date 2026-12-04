/**
 * Hane için tek ortak giriş (§1): APP_PASSCODE + imzalı httpOnly çerez.
 * Web Crypto kullanır; hem middleware (edge) hem Node'da çalışır.
 */
export const SESSION_COOKIE = "yd_session";
export const SESSION_DAYS = 30;

const enc = new TextEncoder();

async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(data));
  let bin = "";
  for (const b of new Uint8Array(sig)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export function sessionSecret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("SESSION_SECRET en az 32 karakter olmalı (.env.local)");
  return s;
}

/** Çerez değeri: `<bitiş-unix-ms>.<imza>` */
export async function createSessionToken(secret: string, now = Date.now()): Promise<string> {
  const exp = String(now + SESSION_DAYS * 86_400_000);
  return `${exp}.${await hmac(secret, exp)}`;
}

export async function verifySessionToken(secret: string, token: string | undefined, now = Date.now()): Promise<boolean> {
  if (!token) return false;
  const [exp, sig] = token.split(".");
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < now) return false;
  return timingSafeEqual(sig, await hmac(secret, exp));
}

export async function checkPasscode(input: string, expected: string | undefined): Promise<boolean> {
  if (!expected) return false;
  // Sabit süreli karşılaştırma için iki tarafı da özetle.
  const [a, b] = await Promise.all([hmac("passcode", input), hmac("passcode", expected)]);
  return timingSafeEqual(a, b);
}
