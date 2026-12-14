import { describe, expect, it } from "vitest";
import {
  avgLotCostUzs,
  itemCostUzs,
  marginPercent,
  monthDays,
  orderAmountUzs,
  productUnitCostUzs,
  rangeDays,
  recipeUnitCostUzs,
  reportPeriodRange,
  toUzs,
} from "@/lib/reports";

const RATE = 12000;

describe("toUzs", () => {
  it("so'm o'zgarmaydi, dollar kurs bilan o'giriladi, kurssiz dollar - null", () => {
    expect(toUzs(500, "UZS", null)).toBe(500);
    expect(toUzs(2, "USD", RATE)).toBe(24000);
    expect(toUzs(2, "USD", null)).toBeNull();
    expect(toUzs(2, "EUR", RATE)).toBeNull();
  });
});

describe("orderAmountUzs", () => {
  it("valyutali buyurtma saqlangan kurs bilan so'mga o'giriladi", () => {
    expect(orderAmountUzs({ agreedAmount: 100, orderCurrency: "UZS", exchangeRateSnapshot: null })).toBe(100);
    expect(orderAmountUzs({ agreedAmount: 5, orderCurrency: "USD", exchangeRateSnapshot: 12500 })).toBe(62500);
    expect(orderAmountUzs({ agreedAmount: 5, orderCurrency: "USD", exchangeRateSnapshot: null })).toBe(0);
    expect(orderAmountUzs({ agreedAmount: null, orderCurrency: "UZS", exchangeRateSnapshot: null })).toBe(0);
  });
});

describe("avgLotCostUzs", () => {
  it("qoldiq bo'yicha tortilgan o'rtacha", () => {
    expect(
      avgLotCostUzs(
        [
          { qty: 10, cost: 100, costCurrency: "UZS" },
          { qty: 30, cost: 200, costCurrency: "UZS" },
        ],
        null
      )
    ).toBe(175);
  });
  it("qoldig'i tugagan partiyalarda oddiy o'rtacha; narxi yo'qlar hisobga olinmaydi", () => {
    expect(
      avgLotCostUzs(
        [
          { qty: 0, cost: 100, costCurrency: "UZS" },
          { qty: 0, cost: 300, costCurrency: "UZS" },
          { qty: 5, cost: null, costCurrency: "UZS" },
        ],
        null
      )
    ).toBe(200);
    expect(avgLotCostUzs([{ qty: 5, cost: null, costCurrency: "UZS" }], null)).toBeNull();
  });
  it("dollar partiya kurs bilan o'giriladi", () => {
    expect(avgLotCostUzs([{ qty: 1, cost: 1, costCurrency: "USD" }], RATE)).toBe(12000);
  });
});

describe("productUnitCostUzs", () => {
  it("avval baseCost, bo'lmasa partiyalar o'rtachasi", () => {
    expect(productUnitCostUzs({ baseCost: 700, baseCostCurrency: "UZS", lots: [] }, null)).toBe(700);
    expect(productUnitCostUzs({ baseCost: null, baseCostCurrency: "UZS", lots: [{ qty: 1, cost: 50, costCurrency: "UZS" }] }, null)).toBe(50);
    expect(productUnitCostUzs({ baseCost: null, baseCostCurrency: "UZS", lots: [] }, null)).toBeNull();
  });
});

describe("recipeUnitCostUzs", () => {
  const mat = (cost: number | null) => ({ baseCost: cost, baseCostCurrency: "UZS", lots: [] });
  it("xomashyo x (1+chiqindi) / chiqish + ish haqi", () => {
    const r = recipeUnitCostUzs(
      {
        outputQty: 2,
        laborCost: 300,
        laborCostCurrency: "UZS",
        ingredients: [
          { quantity: 4, wastePercent: 25, material: mat(100) }, // 4 * 1.25 * 100 = 500
          { quantity: 1, wastePercent: 0, material: mat(300) }, // 300
        ],
      },
      null
    );
    expect(r.cost).toBe(800 / 2 + 300);
    expect(r.missing).toBe(0);
  });
  it("narxsiz xomashyo 'missing' ga sanaladi", () => {
    const r = recipeUnitCostUzs(
      { outputQty: 1, laborCost: null, laborCostCurrency: "UZS", ingredients: [{ quantity: 1, wastePercent: 0, material: mat(null) }] },
      null
    );
    expect(r).toEqual({ cost: 0, missing: 1 });
  });
});

describe("itemCostUzs (qator tannarxi miqdorga ko'paytiriladi)", () => {
  const product = (recipes: { id: string; cost: number }[], baseCost: number | null) => ({
    baseCost,
    baseCostCurrency: "UZS",
    lots: [],
    recipes: recipes.map((r) => ({
      id: r.id,
      outputQty: 1,
      laborCost: null,
      laborCostCurrency: "UZS",
      ingredients: [{ quantity: 1, wastePercent: 0, material: { baseCost: r.cost, baseCostCurrency: "UZS", lots: [] } }],
    })),
  });
  it("10 dona qator 1 dona qatordan 10 barobar qimmat", () => {
    const p = product([{ id: "r1", cost: 500 }], null);
    expect(itemCostUzs({ quantity: 1, recipeId: null, product: p }, null).cost).toBe(500);
    expect(itemCostUzs({ quantity: 10, recipeId: null, product: p }, null).cost).toBe(5000);
  });
  it("buyurtmada tanlangan retsept varianti ishlatiladi", () => {
    const p = product(
      [
        { id: "cheap", cost: 100 },
        { id: "premium", cost: 900 },
      ],
      null
    );
    expect(itemCostUzs({ quantity: 2, recipeId: "premium", product: p }, null).cost).toBe(1800);
    expect(itemCostUzs({ quantity: 2, recipeId: null, product: p }, null).cost).toBe(200);
  });
  it("retseptsiz mahsulot baseCost bo'yicha; hech narsa yo'q bo'lsa missing", () => {
    expect(itemCostUzs({ quantity: 3, recipeId: null, product: product([], 40) }, null)).toEqual({ cost: 120, missing: false });
    expect(itemCostUzs({ quantity: 3, recipeId: null, product: product([], null) }, null)).toEqual({ cost: 0, missing: true });
  });
});

describe("marginPercent", () => {
  it("tushum 0 bo'lsa 0%", () => {
    expect(marginPercent(0, -5)).toBe(0);
    expect(marginPercent(200, 50)).toBe(25);
  });
});

describe("davr chegaralari (Toshkent)", () => {
  it("joriy oy [oy boshi, keyingi oy boshi) UTC+5", () => {
    const { from, to } = reportPeriodRange("month", "2026-03-15");
    expect(from.toISOString()).toBe("2026-02-28T19:00:00.000Z");
    expect(to.toISOString()).toBe("2026-03-31T19:00:00.000Z");
    expect(rangeDays({ from, to })).toEqual({ from: "2026-03-01", to: "2026-03-31" });
  });
  it("yil va chorak", () => {
    expect(rangeDays(reportPeriodRange("year", "2026-03-15"))).toEqual({ from: "2026-01-01", to: "2026-12-31" });
    expect(rangeDays(reportPeriodRange("quarter", "2026-03-15"))).toEqual({ from: "2026-01-01", to: "2026-03-31" });
    expect(rangeDays(reportPeriodRange("prev", "2026-01-10"))).toEqual({ from: "2025-12-01", to: "2025-12-31" });
  });
  it("oy kaliti -> birinchi va oxirgi kun", () => {
    expect(monthDays("2024-02")).toEqual({ from: "2024-02-01", to: "2024-02-29" });
  });
});
