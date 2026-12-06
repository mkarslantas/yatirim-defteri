import { describe, expect, it } from "vitest";
import { maskPieces, maskText } from "@/lib/gizlilik";

describe("maskText", () => {
  it.each([
    ["1.234,56 $", "**** $"],
    ["−12,00 ₺", "**** ₺"],
    ["+3,40 $", "**** $"],
    ["Toplam 9.696 $ · %12,3", "Toplam **** $ · %12,3"],
    ["1,2M ₺", "**** ₺"],
    ["$1,2M", "$****"],
    ["$850", "$****"],
    ["12B ₺", "**** ₺"],
    ["125.000 TL birikim", "**** TL birikim"],
    ["1,2 milyon TL", "**** TL"],
    ["3.200 dolar kâr", "**** dolar kâr"],
    ["11.809,19 USDT", "**** USDT"],
    ["12 adet", "**** adet"],
    ["444 g altın", "**** g altın"],
    ["12 × 230,00 $", "**** × **** $"],
    ["AAPL: 3 adet sat (690,00 $)", "AAPL: **** adet sat (**** $)"],
  ])("%s → %s", (a, b) => expect(maskText(a)).toBe(b));

  it.each(["%35,3", "−%2,10", "29.10.2026", "Son 200 günlük", "Sağlık skoru 72", "USD/TRY 42,1234", "Beta 1,12 · 60 gün", "3 hisse"])("dokunmaz: %s", (a) =>
    expect(maskText(a)).toBe(a),
  );

  it("all: her sayıyı gizler", () => expect(maskText("12,5 / 3", true)).toBe("**** / ****"));
});

describe("maskPieces", () => {
  it("parçalara bölünmüş tutarı birlikte okur", () => {
    expect(maskPieces(["12", " @ ", "230,00 $"])).toEqual(["****", " @ ", "**** $"]);
    expect(maskPieces(["1.234", " ₺"])).toEqual(["****", " ₺"]);
  });
  it("tutar yoksa aynen döner", () => expect(maskPieces(["Skor ", "72"])).toEqual(["Skor ", "72"]));
});
