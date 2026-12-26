import { execFile } from "node:child_process";
import { asc, desc, eq, gt } from "drizzle-orm";
import webpush from "web-push";
import type { DB } from "./db/client";
import { appSettings, notifications, pushSubscriptions } from "./db/schema";
import { maskText, PUSH_GIZLI_KEY } from "./gizlilik";
import { setting } from "./snapshots";

/**
 * Bildirimleri uygulamanın dışına taşır: telefona / tarayıcıya Web Push ve (isteğe bağlı) Mac
 * bildirim merkezi. Bildirim kutusuna hangi yoldan yazılırsa yazılsın (günlük özet, kural, fiyat
 * uyarısı…) worker her dakika yeni satırları buradan gönderir; böylece tek kaynak bildirimler tablosudur.
 */

export const PUSH_KINDS = ["fiyat", "koruma", "hedef", "kural", "hareket", "vade", "ozet", "midas", "yedek", "rapor", "bolunme"] as const;
const LAST_ID = "push_last_id";
const KINDS = "push_kinds";
const MAC = "mac_notify";
const VAPID = "push_vapid";

const put = (db: DB, key: string, value: string) =>
  db.insert(appSettings).values({ key, value }).onConflictDoUpdate({ target: appSettings.key, set: { value } }).run();

/** Hangi bildirim türleri dışarı gönderilir (varsayılan: hepsi). */
export function pushKinds(db: DB): string[] {
  const raw = setting(db, KINDS);
  if (!raw) return [...PUSH_KINDS];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [...PUSH_KINDS];
  } catch {
    return [...PUSH_KINDS];
  }
}
export const setPushKinds = (db: DB, kinds: string[]) => put(db, KINDS, JSON.stringify(kinds.filter((k) => (PUSH_KINDS as readonly string[]).includes(k))));

/** Yeni eklenen bir tür: gönderilecekleri önceden seçip kaydetmiş kullanıcıda kapalı kalmasın. */
export function enablePushKind(db: DB, kind: (typeof PUSH_KINDS)[number]) {
  if (setting(db, KINDS)) setPushKinds(db, [...pushKinds(db), kind]);
}

export const macNotifyOn = (db: DB) => setting(db, MAC) === "1";
export const setMacNotify = (db: DB, on: boolean) => put(db, MAC, on ? "1" : "0");

/** VAPID anahtarları: ilk kullanımda üretilir ve veritabanında saklanır (yedekle birlikte taşınır). */
export function vapidKeys(db: DB): { publicKey: string; privateKey: string } {
  const raw = setting(db, VAPID);
  if (raw) return JSON.parse(raw);
  const k = webpush.generateVAPIDKeys();
  put(db, VAPID, JSON.stringify(k));
  return k;
}

export interface SubscriptionJson {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export function saveSubscription(db: DB, sub: SubscriptionJson, label: string | null) {
  if (!sub?.endpoint?.startsWith("https://") || !sub.keys?.p256dh || !sub.keys?.auth) throw new Error("Geçersiz abonelik");
  db.insert(pushSubscriptions)
    .values({ endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, label })
    .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { p256dh: sub.keys.p256dh, auth: sub.keys.auth, label } })
    .run();
}
/** Rakamları gizli cihazlar: göz düğmesi o cihazda kapalıyken telefona giden bildirimde de tutar `****` olur. */
export function pushGizli(db: DB): Set<string> {
  try {
    const v = JSON.parse(setting(db, PUSH_GIZLI_KEY) ?? "[]");
    return new Set(Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}
export function setPushGizli(db: DB, endpoint: string, on: boolean) {
  const set = pushGizli(db);
  if (on) set.add(endpoint);
  else set.delete(endpoint);
  // Silinmiş aboneliklerin adresleri birikmesin.
  const live = new Set(listSubscriptions(db).map((s) => s.endpoint));
  put(db, PUSH_GIZLI_KEY, JSON.stringify([...set].filter((e) => live.has(e))));
}

export const removeSubscription = (db: DB, endpoint: string) => db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint)).run();
export const listSubscriptions = (db: DB) => db.select().from(pushSubscriptions).orderBy(asc(pushSubscriptions.createdAt)).all();

