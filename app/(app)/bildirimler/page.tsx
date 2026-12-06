import Link from "next/link";
import { savePushPrefs } from "@/app/alert-actions";
import { clearReadNotifications, openNotification, readAllNotifications } from "@/app/notify-actions";
import { PushPanel } from "@/components/PushPanel";
import { getDb } from "@/lib/db/client";
import { PUSH_KINDS, listSubscriptions, macNotifyOn, pushKinds, vapidKeys } from "@/lib/push";
import { KIND_LABEL, listNotifications } from "@/lib/today";

export const metadata = { title: "Bildirimler" };

export const dynamic = "force-dynamic";

const TONE: Record<string, string> = { ozet: "text-seafoam", hareket: "text-amber-300", vade: "text-amber-300", kural: "text-down", midas: "text-accent", yedek: "text-down", rapor: "text-seafoam", fiyat: "text-accent", hedef: "text-up" };
/** Kayıt zamanı UTC; İstanbul saatiyle gösterilir. */
const when = (s: string) =>
  new Date(s).toLocaleString("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });

/** Bildirim kutusu: günlük özet, sert hareket, mevduat vadesi, kural, fiyat ve hedef uyarıları. */
export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ kaydedildi?: string }> }) {
  const { kaydedildi } = await searchParams;
  const db = getDb();
  const rows = listNotifications(db);
  const kinds = new Set(pushKinds(db));
  const devices = listSubscriptions(db);
  const unread = rows.filter((r) => !r.read).length;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-medium">
          Bildirimler <span className="text-sm text-muted">({unread} okunmamış)</span>
        </h1>
        <div className="flex gap-2 text-sm">
          {unread > 0 && (
            <form action={readAllNotifications}>
              <button className="rounded-md border border-border px-3 py-1.5 hover:bg-surface">Hepsini okundu say</button>
            </form>
          )}
          {rows.length > unread && (
            <form action={clearReadNotifications}>
              <button className="rounded-md border border-border px-3 py-1.5 text-muted hover:bg-surface">Okunanları sil</button>
            </form>
          )}
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-lg border border-border bg-surface p-4 text-sm text-muted">
          Henüz bildirim yok. Her işlem günü kapanışından sonra günlük özet, %5&apos;i aşan hareketler, 7 gün içinde dolan mevduat vadeleri, aşılan kurallar ve
          tetiklenen <Link href="/uyarilar" className="text-seafoam hover:underline">fiyat uyarıları</Link> buraya yazılır.
        </p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-surface text-sm">
          {rows.map((r) => (
            <li key={r.id} className={r.read ? "opacity-60" : ""}>
              {/* Tıklayınca okundu sayılır ve ilgili sayfa açılır (telefon bildirimiyle aynı yer) */}
              <form action={openNotification}>
                <input type="hidden" name="id" value={r.id} />
                <input type="hidden" name="kind" value={r.kind} />
                <button type="submit" className="flex w-full gap-3 px-4 py-3 text-left hover:bg-white/[0.03]">
                  <span aria-hidden className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${r.read ? "bg-border" : "bg-accent"}`} />
                  <span className="block min-w-0 flex-1">
                    <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <span className="font-medium">{r.title}</span>
                      <span className="text-xs text-muted">
                        <span className={TONE[r.kind] ?? ""}>{KIND_LABEL[r.kind] ?? r.kind}</span> · {when(r.createdAt)}
                      </span>
                    </span>
                    {r.body && <span className="block break-words text-muted [font-variant-numeric:tabular-nums]">{r.body}</span>}
                  </span>
                  <svg aria-hidden viewBox="0 0 24 24" className="mt-1 h-4 w-4 shrink-0 self-start text-muted" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m9 18 6-6-6-6" />
                  </svg>
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}

      <section id="telefon" className="space-y-3 rounded-xl border border-border bg-surface p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-medium">Telefona ve Mac&apos;e bildirim</h2>
          <Link href="/uyarilar" className="text-sm text-seafoam hover:underline">
            Fiyat ve hedef uyarıları →
          </Link>
        </div>
        <PushPanel publicKey={vapidKeys(db).publicKey} devices={devices.length} />
        {devices.length > 0 && <p className="text-xs text-muted">Cihazlar: {devices.map((d) => d.label ?? "cihaz").join(", ")}</p>}
        {kaydedildi && <p className="text-xs text-up">Kaydedildi.</p>}
        <form action={savePushPrefs} className="space-y-2 border-t border-border pt-3 text-sm">
          <p className="text-muted">Dışarıya gönderilecek bildirimler:</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5">
            {PUSH_KINDS.map((k) => (
              <label key={k} className="flex items-center gap-1.5">
                <input type="checkbox" name={`k:${k}`} value="1" defaultChecked={kinds.has(k)} className="accent-[var(--accent)]" />
                {KIND_LABEL[k] ?? k}
              </label>
            ))}
          </div>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" name="mac" value="1" defaultChecked={macNotifyOn(db)} className="accent-[var(--accent)]" />
            Mac&apos;in bildirim merkezine de yaz
          </label>
          <button className="rounded-md border border-border px-3 py-1.5 hover:bg-background">Kaydet</button>
        </form>
      </section>
    </div>
  );
}
