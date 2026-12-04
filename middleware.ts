import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";

export async function middleware(req: NextRequest) {
  const secret = process.env.SESSION_SECRET;
  const ok = secret ? await verifySessionToken(secret, req.cookies.get(SESSION_COOKIE)?.value) : false;
  if (ok) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = "/giris";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = {
  // Giriş sayfası, Next iç dosyaları ve statik varlıklar hariç her şey korunur.
  matcher: ["/((?!giris|_next/static|_next/image|favicon.ico|manifest.webmanifest|sw.js|icon-|apple-touch-icon).*)"],
};
