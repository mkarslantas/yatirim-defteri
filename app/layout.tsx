import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { RegisterSW } from "@/components/RegisterSW";
import "./globals.css";

/** Ocean Depths teması: DejaVu Sans (başlık kalın, metin normal). */
const dejavu = localFont({
  src: [
    { path: "./fonts/DejaVuSans.ttf", weight: "400", style: "normal" },
    { path: "./fonts/DejaVuSans-Bold.ttf", weight: "700", style: "normal" },
  ],
  variable: "--font-dejavu",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Yatırım Defteri",
  description: "Ailenin yatırım defteri",
  appleWebApp: { capable: true, title: "Defter", statusBarStyle: "black-translucent" },
  icons: { icon: "/icon-192.png", apple: "/apple-touch-icon.png" },
};

export const viewport: Viewport = { themeColor: "#1a2332" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="tr">
      <body className={`${dejavu.variable} antialiased`}>
        {children}
        <RegisterSW />
      </body>
    </html>
  );
}
