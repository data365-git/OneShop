import { describe, expect, it } from "vitest";
import { allocateExtras, checkSupplierPayment, debtLeft, landedUnitCost, sumGoods } from "../src/lib/receipt-core";
import { ReceiptDraftSchema, ReceiptPostSchema } from "../src/lib/receipt-schema";
import { PO_STATUS_LABEL, poSourceLabel } from "../src/lib/purchase-orders-labels";

describe("allocateExtras (tannarx taqsimlash)", () => {
  it("xarajatni mahsulot qiymatiga mutanosib bo'ladi", () => {
    // A: 10 x 100 = 1000, B: 5 x 200 = 1000 -> 50/50
    const r = allocateExtras(
      [
        { qty: 10, cost: 100, currency: "UZS" },
        { qty: 5, cost: 200, currency: "UZS" },
      ],
      [{ amount: 300, currency: "UZS" }]
    );
    expect(r.perUnit[0]).toBeCloseTo(15, 6); // 150 / 10
    expect(r.perUnit[1]).toBeCloseTo(30, 6); // 150 / 5
    expect(r.perUnit[0]! * 10 + r.perUnit[1]! * 5).toBeCloseTo(300, 4);
  });

  it("qimmat mahsulotga ko'proq tushadi", () => {
    const r = allocateExtras(
      [
        { qty: 1, cost: 900, currency: "UZS" },
        { qty: 1, cost: 100, currency: "UZS" },
      ],
      [{ amount: 100, currency: "UZS" }]
    );
    expect(r.perUnit).toEqual([90, 10]);
  });

  it("bir nechta xarajat qo'shiladi", () => {
    const r = allocateExtras([{ qty: 2, cost: 50, currency: "UZS" }], [
      { amount: 20, currency: "UZS" },
      { amount: 10, currency: "UZS" },
    ]);
    expect(r.perUnit[0]).toBe(15);
    expect(landedUnitCost(50, r.perUnit[0]!)).toBe(65);
  });

  it("xarajat yo'q yoki 0 bo'lsa tannarx o'zgarmaydi", () => {
    expect(allocateExtras([{ qty: 3, cost: 10, currency: "UZS" }], []).perUnit).toEqual([0]);
    expect(allocateExtras([{ qty: 3, cost: 10, currency: "UZS" }], [{ amount: 0, currency: "UZS" }]).perUnit).toEqual([0]);
  });

  it("tannarxi yo'q qatorlar bo'lsa miqdorga qarab taqsimlaydi", () => {
    const r = allocateExtras(
      [
        { qty: 1, cost: null, currency: "UZS" },
        { qty: 3, cost: null, currency: "UZS" },
      ],
      [{ amount: 40, currency: "UZS" }]
    );
    expect(r.perUnit).toEqual([10, 10]);
  });

  it("narxsiz qatorga tannarx qo'shilmaydi (landedUnitCost null)", () => {
    expect(landedUnitCost(null, 5)).toBeNull();
  });

  it("aralash valyutada kurs kerak, bo'lmasa xato", () => {
    expect(() =>
      allocateExtras([{ qty: 1, cost: 10, currency: "USD" }], [{ amount: 120000, currency: "UZS" }])
    ).toThrow(/kursi/);
  });

  it("aralash valyutada kurs bilan: 1 USD = 12000 so'm", () => {
    const r = allocateExtras([{ qty: 10, cost: 10, currency: "USD" }], [{ amount: 120000, currency: "UZS" }], (c) => (c === "UZS" ? 12000 : null));
    // 120000 so'm = 10 USD, 10 dona -> 1 USD / dona
    expect(r.perUnit[0]).toBeCloseTo(1, 6);
  });
});

describe("to'lov va qarz qoidalari", () => {
  const goods = sumGoods([
    { qty: 10, cost: 100, currency: "UZS" },
    { qty: 5, cost: 200, currency: "UZS" },
  ]);
  it("tovar jami", () => expect(goods).toEqual({ UZS: 2000 }));
  it("qarz qoldig'i = jami - to'langan", () => {
    expect(debtLeft(2000, 500)).toBe(1500);
    expect(debtLeft(2000, 2000)).toBe(0);
  });
  it("to'langan 0 bo'lsa tekshiruv yo'q", () => {
    expect(checkSupplierPayment({ goodsTotals: goods, paid: 0, accountCurrency: "UZS", hasSupplier: false })).toBeNull();
  });
  it("yetkazib beruvchisiz to'lov rad etiladi", () => {
    expect(checkSupplierPayment({ goodsTotals: goods, paid: 100, accountCurrency: "UZS", hasSupplier: false })).toMatch(/yetkazib beruvchini/);
  });
  it("jamidan ko'p to'lov rad etiladi", () => {
    expect(checkSupplierPayment({ goodsTotals: goods, paid: 2001, accountCurrency: "UZS", hasSupplier: true })).toMatch(/ko'p/);
  });
  it("valyuta mos kelmasa rad etiladi", () => {
    expect(checkSupplierPayment({ goodsTotals: goods, paid: 100, accountCurrency: "USD", hasSupplier: true })).toMatch(/valyuta/i);
  });
  it("qisman to'lov ruxsat", () => {
    expect(checkSupplierPayment({ goodsTotals: goods, paid: 500, accountCurrency: "UZS", hasSupplier: true })).toBeNull();
  });
});

describe("kirim qoralamasi sxemasi", () => {
  it("qoralama to'liq bo'lmasa ham qabul qilinadi", () => {
    const r = ReceiptDraftSchema.safeParse({ lines: [{ catalogProductId: "", qty: null }] });
    expect(r.success).toBe(true);
  });
  it("kirim qilishda mahsulotsiz yoki miqdorsiz qator rad etiladi", () => {
    expect(ReceiptPostSchema.safeParse({ warehouseId: "w", lines: [] }).success).toBe(false);
    expect(ReceiptPostSchema.safeParse({ warehouseId: "w", lines: [{ catalogProductId: "p", qty: 0 }] }).success).toBe(false);
    expect(ReceiptPostSchema.safeParse({ warehouseId: "w", lines: [{ catalogProductId: "p", qty: -1 }] }).success).toBe(false);
    expect(ReceiptPostSchema.safeParse({ warehouseId: "w", lines: [{ catalogProductId: "p", qty: 2, cost: -5 }] }).success).toBe(false);
  });
  it("to'g'ri kirim o'tadi, xarajat summasi manfiy bo'lsa yo'q", () => {
    expect(ReceiptPostSchema.safeParse({ warehouseId: "w", lines: [{ catalogProductId: "p", qty: 2, cost: 5 }], extras: [{ amount: 10, currency: "UZS" }] }).success).toBe(true);
    expect(ReceiptPostSchema.safeParse({ warehouseId: "w", lines: [{ catalogProductId: "p", qty: 2 }], extras: [{ amount: -10 }] }).success).toBe(false);
  });
});

describe("zakaz yorliqlari", () => {
  it("ORDERED = Buyurtma berildi", () => expect(PO_STATUS_LABEL.ORDERED).toBe("Buyurtma berildi"));
  it("manba nomlari", () => {
    expect(poSourceLabel("CHINA")).toBe("Xitoy");
    expect(poSourceLabel("DUBAI")).toBe("Dubay");
    expect(poSourceLabel("LOCAL")).toBe("Mahalliy do'kon");
    expect(poSourceLabel("OTHER")).toBe("Boshqa");
    expect(poSourceLabel(null)).toBe("");
  });
});
