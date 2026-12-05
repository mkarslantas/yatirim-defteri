"use client";

import { useState } from "react";

/**
 * Dokununca para birimini değiştiren sayı: önce TL (ya da seçili birim), dokununca USD.
 * Sunucu iki metni de hazırlar; burada yalnız hangisinin büyük gösterileceği seçilir.
 */
export function Flip({
  primary,
  secondary,
  primaryLabel,
  secondaryLabel,
  className = "",
  subClassName = "",
  hint = true,
}: {
  primary: React.ReactNode;
  secondary: React.ReactNode;
  primaryLabel: string;
  secondaryLabel: string;
  className?: string;
  subClassName?: string;
  /** "dokun: $" ipucu (bir kez yeterli; tekrarlayan yerlerde kapatılır) */
  hint?: boolean;
}) {
  const [flipped, setFlipped] = useState(false);
  return (
    <button
      type="button"
      onClick={() => setFlipped(!flipped)}
      title={`${flipped ? primaryLabel : secondaryLabel} göster`}
      aria-label={`Para birimini değiştir: ${flipped ? primaryLabel : secondaryLabel}`}
      className="block w-full text-left"
    >
      <span className={`block ${className}`}>{flipped ? secondary : primary}</span>
      <span className={`block text-xs text-muted ${subClassName}`}>
        {flipped ? primary : secondary}
        {hint && <span className="opacity-60"> · dokun: {flipped ? primaryLabel : secondaryLabel}</span>}
      </span>
    </button>
  );
}
