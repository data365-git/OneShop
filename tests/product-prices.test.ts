import { describe, expect, it } from "vitest";
import {
  checkMinimum,
  convertPrice,
  diffPrices,
  historyField,
  historyFieldLabel,
  validatePrices,
} from "@/lib/product-prices-core";

describe("validatePrices", () => {
  it("bo'sh va to'g'ri to'plam o'tadi", () => {
    expect(validatePrices({})).toBeNull();
    expect(validatePrices({ DONA: 100, ULGURJI: 90, MINIMAL: 80 })).toBeNull();
    expect(validatePrices({ DONA: null, MINIMAL: 80 })).toBeNull();
  });
  it("manfiy narx rad etiladi", () => {
    expect(validatePrices({ DONA: -1 })).toMatch(/manfiy/);
    expect(validatePrices({ KOCHA: Number.NaN })).toMatch(/manfiy/);
  });
  it("minimal boshqa narxdan baland bo'lsa rad etiladi", () => {
    const err = validatePrices({ DONA: 100, ULGURJI: 90, MINIMAL: 95 }, { ULGURJI: "Ulgurji" });
    expect(err).toMatch(/Ulgurji/);
  });
  it("minimal 0 yoki bo'sh bo'lsa tekshirilmaydi", () => {
    expect(validatePrices({ DONA: 10, MINIMAL: 0 })).toBeNull();
    expect(validatePrices({ DONA: 10, MINIMAL: null })).toBeNull();
  });
});

describe("checkMinimum", () => {
  const min = { price: 100000, currency: "UZS" };
  it("minimaldan past - below", () => {
    expect(checkMinimum(99000, "UZS", min, 12200)).toEqual({ below: true, min: 100000 });
  });
  it("minimalga teng yoki baland - ruxsat", () => {
    expect(checkMinimum(100000, "UZS", min, 12200).below).toBe(false);
    expect(checkMinimum(120000, "UZS", min, 12200).below).toBe(false);
  });
  it("minimal yo'q yoki 0 - tekshirilmaydi", () => {
    expect(checkMinimum(1, "UZS", null, 12200).below).toBe(false);
    expect(checkMinimum(1, "UZS", { price: 0, currency: "UZS" }, 12200).below).toBe(false);
  });
  it("USD buyurtmada so'm minimal konvertatsiya qilinadi", () => {
    const r = checkMinimum(8, "USD", { price: 122000, currency: "UZS" }, 12200);
    expect(r.min).toBe(10);
    expect(r.below).toBe(true);
    expect(checkMinimum(10, "USD", { price: 122000, currency: "UZS" }, 12200).below).toBe(false);
  });
  it("solishtirib bo'lmaydigan valyuta - bloklanmaydi", () => {
    expect(checkMinimum(1, "EUR", min, 12200)).toEqual({ below: false, min: null });
    expect(checkMinimum(1, "USD", min, 0)).toEqual({ below: false, min: null });
  });
});

describe("convertPrice / diffPrices / history", () => {
  it("konvertatsiya", () => {
    expect(convertPrice(12200, "UZS", "USD", 12200)).toBe(1);
    expect(convertPrice(2, "USD", "UZS", 12200)).toBe(24400);
    expect(convertPrice(5, "EUR", "UZS", 12200)).toBeNull();
  });
  it("diff faqat o'zgarganini qaytaradi", () => {
    const d = diffPrices({ DONA: 100, KOCHA: 120 }, { DONA: 100, KOCHA: 130, TANISH: 90, MINIMAL: undefined });
    expect(d).toEqual([
      { key: "KOCHA", oldValue: 120, newValue: 130 },
      { key: "TANISH", oldValue: null, newValue: 90 },
    ]);
  });
  it("tarix maydonlari eski nomlar bilan mos", () => {
    expect(historyField("DONA")).toBe("basePrice");
    expect(historyField("MINIMAL")).toBe("minPrice");
    expect(historyField("KOCHA")).toBe("price:KOCHA");
    expect(historyFieldLabel("price:KOCHA", { KOCHA: "Ko'cha" })).toBe("Ko'cha");
    expect(historyFieldLabel("baseCost")).toBe("Tannarx");
  });
});

import { defaultPermissionsForRole, expandPermissions, isKnownPermission } from "@/lib/permissions-core";

describe("catalog.price_edit ruxsati", () => {
  it("katalogda mavjud va ma'lum ruxsat", () => {
    expect(isKnownPermission("catalog.price_edit")).toBe(true);
  });
  it("rahbar va admin narx o'zgartira oladi, sotuvchi/omborchi/sex mudiri yo'q", () => {
    expect(expandPermissions(defaultPermissionsForRole("RAHBAR"))).toEqual(["*"]);
    expect(expandPermissions(defaultPermissionsForRole("ADMIN"))).toContain("catalog.price_edit");
    for (const r of ["SOTUVCHI", "OMBORCHI", "SEX_MUDIRI", "BUXGALTER"] as const) {
      expect(expandPermissions(defaultPermissionsForRole(r))).not.toContain("catalog.price_edit");
    }
  });
});
