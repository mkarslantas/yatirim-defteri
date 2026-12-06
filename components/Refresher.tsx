"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

const AUTO_MS = 60_000;
/** Yenilemek için gereken çekme mesafesi (px, parmak hareketinin yarısı sayılır) */
const PULL = 64;

/** Bir alana yazılırken yenileme yapılmaz: form doldururken sayfa altından değişmesin. */
const typing = () => {
  const el = document.activeElement;
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
};

/** Ana ekrana eklenmiş uygulama (tarayıcı çubuğu yok): tarayıcının kendi "aşağı çek, yenile" hareketi çalışmaz. */
const standalone = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/**
 * Verileri güncel tutar:
 * - Sayfa açık ve görünürken dakikada bir sunucudan yeniler (fiyat önbelleği de 60 sn).
 * - Uygulamaya geri dönüldüğünde (sekme/telefon uyanınca) bir dakikadan eskiyse hemen yeniler.
 * - Ana ekrandan açıldığında sayfanın en üstünde aşağı çekince yeniler.
 * Yenileme sayfayı baştan yüklemez: kaydırma konumu ve açık formlar korunur.
 */
export function Refresher() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [pull, setPull] = useState(0);
  // Kendiliğinden yenileme sessizdir; "Güncelleniyor" yalnız elle çekince görünür
  const [manual, setManual] = useState(false);
  const last = useRef(0);
  const pullRef = useRef(0);

  useEffect(() => {
    last.current = Date.now();
    const refresh = (byHand = false) => {
      setManual(byHand);
      last.current = Date.now();
      start(() => router.refresh());
    };
    const auto = () => {
      if (document.visibilityState === "visible" && !typing() && Date.now() - last.current >= AUTO_MS) refresh();
    };
    const id = setInterval(auto, 5_000);
    document.addEventListener("visibilitychange", auto);

    let startY: number | null = null;
    const set = (v: number) => {
      pullRef.current = v;
      setPull(v);
    };
    const onStart = (e: TouchEvent) => {
      startY = standalone() && window.scrollY <= 0 && e.touches.length === 1 ? e.touches[0].clientY : null;
    };
    const onMove = (e: TouchEvent) => {
      if (startY === null) return;
      const d = (e.touches[0].clientY - startY) / 2;
      if (d <= 0 || window.scrollY > 0) {
        if (pullRef.current) set(0);
        if (window.scrollY > 0) startY = null;
        return;
      }
      set(Math.min(d, PULL * 1.5));
    };
    const onEnd = () => {
      if (startY !== null && pullRef.current >= PULL) refresh(true);
      startY = null;
      set(0);
    };
    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: true });
    document.addEventListener("touchend", onEnd);
    document.addEventListener("touchcancel", onEnd);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", auto);
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd);
      document.removeEventListener("touchcancel", onEnd);
    };
  }, [router]);

  const pulling = pull > 0;
  if (!pulling && !(pending && manual)) return null;
  const ready = pull >= PULL;
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-[env(safe-area-inset-top)] z-50 flex justify-center"
      style={{ transform: `translateY(${pulling ? pull : 12}px)`, transition: pulling ? "none" : "transform 150ms" }}
    >
      <span className="flex items-center gap-2 rounded-full border border-border bg-surface-2 px-3 py-1.5 text-xs text-muted shadow-lg">
        <span
          aria-hidden
          className={`h-3 w-3 rounded-full border-2 border-accent border-t-transparent ${pending && !pulling ? "animate-spin" : ""}`}
          style={pulling ? { transform: `rotate(${pull * 4}deg)` } : undefined}
        />
        {pulling ? (ready ? "Bırak, yenilensin" : "Yenilemek için çek") : "Güncelleniyor"}
      </span>
    </div>
  );
}
