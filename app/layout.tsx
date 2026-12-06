import type { Metadata, Viewport } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import { cookies } from "next/headers";
import { GizlilikBaslat } from "@/components/Gizlilik";
import { RegisterSW } from "@/components/RegisterSW";
import { GIZLI_COOKIE } from "@/lib/gizlilik";
import "./globals.css";

export const metadata: Metadata = {
  title: "Yatırım Defteri",
  description: "Ailenin yatırım defteri",
  appleWebApp: { capable: true, title: "Defter", statusBarStyle: "black-translucent" },
  icons: { icon: "/icon-192.png", apple: "/apple-touch-icon.png" },
};

export const viewport: Viewport = { themeColor: "#0d1218" };

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Rakamlar gizliyse sayfa, maskeleme bitene kadar görünmez çizilir (globals.css); gerçek tutar bir an bile parlamaz.
  const gizli = (await cookies()).get(GIZLI_COOKIE)?.value === "1";
  return (
    <html lang="tr" data-gizli={gizli ? "" : undefined}>
      <body className={`${GeistSans.variable} ${GeistMono.variable} antialiased`}>
        {children}
        <RegisterSW />
        <GizlilikBaslat />
      </body>
    </html>
  );
}