export interface PushMessage {
  title: string;
  body: string;
  url: string;
  tag?: string;
}

export type Sender = (sub: SubscriptionJson, payload: string) => Promise<void>;

function defaultSender(db: DB): Sender {
  const k = vapidKeys(db);
  const subject = process.env.VAPID_SUBJECT ?? "mailto:bildirim@yatirim-defteri.app";
  return async (sub, payload) => {
    await webpush.sendNotification(sub, payload, { vapidDetails: { subject, publicKey: k.publicKey, privateKey: k.privateKey }, TTL: 12 * 3600, urgency: "high" });
  };
}

/** Tüm abonelere gönderir; süresi dolmuş (404/410) abonelikleri siler. Gönderilen abone sayısı döner. */
export async function sendToAll(db: DB, msg: PushMessage, sender: Sender = defaultSender(db)): Promise<{ sent: number; removed: number; errors: string[] }> {
  let sent = 0;
  let removed = 0;
  const errors: string[] = [];
  const hidden = pushGizli(db);
  const masked = { ...msg, title: maskText(msg.title), body: maskText(msg.body) };
  for (const s of listSubscriptions(db)) {
    try {
      await sender({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(hidden.has(s.endpoint) ? masked : msg));
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) {
        removeSubscription(db, s.endpoint);
        removed++;
      } else errors.push(`${s.label ?? "cihaz"}: ${code ?? ""} ${e instanceof Error ? e.message : String(e)}`.trim());
    }
  }
  return { sent, removed, errors };
}

/** Mac bildirim merkezine yazar (yalnız macOS). */
export function macNotify(title: string, body: string): Promise<void> {
  if (process.platform !== "darwin") return Promise.resolve();
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  const script = `display notification "${esc(body)}" with title "Yatırım Defteri" subtitle "${esc(title)}" sound name "Glass"`;
  return new Promise((resolve) => execFile("osascript", ["-e", script], () => resolve()));
}

const URL_OF: Record<string, string> = { koruma: "/koruma", fiyat: "/uyarilar", hedef: "/uyarilar", kural: "/kurallar", vade: "/mevduat", hareket: "/", ozet: "/", rapor: "/rapor", yedek: "/yedekler", midas: "/islemler" };
/** Bildirime tıklanınca gidilecek sayfa (telefon bildirimi ve Bildirimler listesi aynı yeri açar). */
export const notificationUrl = (kind: string) => URL_OF[kind] ?? "/bildirimler";

/**
 * Henüz gönderilmemiş bildirimleri telefona ve Mac'e gönderir. İlk çalıştırmada eski bildirimler
 * gönderilmez (yalnız bundan sonrakiler). Gönderilen bildirim sayısı döner.
 */
export async function deliverPending(db: DB, opts: { sender?: Sender; mac?: (t: string, b: string) => Promise<void> } = {}): Promise<number> {
  const raw = setting(db, LAST_ID);
  if (raw == null) {
    const max = db.select({ id: notifications.id }).from(notifications).orderBy(desc(notifications.id)).limit(1).get()?.id ?? 0;
    put(db, LAST_ID, String(max));
    return 0;
  }
  const rows = db.select().from(notifications).where(gt(notifications.id, Number(raw))).orderBy(asc(notifications.id)).limit(20).all();
  if (!rows.length) return 0;
  const kinds = new Set(pushKinds(db));
  const hasSubs = listSubscriptions(db).length > 0;
  const mac = macNotifyOn(db);
  let n = 0;
  for (const r of rows) {
    if (kinds.has(r.kind)) {
      if (hasSubs) await sendToAll(db, { title: r.title, body: r.body ?? "", url: notificationUrl(r.kind), tag: `n${r.id}` }, opts.sender);
      if (mac) await (opts.mac ?? macNotify)(r.title, r.body ?? "");
      n++;
    }
    // Gönderim hatası tekrar denenmez: aynı bildirimin kuyrukta birikip her dakika yeniden gitmesini önler.
    put(db, LAST_ID, String(r.id));
  }
  return n;
}
