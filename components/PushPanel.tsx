"use client";

import { useEffect, useState, useTransition } from "react";
import { removePushSubscription, savePushSubscription, sendTestPush } from "@/app/alert-actions";

type State = "loading" | "unsupported" | "insecure" | "ios-install" | "denied" | "off" | "on";

function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function deviceLabel(): string {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "iPad";
  if (/Android/.test(ua)) return "Android";
  if (/Macintosh/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows";
  return "Tarayıcı";
}

async function registration() {
  return (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js"));
}

/** "Bu cihaza bildirim gönder": Web Push aboneliği açar / kapatır, deneme bildirimi gönderir. */
export function PushPanel({ publicKey, devices }: { publicKey: string; devices: number }) {
  const [state, setState] = useState<State>("loading");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    (async () => {
      const ios = /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
      const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
      if (!window.isSecureContext) return setState("insecure");
      if (ios && !standalone) return setState("ios-install");
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setState("unsupported");
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      setState(sub ? "on" : "off");
    })().catch(() => setState("unsupported"));
  }, []);

  const enable = () =>
    start(async () => {
      setMsg(null);
      try {
        const perm = await Notification.requestPermission();
        if (perm !== "granted") return setState(perm === "denied" ? "denied" : "off");
        const reg = await registration();
        await navigator.serviceWorker.ready;
        const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) }));
        await savePushSubscription(sub.toJSON() as never, deviceLabel());
        setState("on");
        setMsg("Açıldı. Bir deneme bildirimi gönderebilirsin.");
      } catch (e) {
        setMsg(`Açılamadı: ${e instanceof Error ? e.message : String(e)}`);
      }
    });

  const disable = () =>
    start(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await removePushSubscription(sub.endpoint);
        await sub.unsubscribe();
      }
      setState("off");
      setMsg("Bu cihaza bildirim kapatıldı.");
    });

  const test = () => start(async () => setMsg(await sendTestPush()));

  const btn = "rounded-md border border-border px-3 py-1.5 text-sm hover:bg-background disabled:opacity-50";
  return (
    <div className="space-y-2 text-sm">
      {state === "loading" && <p className="text-muted">Denetleniyor…</p>}
      {state === "insecure" && (
        <p className="text-muted">
          Bildirim için uygulama <b>https://</b> adresiyle açılmalı. Telefonda Tailscale adresini (…ts.net) kullan; http://…:3000 ile açılan sayfada tarayıcı bildirime izin vermez.
        </p>
      )}
      {state === "ios-install" && (
        <p className="text-muted">
          iPhone&apos;da bildirim yalnız ana ekrana eklenmiş uygulamada çalışır: Safari&apos;de Paylaş → <b>Ana Ekrana Ekle</b>, sonra uygulamayı ana ekrandaki simgeden açıp bu sayfaya dön.
        </p>
      )}
      {state === "unsupported" && <p className="text-muted">Bu tarayıcı Web Push desteklemiyor.</p>}
      {state === "denied" && <p className="text-muted">Bildirim izni reddedilmiş. Telefonun Ayarlar → Bildirimler → Yatırım Defteri bölümünden izin ver, sonra sayfayı yenile.</p>}
      {(state === "off" || state === "on") && (
        <div className="flex flex-wrap items-center gap-2">
          <span className={state === "on" ? "text-up" : "text-muted"}>{state === "on" ? "Bu cihaza bildirim açık" : "Bu cihaza bildirim kapalı"}</span>
          {state === "off" ? (
            <button onClick={enable} disabled={pending} className="rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-accent-fg hover:bg-accent-strong disabled:opacity-50">
              Bu cihazda aç
            </button>
          ) : (
            <button onClick={disable} disabled={pending} className={btn}>
              Kapat
            </button>
          )}
        </div>
      )}
      {devices > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted">Kayıtlı cihaz: {devices}</span>
          <button onClick={test} disabled={pending} className={btn}>
            Deneme bildirimi gönder
          </button>
        </div>
      )}
      {msg && <p className="text-xs text-muted">{msg}</p>}
    </div>
  );
}
