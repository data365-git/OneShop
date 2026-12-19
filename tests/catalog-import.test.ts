import { describe, expect, it } from "vitest";
import { MAX_IMPORT_ROWS, parseNumber, planImport, templateMatrix, type ImportContext } from "@/lib/catalog-import-core";

const types = [
  { key: "DONA", name: "Dona" },
  { key: "ULGURJI", name: "Ulgurji (optom)" },
  { key: "KOCHA", name: "Ko'cha" },
  { key: "TANISH", name: "Tanish" },
  { key: "MINIMAL", name: "Minimal" },
];

function ctx(over: Partial<ImportContext> = {}): ImportContext {
  return {
    existing: new Map(),
    namesToSku: new Map(),
    categories: new Map([["plyonka", "cat1"]]),
    warehouses: new Map([["asosiy", "wh1"]]),
    priceTypes: types,
    canEditPrices: true,
    defaultWarehouseId: null,
    importedStock: new Set(),
    ...over,
  };
}
const H = ["SKU", "Nomi", "Kategoriya", "Birlik", "Tannarx", "Dona narxi", "Ulgurji", "Minimal", "Qoldiq", "Ombor"];

describe("parseNumber", () => {
  it("formatlar", () => {
    expect(parseNumber("1 200 000")).toBe(1200000);
    expect(parseNumber("1,200,000")).toBe(1200000);
    expect(parseNumber("12,5")).toBe(12.5);
    expect(parseNumber("1.200,50")).toBe(1200.5);
    expect(parseNumber("")).toBeNull();
    expect(parseNumber("abc")).toBe("bad");
    expect(parseNumber(7)).toBe(7);
  });
});

