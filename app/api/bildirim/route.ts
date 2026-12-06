import { NextResponse } from "next/server";
import { getDb } from "@/lib/db/client";
import { markRead } from "@/lib/today";

export const dynamic = "force-dynamic";

/**
 * Bildirimi okundu say (Bildirimler listesinde tıklanınca, sayfa geçişini bekletmeden arka planda).
 * Oturum middleware'de denetlenir; çerez samesite=lax olduğundan başka siteden POST oturumsuz gelir.
 */
export async function POST(req: Request) {
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ ok: false }, { status: 400 });
  markRead(getDb(), id);
  return NextResponse.json({ ok: true });
}
