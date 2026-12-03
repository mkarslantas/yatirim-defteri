import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import "./globals.css";

export const metadata: Metadata = {
  title: "Yatırım Defteri",
  description: "Ailenin yatırım defteri",
};

export const viewport: Viewport = { themeColor: "#0d1218" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="tr">
      <body className={`${GeistSans.variable} antialiased`}>{children}</body>
    </html>
  );
}
