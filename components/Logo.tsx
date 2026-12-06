// Uygulama logosu: mor zeminde koyu defter ve yükselen yeşil çizgi. Ana ekran simgeleri
// (public/icon-*.png, apple-touch-icon.png) aynı çizimden üretildi.
export function Logo({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden className={className}>
      <defs>
        <linearGradient id="yd-logo-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#b89dff" />
          <stop offset="1" stopColor="#7b5cf0" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="14" fill="url(#yd-logo-g)" />
      <rect x="15" y="12" width="36" height="42" rx="5" fill="#12091f" />
      <rect x="15" y="12" width="7" height="42" rx="3" fill="#2a1d4a" />
      <g stroke="#3a2c63" strokeWidth="1.5">
        <line x1="26" y1="22" x2="46" y2="22" />
        <line x1="26" y1="31" x2="46" y2="31" />
        <line x1="26" y1="40" x2="46" y2="40" />
      </g>
      <polyline
        points="26,45 32,37 37,40 46,26"
        fill="none"
        stroke="#27c281"
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="46" cy="26" r="3.4" fill="#27c281" />
    </svg>
  );
}
