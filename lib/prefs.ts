import { cookies } from "next/headers";
import type { Currency, Scope } from "./engine";

/** Son seçilen kapsam ve para birimi çerezde hatırlanır (§1). */
export const SCOPE_COOKIE = "yd_scope";
export const CURRENCY_COOKIE = "yd_ccy";

export function parseScope(v: string | undefined): Scope {
  if (v?.startsWith("owner:")) return { kind: "owner", ownerId: v.slice(6) };
  return { kind: "family" };
}

export const scopeKey = (s: Scope) => (s.kind === "family" ? "family" : `owner:${s.ownerId}`);

export async function getPrefs(): Promise<{ scope: Scope; currency: Currency }> {
  const jar = await cookies();
  return {
    scope: parseScope(jar.get(SCOPE_COOKIE)?.value),
    currency: jar.get(CURRENCY_COOKIE)?.value === "USD" ? "USD" : "TRY",
  };
}
