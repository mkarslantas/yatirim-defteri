"use client";

import { useEffect, useState } from "react";

/**
 * Bağlantı yokken üstte şerit: telefon, sayfanın en son açıldığı hâlini gösteriyorsa ("eski veri")
 * bunu açıkça söyler. Uygulama Mac'e ulaşamayınca (Tailscale kapalı, Mac uyuyor) da çıkar.
 */
export function Cevrimdisi() {
  const [state, setState] = useState<{ off: boolean; at: string | null }>({ off: false, at: null });
  useEffect(() => {
    const check = () => {
      const at = document.documentElement.getAttribute("data-cevrimdisi");
      setState({ off: at !== null || !navigator.onLine, at: at || null });
    };
    check();
    window.addEventListener("online", check);
    window.addEventListener("offline", check);
    return () => {
      window.removeEventListener("online", check);
      window.removeEventListener("offline", check);
    };
  }, []);
  if (!state.off) return null;
  const at = state.at ? new Date(state.at) : null;
  return (
    <p role="status" className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-300">
      Çevrimdışı: uygulamaya ulaşılamıyor.{" "}
      {at && !Number.isNaN(at.getTime())
        ? `Bu sayfa ${at.toLocaleDateString("tr-TR", { day: "numeric", month: "short" })} ${at.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })} itibarıyla; rakamlar güncel olmayabilir.`
        : "Gördüğün rakamlar güncel olmayabilir."}
    </p>
  );
}

/** Giriş sayfasında: oturum kapandıysa telefonda saklanan sayfa kopyalarını sil. */
export function OnbellekTemizle() {
  useEffect(() => {
    navigator.serviceWorker?.controller?.postMessage("oturum-kapandi");
  }, []);
  return null;
}
