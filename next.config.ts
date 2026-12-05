import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // better-sqlite3 yerel modüldür; paketlenmez.
  serverExternalPackages: ["better-sqlite3"],
  // Uygulama yalnız Tailscale arkasında çalışır; X-Powered-By başlığını kapat.
  poweredByHeader: false,
  // Geliştirme modundaki köşe simgesini (N) gizle.
  devIndicators: false,
  // Görüntüden işlem ekleme: ekran görüntüleri (en çok 8 MB) sunucu eylemiyle gelir.
  experimental: { serverActions: { bodySizeLimit: "10mb" } },
};

export default nextConfig;
