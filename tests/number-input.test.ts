import { describe, expect, it } from "vitest";
import { parseTrNumber, toTrInput } from "@/lib/number-input";
import { decimal, optionalDecimal, plainDecimal } from "@/lib/ledger-write";

describe("Türkçe sayı girişi", () => {
  it("binlik nokta ile ondalık nokta ayrılır", () => {
    expect(parseTrNumber("1.234")).toBe("1234");
    expect(parseTrNumber("1.250,50")).toBe("1250.50");
    expect(parseTrNumber("12.345.678")).toBe("12345678");
    // Sıfırla başlayan ya da üçerli gruplanmayan nokta ondalıktır
    expect(parseTrNumber("0.125")).toBe("0.125");
    expect(parseTrNumber("12.5")).toBe("12.5");
    expect(parseTrNumber("0,125")).toBe("0.125");
  });
  it("belirsiz ya da bozuk yazım kabul edilmez", () => {
    for (const v of ["1,234.56", "1.2.3", "abc", "", "1,2,3", "--5"]) expect(parseTrNumber(v), v).toBeNull();
    expect(decimal.safeParse("1,234.56").success).toBe(false);
  });
  it("makineden gelen sayı olduğu gibi kalır (görüntüden okunan 1,867 adet 1867 olmaz)", () => {
    expect(plainDecimal.parse(1.867)).toBe("1.867");
    expect(plainDecimal.parse(0.00001234)).toBe("0.00001234");
    // Form alanına yazılan değer geri okununca aynı kalır
    for (const v of ["1.867", "45.125", "6.913796768", "1250.5", "0.125"]) expect(parseTrNumber(toTrInput(v))).toBe(v);
  });
});

describe("okunamayan sayı iletisi", () => {
  it("Türkçedir", () => {
    const msg = (r: { success: boolean; error?: { issues: { message: string }[] } }) => r.error?.issues[0].message;
    expect(msg(plainDecimal.safeParse("1,2,3"))).toBe("Sayı girin (ör. 12,5)");
    expect(msg(optionalDecimal.safeParse("abc"))).toBe("Sayı girin (ör. 12,5)");
    expect(optionalDecimal.parse("")).toBeUndefined();
    expect(optionalDecimal.parse("70.000")).toBe("70000");
  });
});