describe("planImport", () => {
  it("sarlavhasiz/SKU yo'q fayl - fatal", () => {
    expect(planImport([["A", "B"], ["1", "2"]], ctx()).fatal).toMatch(/SKU/);
    expect(planImport([], ctx()).fatal).toMatch(/bo'sh/);
    expect(planImport([H], ctx()).fatal).toMatch(/ma'lumot/);
  });

  it("yangi mahsulot + narxlar + qoldiq", () => {
    const p = planImport([H, ["A-1", "Plyonka 1", "Plyonka", "dona", "80 000", "100000", "90000", "85000", "20", "Asosiy"]], ctx());
    const r = p.rows[0];
    expect(r.action).toBe("create");
    expect(r.prices).toEqual({ DONA: 100000, ULGURJI: 90000, MINIMAL: 85000 });
    expect(r.qtyAction).toBe("receive");
    expect(r.warehouseId).toBe("wh1");
    expect(r.categoryId).toBe("cat1");
    expect(p.counts).toMatchObject({ create: 1, error: 0, stockLots: 1 });
  });

  it("qator xatolari qator raqami bilan", () => {
    const p = planImport(
      [H, ["", "Nomsiz sku", "", "", "", "", "", "", "", ""], ["B", "", "", "", "", "", "", "", "", ""], ["C", "X", "", "qop", "-5", "", "", "", "", ""], ["D", "Y", "", "dona", "", "abc", "", "", "", ""]],
      ctx()
    );
    expect(p.rows.map((r) => [r.row, r.action])).toEqual([[2, "error"], [3, "error"], [4, "error"], [5, "error"]]);
    expect(p.rows[0].errors).toContain("SKU bo'sh");
    expect(p.rows[1].errors).toContain("Nomi bo'sh");
    expect(p.rows[2].errors.join()).toMatch(/Birlik noma'lum/);
    expect(p.rows[2].errors.join()).toMatch(/manfiy/);
    expect(p.rows[3].errors.join()).toMatch(/son emas/);
  });

  it("dublikat SKU va nom (fayl ichida va bazada)", () => {
    const c = ctx({ namesToSku: new Map([["eski nom", "OLD-1"]]) });
    const p = planImport(
      [H, ["A", "Bir", "", "", "", "", "", "", "", ""], ["a", "Ikki", "", "", "", "", "", "", "", ""], ["B", "bir", "", "", "", "", "", "", "", ""], ["C", "Eski nom", "", "", "", "", "", "", "", ""]],
      c
    );
    expect(p.rows[1].errors.join()).toMatch(/SKU faylda takrorlangan/);
    expect(p.rows[2].errors.join()).toMatch(/Nomi faylda/);
    expect(p.rows[3].errors.join()).toMatch(/bazada boshqa SKU \(OLD-1\)/);
  });

  it("minimal boshqa narxdan baland - xato", () => {
    const p = planImport([H, ["A", "N", "", "", "", "100", "", "120", "", ""]], ctx());
    expect(p.rows[0].action).toBe("error");
    expect(p.rows[0].errors.join()).toMatch(/Minimal/);
  });

  it("qoldiq bor, ombor yo'q - xato; yuklash ombori sukut bo'ladi", () => {
    const row = ["A", "N", "", "", "", "", "", "", "5", ""];
    expect(planImport([H, row], ctx()).rows[0].errors.join()).toMatch(/ombor/i);
    const ok = planImport([H, row], ctx({ defaultWarehouseId: "wh9" })).rows[0];
    expect(ok.action).toBe("create");
    expect(ok.warehouseId).toBe("wh9");
  });

  it("noma'lum ombor nomi - xato", () => {
    const p = planImport([H, ["A", "N", "", "", "", "", "", "", "5", "Yo'q ombor"]], ctx());
    expect(p.rows[0].errors.join()).toMatch(/Ombor topilmadi/);
  });

  it("dona uchun kasr qoldiq rad etiladi, kg uchun mumkin", () => {
    expect(planImport([H, ["A", "N", "", "dona", "", "", "", "", "2,5", "Asosiy"]], ctx()).rows[0].action).toBe("error");
    expect(planImport([H, ["A", "N", "", "kg", "", "", "", "", "2,5", "Asosiy"]], ctx()).rows[0].action).toBe("create");
  });

  it("idempotent: bir xil ma'lumot - unchanged, qoldiq qayta kirim qilinmaydi", () => {
    const existing = new Map([
      ["a-1", { id: "p1", sku: "A-1", name: "Plyonka 1", baseCost: 80000, currency: "UZS" as const, lowStockThreshold: 0, categoryId: "cat1", prices: { DONA: 100000 } }],
    ]);
    const c = ctx({ existing, importedStock: new Set(["p1|wh1"]) });
    const p = planImport([H, ["A-1", "Plyonka 1", "Plyonka", "dona", "80000", "100000", "", "", "20", "Asosiy"]], c);
    expect(p.rows[0].action).toBe("unchanged");
    expect(p.rows[0].qtyAction).toBe("skip");
    expect(p.counts.stockLots).toBe(0);
  });

  it("mavjud mahsulot: narx o'zgarsa update, nomi farq qilsa ogohlantirish", () => {
    const existing = new Map([
      ["a-1", { id: "p1", sku: "A-1", name: "Eski nom", baseCost: 80000, currency: "UZS" as const, lowStockThreshold: 0, categoryId: null, prices: { DONA: 100000 } }],
    ]);
    const p = planImport([H, ["A-1", "Yangi nom", "", "", "", "110000", "", "", "", ""]], ctx({ existing }));
    expect(p.rows[0].action).toBe("update");
    expect(p.rows[0].warnings.join()).toMatch(/Nomi farq/);
  });

  it("narx ruxsati yo'q - narx ustunlari o'tkazib yuboriladi (ogohlantirish bilan)", () => {
    const p = planImport([H, ["A", "N", "", "", "", "100", "", "", "", ""]], ctx({ canEditPrices: false }));
    expect(p.rows[0].prices).toEqual({});
    expect(p.rows[0].warnings.join()).toMatch(/ruxsati yo'q/);
  });

  it("hajm chegarasi", () => {
    const rows = Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => [`S${i}`, `N${i}`]);
    expect(planImport([["SKU", "Nomi"], ...rows], ctx()).fatal).toMatch(/Fayl katta/);
  });

  it("shablon o'zi xatosiz o'qiladi", () => {
    const p = planImport(templateMatrix(types), ctx({ defaultWarehouseId: "wh1" }));
    expect(p.fatal).toBeNull();
    expect(p.counts.error).toBe(0);
    expect(p.counts.create).toBe(2);
  });
});
