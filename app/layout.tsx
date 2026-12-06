import type { Metadata, Viewport } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import { cookies } from "next/headers";
import { GizlilikBaslat } from "@/components/Gizlilik";
import { RegisterSW } from "@/components/RegisterSW";
import { GIZLI_COOKIE } from "@/lib/gizlilik";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Yatırım Defteri", template: "%s · Yatırım Defteri" },
  description: "Ailenin yatırım defteri",
  appleWebApp: { capable: true, title: "Defter", statusBarStyle: "black-translucent" },
  icons: { icon: "/icon-192.png", apple: "/apple-touch-icon.png" },
};

// viewportFit "cover": ana ekrandan açılınca (black-translucent) sayfa saat çubuğunun altına uzanır;
// env(safe-area-inset-*) değerleri yalnız bununla dolar ve üst çubuk/kenar çubuğu o kadar aşağıdan başlar.
export const viewport: Viewport = { themeColor: "#0d1218", viewportFit: "cover" };

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Rakamlar gizliyse sayfa, maskeleme bitene kadar görünmez çizilir (globals.css); gerçek tutar bir an bile parlamaz.
  const gizli = (await cookies()).get(GIZLI_COOKIE)?.value === "1";
  return (
    // Yazı tipi değişkenleri <html> üzerinde olmalı: tema (--font-sans) :root'ta çözülür; <body>'de
    // tanımlanırsa orada görünmez, Geist yerine tarayıcının varsayılan yazı tipi kullanılır.
    <html lang="tr" data-gizli={gizli ? "" : undefined} className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body className="antialiased">
        {children}
        <RegisterSW />
        <GizlilikBaslat />
      </body>
    </html>
  );
}
