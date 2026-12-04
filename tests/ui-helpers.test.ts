import { describe, expect, it } from "vitest";
import { breadcrumbFor } from "@/components/nav-items";
import { datePreset, datesLabel, inRange, rangeLabel } from "@/components/filters";
import notes from "@/release-notes.json";

describe("breadcrumbFor", () => {
  it("bo'lim va sahifa nomi", () => {
    expect(breadcrumbFor("/")).toEqual(["Bosh sahifa"]);
    expect(breadcrumbFor("/moliya/tranzaksiyalar")).toEqual(["Moliya", "Tranzaksiyalar"]);
    expect(breadcrumbFor("/xodimlar")).toEqual(["Xodimlar"]);
    expect(breadcrumbFor("/xodimlar/davomad")).toEqual(["Xodimlar", "Davomat"]);
    expect(breadcrumbFor("/katalog")).toEqual(["Omborxona", "Katalog"]);
  });
  it("ichki sahifa - Kartochka", () => {
    expect(breadcrumbFor("/moliya/hisoblar/abc")).toEqual(["Moliya", "Hisoblar", "Kartochka"]);
    expect(breadcrumbFor("/mijozlar/abc")).toEqual(["Mijozlar", "Kartochka"]);
    expect(breadcrumbFor("/buyurtmalar/yangi")).toEqual(["Buyurtmalar", "Yangi buyurtma"]);
  });
});

describe("filtr yordamchilari", () => {
  it("sana tugmalari Toshkent vaqti bo'yicha", () => {
    // 2026-12-06 yakshanba 20:30 UTC = 2026-12-07 dushanba 01:30 Toshkent
    const now = new Date("2026-12-06T20:30:00Z");
    expect(datePreset("today", now)).toEqual({ from: "2026-12-07", to: "2026-12-07" });
    expect(datePreset("week", now)).toEqual({ from: "2026-12-07", to: "2026-12-07" });
    expect(datePreset("month", now)).toEqual({ from: "2026-12-01", to: "2026-12-07" });
    expect(datePreset("week", new Date("2026-12-04T10:00:00Z"))).toEqual({ from: "2026-11-30", to: "2026-12-04" });
  });
  it("belgi matnlari", () => {
    expect(datesLabel("Sana", { from: "2026-12-01", to: "2026-12-01" })).toBe("Sana: 01.12.2026");
    expect(datesLabel("Sana", { from: "", to: "2026-12-05" })).toBe("Sana: 05.12.2026 gacha");
    expect(rangeLabel("Summa", { min: "100", max: "" })).toBe("Summa: 100 dan");
    expect(inRange(50, { min: "100", max: "" })).toBe(false);
    expect(inRange(150, { min: "1 00", max: "200" })).toBe(true);
  });
});

describe("release-notes.json", () => {
  it("id noyob, maydonlar to'liq, uzun tire yo'q", () => {
    const ids = notes.map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const n of notes) {
      expect(n.id && n.date && n.area && n.where && n.text).toBeTruthy();
      expect(n.text + n.where).not.toContain("—");
    }
  });
});

describe("sahifa sozlamalari", () => {
  it("foydalanuvchi tartibi qo'llanadi, yangi ustunlar oxiriga tushadi", async () => {
    const { orderedKeys } = await import("../src/lib/page-settings");
    expect(orderedKeys(["a", "b", "c", "d"], ["c", "a", "x"])).toEqual(["c", "a", "b", "d"]);
    expect(orderedKeys(["a", "b"], [])).toEqual(["a", "b"]);
  });
  it("tanlov bo'lmasa standart yashirin ustunlar olinadi", async () => {
    const { hiddenKeys } = await import("../src/lib/page-settings");
    const cols = [{ key: "a" }, { key: "b", hidden: true }];
    expect(hiddenKeys({ order: [] }, cols)).toEqual(["b"]);
    expect(hiddenKeys({ order: [], hidden: [] }, cols)).toEqual([]);
  });
});
