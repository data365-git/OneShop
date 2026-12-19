import { describe, expect, it } from "vitest";
import { posTotals, splitPayments } from "@/lib/pos-calc";

const items = [
  { quantity: 2, unitPrice: 50000 },
  { quantity: 1, unitPrice: 10000 },
];

describe("posTotals", () => {
  it("chegirmasiz", () => {
    const t = posTotals(items, "AMOUNT", 0);
    expect(t).toMatchObject({ subtotal: 110000, discount: 0, total: 110000, invalid: null });
  });
  it("summa bilan chegirma", () => {
    const t = posTotals(items, "AMOUNT", 10000);
    expect(t.discount).toBe(10000);
    expect(t.total).toBe(100000);
    expect(t.discountPercent).toBe(0);
  });
  it("foiz bilan chegirma", () => {
    const t = posTotals(items, "PERCENT", 10);
    expect(t.discount).toBe(11000);
    expect(t.discountPercent).toBe(10);
    expect(t.total).toBe(99000);
  });
  it("foiz butun so'mga yaxlitlanadi", () => {
    const t = posTotals([{ quantity: 1, unitPrice: 1005 }], "PERCENT", 10);
    expect(t.discount).toBe(101);
    expect(t.total).toBe(904);
  });
  it("summadan katta chegirma - invalid, jami manfiy bo'lmaydi", () => {
    const t = posTotals(items, "AMOUNT", 200000);
    expect(t.invalid).not.toBeNull();
    expect(t.total).toBe(0);
  });
  it("100 foizdan katta - invalid", () => {
    expect(posTotals(items, "PERCENT", 120).invalid).not.toBeNull();
  });
  it("100 foiz - jami 0, invalid emas", () => {
    const t = posTotals(items, "PERCENT", 100);
    expect(t.total).toBe(0);
    expect(t.invalid).toBeNull();
  });
  it("manfiy - invalid", () => {
    expect(posTotals(items, "AMOUNT", -5).invalid).not.toBeNull();
  });
});

describe("splitPayments", () => {
  it("to'liq", () => {
    expect(splitPayments(100, [60, 40])).toEqual({ paid: 100, debt: 0, over: false });
  });
  it("qarz qoladi", () => {
    expect(splitPayments(100, [30, 20])).toEqual({ paid: 50, debt: 50, over: false });
  });
  it("ortiqcha", () => {
    expect(splitPayments(100, [80, 40]).over).toBe(true);
  });
  it("to'lovsiz - hammasi qarz", () => {
    expect(splitPayments(100, [])).toEqual({ paid: 0, debt: 100, over: false });
  });
  it("manfiy qatorlar hisobga olinmaydi", () => {
    expect(splitPayments(100, [-50, 100]).paid).toBe(100);
  });
});
