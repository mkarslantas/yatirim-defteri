import { clearReadNotifications, readAllNotifications } from "@/app/notify-actions";
import { getDb } from "@/lib/db/client";
import { KIND_LABEL, listNotifications } from "@/lib/today";

export const dynamic = "force-dynamic";

const TONE: Record<string, string> = { ozet: "text-seafoam", hareket: "text-amber-300", vade: "text-amber-300", kural: "text-down", midas: "text-accent", yedek: "text-down", rapor: "text-seafoam" };
/** Kayıt zamanı UTC; İstanbul saatiyle gösterilir. */
const when = (s: string) =>
  new Date(s).toLocaleString("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });

/** Bildirim kutusu: günlük özet, sert hareket, mevduat vadesi ve kural uyarıları. */
export default function NotificationsPage() {
  const rows = listNotifications(getDb());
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
          Henüz bildirim yok. Her işlem günü kapanışından sonra günlük özet, %5&apos;i aşan hareketler, 7 gün içinde dolan mevduat vadeleri ve aşılan kurallar buraya yazılır.
        </p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-surface text-sm">
          {rows.map((r) => (
            <li key={r.id} className={`flex gap-3 px-4 py-3 ${r.read ? "opacity-60" : ""}`}>
              <span aria-hidden className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${r.read ? "bg-border" : "bg-accent"}`} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="font-medium">{r.title}</span>
                  <span className="text-xs text-muted">
                    <span className={TONE[r.kind] ?? ""}>{KIND_LABEL[r.kind] ?? r.kind}</span> · {when(r.createdAt)}
                  </span>
                </div>
                {r.body && <p className="num text-muted">{r.body}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
