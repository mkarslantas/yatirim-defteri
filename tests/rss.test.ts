import { describe, expect, it } from "vitest";
import { mergeNews } from "@/lib/news";
import { fetchRss, matcher, parseRss, shortName } from "@/lib/rss";

const google = `<?xml version="1.0"?><rss><channel><title>x</title>
<item><title>Nvidia &amp; AMD rally on AI demand - Reuters</title><link>https://news.google.com/a1</link><pubDate>Sat, 06 Dec 2026 10:00:00 GMT</pubDate><source url="https://reuters.com">Reuters</source></item>
<item><title><![CDATA[Micron (MU) cuts outlook]]></title><link>https://news.google.com/a2</link><pubDate>Sat, 06 Dec 2026 09:00:00 GMT</pubDate><source url="https://cnbc.com">CNBC</source></item>
<item><title>bozuk tarih</title><link>https://x</link><pubDate>yok</pubDate></item>
</channel></rss>`;

const atom = `<feed><entry><title>Fed holds rates</title><link href="https://example.com/fed"/><updated>2026-12-06T08:00:00Z</updated></entry></feed>`;

describe("parseRss", () => {
  it("RSS: kaynak adı ayrılır, CDATA ve & çözülür, tarihi bozuk girdi atlanır", () => {
    const r = parseRss(google, "Google Haberler");
    expect(r).toEqual([
      { title: "Nvidia & AMD rally on AI demand", link: "https://news.google.com/a1", time: "2026-12-06T10:00:00.000Z", publisher: "Reuters" },
      { title: "Micron (MU) cuts outlook", link: "https://news.google.com/a2", time: "2026-12-06T09:00:00.000Z", publisher: "CNBC" },
    ]);
  });
  it("Atom", () => {
    expect(parseRss(atom, "MarketWatch")).toEqual([{ title: "Fed holds rates", link: "https://example.com/fed", time: "2026-12-06T08:00:00.000Z", publisher: "MarketWatch" }]);
  });
});

describe("eşleştirme", () => {
  it("şirket kısa adı", () => {
    expect(shortName("NVIDIA Corporation")).toBe("NVIDIA");
    expect(shortName("Amazon.com, Inc.")).toBe("Amazon com");
    expect(shortName("Co")).toBeNull();
  });
  it("3+ harfli sembol ya da ad; 2 harfli sembol yalnız $MU / (MU)", () => {
    const m = matcher([
      { ticker: "NVDA", name: "NVIDIA" },
      { ticker: "MU", name: null },
      { ticker: "BE", name: null },
    ]);
    expect(m("Nvidia & AMD rally")).toEqual(["NVDA"]);
    expect(m("Micron (MU) cuts outlook")).toEqual(["MU"]);
    expect(m("Stocks to BE watched: NVDAX fund")).toEqual([]);
  });
});

describe("fetchRss", () => {
  it("hisse kaynağı o hisseye bağlanır, piyasa kaynağı başlıktaki adlara; hatalı kaynak sayılır", async () => {
    const r = await fetchRss([{ ticker: "NVDA", name: "NVIDIA" }], async (url) => {
      if (url.includes("news.google.com")) return google;
      if (url.includes("cnbc")) return atom;
      throw new Error("HTTP 403");
    });
    const g = r.fresh.find((f) => f.query === "NVDA")!;
    expect(g.items.map((i) => [i.title, i.tickers])).toEqual([
      ["Nvidia & AMD rally on AI demand", ["NVDA"]],
      ["Micron (MU) cuts outlook", ["NVDA"]],
    ]);
    expect(r.fresh.find((f) => f.query === "")!.items[0].tickers).toEqual([]);
    expect(r.failed.sort()).toEqual(["Bloomberg HT×1", "MarketWatch×1", "Nasdaq×1", "Seeking Alpha×1"]);
  });
});

describe("mergeNews başlık tekilleştirme", () => {
  it("aynı başlık ikinci kaynaktan gelirse eklenmez, ilgili hisseleri birleşir", () => {
    const t = "2026-12-06T10:00:00.000Z";
    const m = mergeNews(
      [],
      [
        { query: "NVDA", items: [{ id: "y1", title: "Nvidia rallies!", publisher: "Yahoo", link: "a", time: t, tickers: [] }] },
        { query: "AMD", items: [{ id: "rss:1", title: "NVIDIA rallies", publisher: "Reuters", link: "b", time: t, tickers: ["AMD"] }] },
      ],
      ["NVDA", "AMD"],
      new Date("2026-12-06T12:00:00Z"),
    );
    expect(m.map((h) => [h.id, h.ilgili])).toEqual([["y1", ["NVDA", "AMD"]]]);
  });
});
