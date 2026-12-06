import Link from "next/link";

/** Bildirim zili: okunmamış sayısıyla (üst çubukta telefonda, sol menüde tablet/masaüstünde). */
export function Zil({ unread, className = "" }: { unread: number; className?: string }) {
  return (
    <Link
      href="/bildirimler"
      aria-label={unread ? `Bildirimler, ${unread} okunmamış` : "Bildirimler"}
      title="Bildirimler"
      className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-foreground ${className}`}
    >
      <svg aria-hidden viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
        <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      </svg>
      {unread > 0 && (
        <span className="num absolute -right-1 -top-1 min-w-4 rounded-full bg-accent px-1 text-center text-[10px] font-semibold leading-4 text-accent-fg">{unread > 99 ? "99+" : unread}</span>
      )}
    </Link>
  );
}
