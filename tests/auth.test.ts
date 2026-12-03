import { describe, expect, it } from "vitest";
import { checkPasscode, createSessionToken, verifySessionToken } from "@/lib/auth";

const SECRET = "x".repeat(40);

describe("giriş", () => {
  it("imzalı oturum çerezi doğrulanır, değiştirilmiş ya da süresi dolmuş çerez reddedilir", async () => {
    const t = await createSessionToken(SECRET, 1_000);
    expect(await verifySessionToken(SECRET, t, 2_000)).toBe(true);
    expect(await verifySessionToken("y".repeat(40), t, 2_000)).toBe(false);
    expect(await verifySessionToken(SECRET, t.replace(/^\d+/, "9999999999999"), 2_000)).toBe(false);
    expect(await verifySessionToken(SECRET, t, 1_000 + 31 * 86_400_000)).toBe(false);
    expect(await verifySessionToken(SECRET, undefined)).toBe(false);
  });

  it("şifre kontrolü; şifre tanımlı değilse giriş yok", async () => {
    expect(await checkPasscode("1234", "1234")).toBe(true);
    expect(await checkPasscode("1235", "1234")).toBe(false);
    expect(await checkPasscode("", undefined)).toBe(false);
  });
});
