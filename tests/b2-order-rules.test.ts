import { describe, it, expect } from "vitest";
import {
  resolveCancelReason,
  countCancelReasons,
  isRefundDescription,
  REFUND_PREFIX,
  OVERPAY_REFUND_PREFIX,
} from "@/lib/order-cancel";
import { planOverpayRefund, overpaidAmount } from "@/lib/order-overpay";
import { diffOrderEdit, summarizeChanges, type EditSnapshot } from "@/lib/order-edit-diff";
import { validateExpense, canBookExpense, kindFromName, kindLabel } from "@/lib/order-expense";
import { formatMoney, formatNumber, formatQty } from "@/lib/utils";
import { sanitize } from "@/components/money-input";

const catalog = [
  { code: "PRICE", label: "Narx to'g'ri kelmadi", isActive: true },
  { code: "OTHER", label: "Boshqa", isActive: true },
  { code: "OLD", label: "Eski sabab", isActive: false },
];

describe("bekor qilish sababi", () => {
  it("ro'yxatdagi sabab qabul qilinadi, izoh ixtiyoriy", () => {
    const r = resolveCancelReason({ reasonCode: "PRICE" }, catalog);
    expect(r).toMatchObject({ ok: true, code: "PRICE", note: null, text: "Narx to'g'ri kelmadi" });
  });
  it("izoh alohida saqlanadi", () => {
    const r = resolveCancelReason({ reasonCode: "PRICE", reasonNote: " 5% qimmat " }, catalog);
    expect(r).toMatchObject({ ok: true, note: "5% qimmat", text: "Narx to'g'ri kelmadi: 5% qimmat" });
  });
  it("sabab ham, matn ham yo'q - rad", () => {
    expect(resolveCancelReason({}, catalog)).toMatchObject({ ok: false, code: "REASON_REQUIRED" });
    expect(resolveCancelReason({ legacyReason: "ab" }, catalog)).toMatchObject({ ok: false, code: "REASON_REQUIRED" });
  });
  it("katalogda yo'q yoki faol bo'lmagan sabab - rad", () => {
    expect(resolveCancelReason({ reasonCode: "NOPE" }, catalog)).toMatchObject({ ok: false, code: "REASON_INVALID" });
    expect(resolveCancelReason({ reasonCode: "OLD" }, catalog)).toMatchObject({ ok: false, code: "REASON_INVALID" });
  });
  it("'Boshqa' izohsiz rad etiladi", () => {
    expect(resolveCancelReason({ reasonCode: "OTHER" }, catalog)).toMatchObject({ ok: false, code: "NOTE_REQUIRED" });
    expect(resolveCancelReason({ reasonCode: "OTHER", reasonNote: "mijoz chet elga ketdi" }, catalog)).toMatchObject({ ok: true });
  });
  it("eski erkin matn 'Boshqa' + izoh bo'ladi", () => {
    expect(resolveCancelReason({ legacyReason: "mijoz rad etdi" }, catalog)).toMatchObject({
      ok: true,
      code: "OTHER",
      note: "mijoz rad etdi",
    });
  });
  it("statistika sabab bo'yicha sanaladi", () => {
    const rows = [{ reasonCode: "PRICE" }, { reasonCode: "PRICE" }, { reasonCode: "OTHER" }, { reasonCode: null }];
    const s = countCancelReasons(rows, catalog);
    expect(s[0]).toEqual({ code: "PRICE", label: "Narx to'g'ri kelmadi", count: 2 });
    expect(s.find((x) => x.code === "UNKNOWN")?.label).toBe("Sabab ko'rsatilmagan");
  });
  it("ikkala qaytarish yozuvi bir xil tanib olinadi (ikki marta qaytarilmasin)", () => {
    expect(isRefundDescription(`${REFUND_PREFIX} - BZ-1`)).toBe(true);
    expect(isRefundDescription(`${OVERPAY_REFUND_PREFIX} - BZ-1 (tahrir)`)).toBe(true);
    expect(isRefundDescription("To'lov - BZ-1")).toBe(false);
    expect(isRefundDescription(null)).toBe(false);
  });
});

