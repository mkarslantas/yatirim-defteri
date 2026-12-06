// Uygulama logosu: mor kare içinde yükselen ok (menüdeki "trend" simgesinin çizgisi). Ana ekran
// simgeleri (public/icon-*.png, apple-touch-icon.png) aynı çizimden üretildi.
export function Logo({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden className={className}>
      <rect width="64" height="64" rx="14" fill="#a586ff" />
      <g
        transform="translate(14 14) scale(1.5)"
        fill="none"
        stroke="#12091f"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M3 17l6-6 4 4 8-8M15 7h6v6" />
      </g>
    </svg>
  );
}
