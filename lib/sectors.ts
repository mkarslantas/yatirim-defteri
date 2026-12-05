/** Yahoo sektör adları → Türkçe etiket ve renk (dağılım kartı ve risk sayfası). */
const SECTORS: Record<string, { label: string; color: string }> = {
  Technology: { label: "Teknoloji", color: "#a586ff" },
  "Communication Services": { label: "İletişim", color: "#5aa2ff" },
  "Consumer Cyclical": { label: "Tüketici (döngüsel)", color: "#f5b14c" },
  "Consumer Defensive": { label: "Tüketici (temel)", color: "#e8c07a" },
  Healthcare: { label: "Sağlık", color: "#27c281" },
  "Financial Services": { label: "Finans", color: "#4fd1c5" },
  Industrials: { label: "Sanayi", color: "#ff8a5c" },
  Energy: { label: "Enerji", color: "#ff5d6c" },
  Utilities: { label: "Altyapı hizmetleri", color: "#9ae6b4" },
  "Real Estate": { label: "Gayrimenkul", color: "#d69e2e" },
  "Basic Materials": { label: "Temel malzeme", color: "#b794f4" },
  ETF: { label: "ETF", color: "#c5cdd9" },
  Bilinmiyor: { label: "Bilinmiyor", color: "#64748b" },
};

export const sectorLabel = (s: string) => SECTORS[s]?.label ?? s;
export const sectorColor = (s: string) => SECTORS[s]?.color ?? "#64748b";
