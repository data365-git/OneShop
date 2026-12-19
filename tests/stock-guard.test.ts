import { describe, expect, it } from "vitest";
import { findOverStock, overStockText } from "@/lib/stock";

describe("findOverStock - qoldiqdan ko'p sotib bo'lmaydi", () => {
  const stock = new Map([["a", 10], ["b", 0]]);
  it("qoldiqqa teng miqdor o'tadi", () => {
    expect(findOverStock([{ catalogProductId: "a", qty: 10 }], stock)).toEqual([]);
  });
  it("10 ta bor, 11 ta so'ralsa - rad", () => {
    const r = findOverStock([{ catalogProductId: "a", qty: 11, name: "Polizol" }], stock);
    expect(r).toEqual([{ catalogProductId: "a", name: "Polizol", requested: 11, available: 10 }]);
    expect(overStockText(r)).toContain("omborda 10, so'ralgan 11");
  });
  it("bir mahsulot ikki qatorda - yig'indisi tekshiriladi", () => {
    expect(findOverStock([{ catalogProductId: "a", qty: 6 }, { catalogProductId: "a", qty: 5 }], stock)).toHaveLength(1);
  });
  it("omborda yo'q mahsulot - rad", () => {
    expect(findOverStock([{ catalogProductId: "c", qty: 1 }], stock)[0].available).toBe(0);
    expect(findOverStock([{ catalogProductId: "b", qty: 1 }], stock)).toHaveLength(1);
  });
  it("oddiy obyekt ham qabul qilinadi", () => {
    expect(findOverStock([{ catalogProductId: "a", qty: 3 }], { a: 2 })).toHaveLength(1);
  });
});