describe("ortiqcha to'lov", () => {
  it("jami to'langandan kam bo'lsa ortiqcha qism chiqadi", () => {
    expect(overpaidAmount(97500, 195000)).toBe(97500);
    expect(overpaidAmount(195000, 195000)).toBe(0);
    expect(overpaidAmount(300000, 195000)).toBe(0);
  });
  it("qaytarish hisoblar bo'yicha taqsimlanadi", () => {
    const r = planOverpayRefund(120, [
      { accountId: "a", net: 100, currency: "UZS" },
      { accountId: "b", net: 50, currency: "UZS" },
    ], "UZS");
    expect(r.plan).toEqual([{ accountId: "a", amount: 100 }, { accountId: "b", amount: 20 }]);
    expect(r.uncovered).toBe(0);
  });
  it("hisob yetmasa yoki valyuta boshqa bo'lsa 'uncovered' qoladi", () => {
    const r = planOverpayRefund(200, [
      { accountId: "a", net: 100, currency: "UZS" },
      { accountId: "usd", net: 500, currency: "USD" },
      { accountId: "z", net: 0, currency: "UZS" },
    ], "UZS");
    expect(r.plan).toEqual([{ accountId: "a", amount: 100 }]);
    expect(r.uncovered).toBe(100);
  });
  it("noldan kichik summa hech narsa qaytarmaydi", () => {
    expect(planOverpayRefund(0, [{ accountId: "a", net: 10, currency: "UZS" }], "UZS").plan).toEqual([]);
  });
});

const base: EditSnapshot = {
  clientName: "Elektro Print",
  sellerName: "Aziz",
  priority: "NORMAL",
  discountPercent: 0,
  discountAmount: 0,
  taxRate: 12,
  total: 436800,
  note: "",
  items: [{ name: "Polizol 33kg", quantity: 2, unitPrice: 195000 }],
  extras: [],
};

describe("tahrir tarixi (eski -> yangi)", () => {
  it("o'zgarish bo'lmasa bo'sh", () => {
    expect(diffOrderEdit(base, structuredClone(base))).toEqual([]);
  });
  it("chegirma, QQS, izoh, miqdor, narx va jami maydon bo'yicha chiqadi", () => {
    const after: EditSnapshot = {
      ...base,
      discountPercent: 10,
      taxRate: 0,
      note: "shoshilinch",
      total: 351000,
      items: [{ name: "Polizol 33kg", quantity: 3, unitPrice: 130000 }],
    };
    const d = diffOrderEdit(base, after);
    const by = Object.fromEntries(d.map((c) => [c.field, c]));
    expect(by.discountPercent).toMatchObject({ from: "0%", to: "10%" });
    expect(by.taxRate).toMatchObject({ from: "12%", to: "0%" });
    expect(by.note).toMatchObject({ from: "-", to: "shoshilinch" });
    expect(by.quantity.label).toBe("Miqdor: Polizol 33kg");
    expect(by.quantity).toMatchObject({ from: "2", to: "3" });
    expect(by.unitPrice).toMatchObject({ from: "195\u00a0000", to: "130\u00a0000" });
    expect(by.total.label).toBe("Jami");
  });
  it("mahsulot qo'shildi/olib tashlandi, xarajat o'zgarishi", () => {
    const after: EditSnapshot = {
      ...base,
      items: [{ name: "Grunt", quantity: 1, unitPrice: 50000 }],
      extras: [{ name: "Gruzchik", amount: 80000, paidBy: "COMPANY", paidToName: "Bahodir" }],
    };
    const labels = diffOrderEdit(base, after).map((c) => c.label);
    expect(labels).toContain("Mahsulot olib tashlandi: Polizol 33kg");
    expect(labels).toContain("Mahsulot qo'shildi: Grunt");
    expect(labels).toContain("Xarajat qo'shildi: Gruzchik");
  });
  it("qisqa matn tuziladi", () => {
    const d = diffOrderEdit(base, { ...base, taxRate: 0, total: 390000 });
    expect(summarizeChanges(d)).toContain("qqs (%) 12% -> 0%");
    expect(summarizeChanges([])).toContain("o'zgarish yo'q");
  });
});

