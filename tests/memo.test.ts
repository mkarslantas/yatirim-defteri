import { describe, expect, it } from "vitest";
import { openDb } from "@/lib/db/client";
import { memo } from "@/lib/db/memo";
import { appSettings } from "@/lib/db/schema";

describe("veritabanı damgalı önbellek", () => {
  it("veri değişmedikçe yeniden hesaplamaz; yazma olunca yeniler; işlem içinde saklamaz", () => {
    const db = openDb(":memory:");
    let n = 0;
    const get = () => memo(db, "k", () => ++n);
    expect(get()).toBe(1);
    expect(get()).toBe(1);
    db.insert(appSettings).values({ key: "x", value: "1" }).run();
    expect(get()).toBe(2);
    expect(get()).toBe(2);
    db.transaction((tx) => {
      expect(memo(tx as unknown as typeof db, "k", () => ++n)).toBe(3);
    });
    db.$client.transaction(() => expect(get()).toBe(4))();
    expect(get()).toBe(2);
  });
});
