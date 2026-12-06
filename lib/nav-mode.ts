/**
 * Kenar çubuğu durumu çerezde tutulur; sunucu ilk çizimde doğru genişliği verir (titreme olmaz).
 * Sabit ayrı dosyada: "use client" modülünden sunucu bileşenine aktarılan değerler istemci referansına dönüşür.
 */
export const NAV_COOKIE = "yd_nav";
export type NavMode = "auto" | "dar" | "genis";

export const parseNavMode = (v: string | undefined): NavMode => (v === "dar" || v === "genis" ? v : "auto");

/** Geniş menüde kapatılan bölümler (başlıkları virgülle). */
export const MENU_CLOSED_COOKIE = "yd_menu_kapali";
export const parseClosed = (v: string | undefined): string[] => (v ? decodeURIComponent(v).split(",").filter(Boolean) : []);
