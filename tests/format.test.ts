import { describe, expect, it } from "vitest";
import { moneyShort } from "@/lib/format";

describe("moneyShort", () => {
  it("10 binin altını tam, üstünü TL'de B (bin), dolarda K ile yazar", () => {
    expect(moneyShort(9876, "USD")).toBe("9.876 $");
    expect(moneyShort(367619, "USD")).toBe("367,6 K $");
    expect(moneyShort(367619, "TRY")).toBe("367,6 B ₺");
  });
  it("1 milyon ve üstünü M ile kısaltır", () => {
    expect(moneyShort(18734747, "TRY")).toBe("18,73 M ₺");
    expect(moneyShort(-2500000, "USD")).toBe("−2,50 M $");
  });
});
