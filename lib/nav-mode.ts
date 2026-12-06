/**
 * Kenar çubuğu durumu çerezde tutulur; sunucu ilk çizimde doğru genişliği verir (titreme olmaz).
 * Sabit ayrı dosyada: "use client" modülünden sunucu bileşenine aktarılan değerler istemci referansına dönüşür.
 */
export const NAV_COOKIE = "yd_nav";
export type NavMode = "auto" | "dar" | "genis";

export const parseNavMode = (v: string | undefined): NavMode => (v === "dar" || v === "genis" ? v : "auto");