describe("buyurtma xarajati", () => {
  it("kompaniya hisobida 'kimga' majburiy", () => {
    expect(validateExpense({ name: "Gruzchik", amount: 50000, paidBy: "COMPANY", paidToName: "" })).toMatch(/kimga/);
    expect(validateExpense({ name: "Gruzchik", amount: 50000, paidBy: "COMPANY", paidToName: "Bahodir" })).toBeNull();
    expect(validateExpense({ name: "Gruzchik", amount: 50000, paidBy: "CLIENT" })).toBeNull();
  });
  it("nol va manfiy summa rad etiladi", () => {
    expect(validateExpense({ name: "Montaj", amount: 0, paidBy: "CLIENT" })).toMatch(/noldan katta/);
    expect(validateExpense({ name: "Montaj", amount: -5, paidBy: "CLIENT" })).toMatch(/noldan katta/);
  });
  it("faqat kompaniya hisobidagi va yozilmagan xarajat Moliyaga yoziladi (ikki marta emas)", () => {
    expect(canBookExpense({ paidBy: "COMPANY", expensePaymentId: null })).toBe(true);
    expect(canBookExpense({ paidBy: "COMPANY", expensePaymentId: "p1" })).toBe(false);
    expect(canBookExpense({ paidBy: "CLIENT", expensePaymentId: null })).toBe(false);
  });
  it("tur nomi bo'yicha topiladi", () => {
    expect(kindFromName("Gruzchik")).toBe("GRUZCHIK");
    expect(kindFromName("yetkazish")).toBe("YETKAZISH");
    expect(kindFromName("Noma'lum")).toBeNull();
    expect(kindLabel(null, "Eski nom")).toBe("Eski nom");
  });
});

describe("raqam ko'rinishi (ortiqcha nollar yo'q)", () => {
  it("so'm butun, ming ajratgich bilan", () => {
    expect(formatMoney(12500, "UZS")).toBe("12\u00a0500 so'm");
    expect(formatMoney(12500.0, "UZS")).not.toMatch(/,00|\.00/);
  });
  it("dollar: butun bo'lsa kasrsiz, kasr bo'lsa kerakli xonalar", () => {
    expect(formatMoney(12, "USD")).toBe("$12");
    expect(formatMoney(12.5, "USD")).toBe("$12.50");
    expect(formatMoney(1234.567, "USD")).toBe("$1,234.57");
  });
  it("miqdor: 1.00000, 0.1+0.2 shovqini va 0012 ko'rinmaydi", () => {
    expect(formatQty(1.0)).toBe("1");
    expect(formatQty(0.1 + 0.2)).toBe("0,3");
    expect(formatQty(2.5)).toBe("2,5");
    expect(formatQty("0012")).toBe("12");
    expect(formatQty(1000)).toBe("1\u00a0000");
    expect(formatQty(null)).toBe("-");
  });
  it("formatNumber ortiqcha kasr shovqinini kesadi", () => {
    expect(formatNumber(0.1 + 0.2)).toBe("0,3");
    expect(formatNumber(1.00000)).toBe("1");
  });
  it("kiritish maydoni: 0012 -> 12, bitta nol saqlanadi", () => {
    expect(sanitize("0012", false, false)).toBe("12");
    expect(sanitize("000", false, false)).toBe("0");
    expect(sanitize("00.5", true, false)).toBe("0.5");
    expect(sanitize("12,505", true, false)).toBe("12.50");
  });
});
