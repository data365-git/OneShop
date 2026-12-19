import { describe, it, expect } from "vitest";
import { computeTotals, remaining } from "@/app/api/orders/calc";

describe("computeTotals", () => {
  const items = [
    { quantity: 2, unitPrice: 100 },
    { quantity: 1, unitPrice: 50 },
  ];
  it("sums items without discount/tax", () => {
    const t = computeTotals({ items });
    expect(t.subtotal).toBe(250);
    expect(t.total).toBe(250);
  });
  it("percent discount wins over flat amount", () => {
    const t = computeTotals({ items, discountPercent: 10, discountAmount: 999 });
    expect(t.discount).toBe(25);
    expect(t.total).toBe(225);
  });
  it("caps discount at subtotal", () => {
    const t = computeTotals({ items, discountAmount: 1000 });
    expect(t.discount).toBe(250);
    expect(t.total).toBe(0);
  });
  it("tax rate applies after discount", () => {
    const t = computeTotals({ items, discountAmount: 50, taxRate: 12 });
    expect(t.afterDiscount).toBe(200);
    expect(t.tax).toBeCloseTo(24);
    expect(t.total).toBeCloseTo(224);
  });
  it("flat tax is stored as an equivalent rate", () => {
    const t = computeTotals({ items, discountAmount: 50, taxAmount: 30 });
    expect(t.total).toBe(230);
    expect((t.afterDiscount * t.taxRateStored) / 100).toBeCloseTo(30);
  });
});

describe("remaining", () => {
  it("never negative", () => {
    expect(remaining(100, 150)).toBe(0);
    expect(remaining(100, 40)).toBe(60);
    expect(remaining(null, 0)).toBe(0);
  });
});
