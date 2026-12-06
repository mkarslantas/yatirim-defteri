"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

/**
 * Bildirim listesinde tıklanabilir satır: ilgili sayfa hemen açılır, okundu bilgisi arka planda yazılır
 * (sunucu işlemini beklemek geçişi saniyelerce geciktiriyordu). Yazılınca üstteki zil sayısı tazelenir.
 */
export function BildirimSatiri({ id, href, read, children }: { id: number; href: string; read: boolean; children: React.ReactNode }) {
  const router = useRouter();
  return (
    <Link
      href={href}
      onClick={() => {
        if (read) return;
        fetch(`/api/bildirim?id=${id}`, { method: "POST", keepalive: true })
          .then(() => router.refresh())
          .catch(() => {});
      }}
      className="flex w-full gap-3 px-4 py-3 text-left hover:bg-white/[0.03]"
    >
      {children}
    </Link>
  );
}
