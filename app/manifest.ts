import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Yatırım Defteri",
    short_name: "Defter",
    description: "Ailenin yatırım defteri",
    start_url: "/",
    display: "standalone",
    background_color: "#1a2332",
    theme_color: "#1a2332",
    lang: "tr",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
