import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // better-sqlite3 yerel modüldür; paketlenmez.
  serverExternalPackages: ["better-sqlite3"],
  // Uygulama yalnız Tailscale arkasında çalışır; X-Powered-By başlığını kapat.
  poweredByHeader: false,
};

export default nextConfig;
