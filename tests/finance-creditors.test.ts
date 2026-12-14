import { describe, expect, it } from "vitest";
import {
  checkOrderPayment,
  creditorEffects,
  diffCreditorEffects,
  type CreditorPayment,
} from "@/lib/finance-core";

const parties = {
  sup: { type: "SUPPLIER", balanceCurrency: "UZS" },
  len: { type: "LENDER", balanceCurrency: "USD" },
  cli: { type: "CLIENT", balanceCurrency: "UZS" },
};
const out: CreditorPayment = { type: "BANK_OUT", amount: 100, status: "CONFIRMED", currency: "UZS", counterpartyId: "sup" };

describe("creditorEffects", () => {
  it("yetkazib beruvchiga chiqim qarzni kamaytiradi", () => {
    expect(creditorEffects(out, parties).deltas).toEqual({ sup: -100 });
  });
  it("qarz beruvchidan kirim qarzni oshiradi, unga chiqim kamaytiradi", () => {
    const inn = { ...out, type: "CASH_IN" as const, currency: "USD", counterpartyId: "len" };
    expect(creditorEffects(inn, parties).deltas).toEqual({ len: 100 });
    expect(creditorEffects({ ...inn, type: "CASH_OUT" }, parties).deltas).toEqual({ len: -100 });
  });
  it("yetkazib beruvchidan kirim (qaytarma) va mijoz hisobga olinmaydi", () => {
    expect(creditorEffects({ ...out, type: "CASH_IN" }, parties).deltas).toEqual({});
    expect(creditorEffects({ ...out, counterpartyId: "cli" }, parties).deltas).toEqual({});
    expect(creditorEffects({ ...out, counterpartyId: null }, parties).deltas).toEqual({});
  });
  it("tasdiqlanmagan, korzinadagi va bekor qilingan hisobga olinmaydi", () => {
    expect(creditorEffects({ ...out, status: "PENDING" }, parties).deltas).toEqual({});
    expect(creditorEffects({ ...out, deletedAt: new Date() }, parties).deltas).toEqual({});
    expect(creditorEffects({ ...out, voidedAt: new Date() }, parties).deltas).toEqual({});
  });
  it("valyuta mos kelmasa o'tkazib yuboriladi va ogohlantirish qaytadi", () => {
    const r = creditorEffects({ ...out, currency: "USD" }, parties, { sup: "Alfa" });
    expect(r.deltas).toEqual({});
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toContain("Alfa");
  });
  it("ko'chirish kreditorga tegmaydi", () => {
    expect(creditorEffects({ ...out, type: "TRANSFER" }, parties).deltas).toEqual({});
  });
});

describe("diffCreditorEffects", () => {
  it("yaratish: yangi ta'sir; korzinaga tashlash: qaytariladi", () => {
    expect(diffCreditorEffects(null, out, parties).deltas).toEqual({ sup: -100 });
    expect(diffCreditorEffects(out, { ...out, deletedAt: new Date() }, parties).deltas).toEqual({ sup: 100 });
  });
  it("tiklash eski ta'sirni qaytaradi (simmetrik)", () => {
    const trashed = { ...out, deletedAt: new Date() };
    expect(diffCreditorEffects(trashed, out, parties).deltas).toEqual({ sup: -100 });
  });
  it("summani o'zgartirish faqat farqni qo'shadi", () => {
    expect(diffCreditorEffects(out, { ...out, amount: 160 }, parties).deltas).toEqual({ sup: -60 });
  });
  it("kontragent almashsa ikkalasi to'g'rilanadi", () => {
    const other = { ...parties, sup2: { type: "SUPPLIER", balanceCurrency: "UZS" } };
    expect(diffCreditorEffects(out, { ...out, counterpartyId: "sup2" }, other).deltas).toEqual({ sup: 100, sup2: -100 });
  });
  it("o'zgarmasa hech narsa", () => {
    expect(diffCreditorEffects(out, { ...out }, parties).deltas).toEqual({});
  });
});

describe("checkOrderPayment", () => {
  const order = { orderNumber: "ORD-1", orderCurrency: "USD", agreedAmount: 500, paidAmount: 200 };
  it("valyuta mos bo'lmasa rad etadi", () => {
    expect(checkOrderPayment(order, "UZS", 100)?.code).toBe("ORDER_CURRENCY_MISMATCH");
  });
  it("qolgan qarz doirasida - ruxsat", () => {
    expect(checkOrderPayment(order, "USD", 300)).toBeNull();
  });
  it("ortiqcha to'lov - bayroqsiz rad, bayroq bilan ruxsat", () => {
    expect(checkOrderPayment(order, "USD", 301)?.code).toBe("ORDER_OVERPAY");
    expect(checkOrderPayment(order, "USD", 301, { allowOverpay: true })).toBeNull();
  });
  it("tahrirlashda eski summa qarzga qaytadi", () => {
    expect(checkOrderPayment(order, "USD", 350, { previousAmount: 100 })).toBeNull();
    expect(checkOrderPayment(order, "USD", 401, { previousAmount: 100 })?.code).toBe("ORDER_OVERPAY");
  });
});

import { debtTotals, filterDebtRows, sortDebtRows, type DebtRow } from "@/lib/finance-core";

const row = (id: string, name: string, debt: Record<string, number>, orders = 1, phone: string | null = null): DebtRow => ({
  id,
  name,
  href: `/mijozlar/${id}`,
  phone,
  debt,
  orders,
});
const rows = [
  row("a", "Bobur", { UZS: 1_000_000 }, 2, "+998 90 123 45 67"),
  row("b", "Alisher", { USD: 300 }, 1),
  row("c", "Zarina", { UZS: 500_000, USD: 50 }, 3),
];

describe("qarzdorliklar ro'yxati", () => {
  it("valyutalar alohida jamlanadi, hech qachon aralashmaydi", () => {
    expect(debtTotals(rows)).toEqual({ UZS: 1_500_000, USD: 350 });
  });
  it("qidiruv ism va telefon bo'yicha, valyuta filtri faqat shu valyutadagi qarzlarni qoldiradi", () => {
    expect(filterDebtRows(rows, { q: "ali" }).map((r) => r.id)).toEqual(["b"]);
    expect(filterDebtRows(rows, { q: "123 45" }).map((r) => r.id)).toEqual(["a"]);
    expect(filterDebtRows(rows, { cur: "USD" }).map((r) => r.id)).toEqual(["b", "c"]);
  });
  it("tartib: summa, nom, buyurtmalar soni", () => {
    expect(sortDebtRows(rows, "amount_desc", 12_000).map((r) => r.id)).toEqual(["b", "c", "a"]);
    expect(sortDebtRows(rows, "amount_asc", 12_000).map((r) => r.id)).toEqual(["a", "c", "b"]);
    expect(sortDebtRows(rows, "name_asc").map((r) => r.id)).toEqual(["b", "a", "c"]);
    expect(sortDebtRows(rows, "name_desc").map((r) => r.id)).toEqual(["c", "a", "b"]);
    expect(sortDebtRows(rows, "orders_desc").map((r) => r.id)).toEqual(["c", "a", "b"]);
  });
});
