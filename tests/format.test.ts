import { describe, expect, it } from "vitest";
import { moneyShort } from "@/lib/format";

describe("moneyShort", () => {
  it("1 milyonun altını tam yazar", () => {
    expect(moneyShort(367619, "USD")).toBe("367.619 $");
  });
  it("1 milyon ve üstünü M ile kısaltır", () => {
    expect(moneyShort(18734747, "TRY")).toBe("18,73 M ₺");
    expect(moneyShort(-2500000, "USD")).toBe("−2,50 M $");
  });
});
