"use client";

import { useEffect, useState } from "react";
import { useFormStatus } from "react-dom";

/**
 * Geri alınamayan silme için iki dokunuşlu düğme: ilki sorar, ikincisi siler. Birkaç saniye içinde
 * onaylanmazsa eski hâline döner. Bir <form> içinde kullanılır.
 */
export function DeleteButton({ confirm = "Silinsin mi?" }: { confirm?: string }) {
  const [armed, setArmed] = useState(false);
  const { pending } = useFormStatus();
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 6000);
    return () => clearTimeout(t);
  }, [armed]);
  if (!armed && !pending)
    return (
      // key: iki düğme ayrı öğe olmalı. Aynı öğe tıklama sırasında "submit"e dönüşürse ilk dokunuş siler.
      <button key="sor" type="button" onClick={() => setArmed(true)} className="text-xs text-muted hover:text-down">
        Sil
      </button>
    );
  return (
    <button key="sil" type="submit" disabled={pending} className="rounded-md border border-red-500/40 bg-red-500/10 px-2 py-1 text-xs font-medium text-down disabled:opacity-60">
      {pending ? "Siliniyor…" : confirm}
    </button>
  );
}
