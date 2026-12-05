import { NextResponse } from "next/server";
import { getDb } from "@/lib/db/client";
import { liveQuotes } from "@/lib/quotes";
import { tickerItems, tickerSymbols } from "@/lib/ticker";

export const dynamic = "force-dynamic";

/** Kayan bandın güncel değerleri (istemci dakikada bir sorar; fiyatlar 60 sn önbellekli). */
export async function GET() {
  const db = getDb();
  const { market, held } = tickerSymbols(db);
  const live = await liveQuotes(db, [...market, ...held]);
  return NextResponse.json({ items: tickerItems(db, live), delayed: live.delayed, asOf: live.asOf });
}
