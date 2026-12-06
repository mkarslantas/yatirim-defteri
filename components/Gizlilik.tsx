"use client";

import { useEffect, useState } from "react";
import { setPushPrivacy } from "@/app/alert-actions";
import { GIZLI_COOKIE } from "@/lib/gizlilik";
import { startMasking, stopMasking } from "@/lib/gizlilik-dom";

const YEAR = 60 * 60 * 24 * 365;

/** Çerez cihazın kendisinde tutulur: telefonda gizleyince Mac'te açık kalır. */
const cookieOn = () => document.cookie.split("; ").includes(`${GIZLI_COOKIE}=1`);

function apply(on: boolean) {
  document.cookie = `${GIZLI_COOKIE}=${on ? "1" : "0"}; path=/; max-age=${5 * YEAR}; samesite=lax`;
  if (on) {
    document.documentElement.setAttribute("data-gizli", "");
    startMasking();
  } else {
    stopMasking();
    document.documentElement.removeAttribute("data-gizli");
  }
  window.dispatchEvent(new CustomEvent("yd-gizli", { detail: on }));
}

/** Bu cihaz telefona bildirim alıyorsa, bildirimlerdeki tutarlar da aynı seçime uysun. */
async function syncPush(on: boolean) {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    const sub = await reg?.pushManager?.getSubscription();
    if (sub) await setPushPrivacy(sub.endpoint, on);
  } catch {
    /* bildirim yoksa ya da ağ yoksa ekrandaki gizleme yine çalışır */
  }
}

/** Kök düzende bir kez: gizli kip açıksa sayfa yüklenince maskelemeyi başlatır. */
export function GizlilikBaslat() {
  useEffect(() => {
    if (cookieOn() || document.documentElement.hasAttribute("data-gizli")) apply(true);
  }, []);
  return null;
}

/** Üst çubuktaki göz düğmesi. */
export function GizlilikDugmesi({ initial }: { initial: boolean }) {
  const [on, setOn] = useState(initial);
  useEffect(() => {
    setOn(cookieOn());
    const h = (e: Event) => setOn((e as CustomEvent<boolean>).detail);
    window.addEventListener("yd-gizli", h);
    return () => window.removeEventListener("yd-gizli", h);
  }, []);
  const toggle = () => {
    const next = !on;
    apply(next);
    setOn(next);
    void syncPush(next);
  };
  const label = on ? "Rakamları göster" : "Rakamları gizle";
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={on}
      aria-label={label}
      title={label}
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-surface hover:text-foreground ${on ? "text-accent" : "text-foreground/80"}`}
    >
      <svg aria-hidden viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {on ? (
          <>
            <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
            <path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
            <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
            <path d="m2 2 20 20" />
          </>
        ) : (
          <>
            <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
            <circle cx="12" cy="12" r="3" />
          </>
        )}
      </svg>
    </button>
  );
}
