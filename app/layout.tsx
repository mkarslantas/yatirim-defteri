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

// statusBarStyle "black-translucent" + viewportFit "cover": sayfa saat satırının altına kadar uzanır ve
// yapışkan üst çubuk o şeridi kendi opak zeminiyle kapatır. ("black" denendi, PR 50: iPadOS 26'da şerit
// saydam kalıp kaydırılan içerik arkasından görünüyordu.) iPadOS'un üst kenar karartmasından kaçmak için
// --ust (globals.css) ana ekran uygulamasında 2rem fazladan pay verir.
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
