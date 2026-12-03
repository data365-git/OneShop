import { describe, expect, it } from "vitest";
import {
  diffEffects,
  directionOf,
  daysUntil,
  hasAtMostTwoDecimals,
  missingRate,
  nextRecurrenceDate,
  parseSeqQuery,
  paymentEffects,
  periodRange,
  receiptLabel,
  runningBalances,
  tashkentDateTime,
  tashkentDayEnd,
  tashkentDayStart,
  tashkentToday,
  toTashkentParts,
  transactionNumber,
  txTypeFor,
  usdAmountFor,
  validateSplit,
  type EffectInput,
} from "@/lib/finance-core";

const base: EffectInput = { type: "CASH_IN", amount: 100, status: "CONFIRMED", accountId: "a" };

describe("paymentEffects", () => {
  it("kirim hisobga va buyurtmaga qo'shiladi", () => {
    expect(paymentEffects({ ...base, orderId: "o" })).toEqual({ accounts: { a: 100 }, orders: { o: 100 } });
  });
  it("chiqim ayiriladi, buyurtmaga ta'sir qilmaydi", () => {
    expect(paymentEffects({ ...base, type: "BANK_OUT", orderId: "o" })).toEqual({ accounts: { a: -100 }, orders: {} });
  });
  it("ko'chirish: valyutalar orasida targetAmount ishlatiladi", () => {
    expect(paymentEffects({ ...base, type: "TRANSFER", targetAccountId: "b", targetAmount: 1_270_000 })).toEqual({
      accounts: { a: -100, b: 1_270_000 },
      orders: {},
    });
    expect(paymentEffects({ ...base, type: "TRANSFER", targetAccountId: "b" }).accounts).toEqual({ a: -100, b: 100 });
  });
  it("kutilayotgan, bekor, korzinadagi va voided operatsiyalar ta'sir qilmaydi", () => {
    for (const p of [
      { ...base, status: "PENDING" as const },
      { ...base, status: "CANCELLED" as const },
      { ...base, deletedAt: new Date() },
      { ...base, voidedAt: new Date() },
    ]) {
      expect(paymentEffects(p)).toEqual({ accounts: {}, orders: {} });
    }
    expect(paymentEffects(null)).toEqual({ accounts: {}, orders: {} });
  });
});

describe("diffEffects", () => {
  it("summa o'zgarishi faqat farqni beradi", () => {
    expect(diffEffects(base, { ...base, amount: 150 }).accounts).toEqual({ a: 50 });
  });
  it("hisob almashsa eskisidan qaytaradi, yangisiga qo'shadi", () => {
    expect(diffEffects(base, { ...base, accountId: "b" }).accounts).toEqual({ a: -100, b: 100 });
  });
  it("korzinaga tashlash va tiklash bir-birini bekor qiladi", () => {
    const trashed = { ...base, deletedAt: new Date() };
    const t = diffEffects(base, trashed);
    const r = diffEffects(trashed, base);
    expect(t.accounts).toEqual({ a: -100 });
    expect(r.accounts).toEqual({ a: 100 });
  });
  it("o'zgarish bo'lmasa bo'sh", () => {
    expect(diffEffects(base, { ...base })).toEqual({ accounts: {}, orders: {} });
  });
  it("yaratish va o'chirish", () => {
    expect(diffEffects(null, base).accounts).toEqual({ a: 100 });
    expect(diffEffects(base, null).accounts).toEqual({ a: -100 });
  });
});

describe("turlar va raqamlar", () => {
  it("direction va txType", () => {
    expect(directionOf("CASH_IN")).toBe("IN");
    expect(directionOf("BANK_OUT")).toBe("OUT");
    expect(directionOf("TRANSFER")).toBe("TRANSFER");
    expect(txTypeFor("CASH", "OUT")).toBe("CASH_OUT");
    expect(txTypeFor("BANK", "IN")).toBe("BANK_IN");
    expect(txTypeFor("BANK", "TRANSFER")).toBe("TRANSFER");
  });
  it("TR va chek raqamlari", () => {
    expect(transactionNumber(1001)).toBe("TR-1001");
    expect(receiptLabel({ seq: 5, type: "CASH_IN" })).toBe("CHK-5");
    expect(receiptLabel({ seq: 5, type: "BANK_OUT" })).toBe("EXP-5");
    expect(receiptLabel({ seq: 5, type: "TRANSFER" })).toBe("TRF-5");
    expect(receiptLabel({ seq: 5, type: "CASH_IN", sourceType: "ADJUSTMENT" })).toBe("ADJ-5");
    expect(receiptLabel({ seq: 5, type: "CASH_IN", receiptNumber: "A-77" })).toBe("A-77");
  });
  it("qidiruvdagi raqam", () => {
    expect(parseSeqQuery("TR-123")).toBe(123);
    expect(parseSeqQuery("chk-9")).toBe(9);
    expect(parseSeqQuery(" 42 ")).toBe(42);
    expect(parseSeqQuery("ijara")).toBeNull();
  });
});

describe("summa va kurs", () => {
  it("ikki kasr tekshiruvi", () => {
    expect(hasAtMostTwoDecimals(598.19)).toBe(true);
    expect(hasAtMostTwoDecimals(1.005)).toBe(false);
  });
  it("dollar ekvivalenti", () => {
    expect(usdAmountFor(50, "USD")).toBe(50);
    expect(usdAmountFor(1_270_000, "UZS", 12_700)).toBe(100);
    expect(usdAmountFor(1000, "UZS", null)).toBeNull();
    expect(missingRate({ currency: "UZS", usdAmount: null, type: "CASH_IN" })).toBe(true);
    expect(missingRate({ currency: "UZS", usdAmount: null, type: "TRANSFER" })).toBe(false);
  });
  it("bo'lib yozish", () => {
    expect(validateSplit([{ amount: 60 }, { amount: 40 }], 100)).toBeNull();
    expect(validateSplit([{ amount: 0.1 }, { amount: 0.2 }], 0.3)).toBeNull();
    expect(validateSplit([{ amount: 60 }, { amount: 30 }], 100)).toMatch(/teng emas/);
    expect(validateSplit([{ amount: 0 }])).toMatch(/noldan/);
    expect(validateSplit([])).toMatch(/Kamida/);
  });
  it("ko'chirma qoldig'i", () => {
    expect(runningBalances(100, [{ id: "1", delta: 50 }, { id: "2", delta: -30.1 }]).map((r) => r.balance)).toEqual([150, 119.9]);
  });
});

describe("takrorlanish", () => {
  it("oy oxiri qisqartiriladi", () => {
    expect(nextRecurrenceDate("2026-01-31", "monthly")).toBe("2026-02-28");
    expect(nextRecurrenceDate("2028-01-31", "monthly")).toBe("2028-02-29");
    expect(nextRecurrenceDate("2026-12-15", "monthly")).toBe("2027-01-15");
    expect(nextRecurrenceDate("2028-02-29", "yearly")).toBe("2029-02-28");
    expect(nextRecurrenceDate("2026-12-31", "daily")).toBe("2027-01-01");
    expect(nextRecurrenceDate("2026-12-28", "weekly")).toBe("2027-01-04");
  });
  it("qolgan kunlar", () => {
    expect(daysUntil("2026-12-05", "2026-12-03")).toBe(2);
    expect(daysUntil("2026-11-30", "2026-12-03")).toBe(-3);
  });
});

describe("Toshkent vaqti va davrlar", () => {
  it("UTC+5 konvertatsiya", () => {
    expect(tashkentDateTime("2026-12-03", "09:30").toISOString()).toBe("2026-12-03T04:30:00.000Z");
    expect(toTashkentParts(new Date("2026-12-02T20:15:00Z"))).toEqual({ date: "2026-12-03", time: "01:15" });
    expect(tashkentToday(new Date("2026-12-02T19:00:00Z"))).toBe("2026-12-03");
    expect(tashkentDayStart("2026-12-03").toISOString()).toBe("2026-12-02T19:00:00.000Z");
    expect(tashkentDayEnd("2026-12-03").toISOString()).toBe("2026-12-03T18:59:59.999Z");
  });
  it("tayyor davrlar", () => {
    const today = "2026-12-03"; // payshanba
    expect(periodRange("today", today)).toEqual([today, today]);
    expect(periodRange("yesterday", today)).toEqual(["2026-12-02", "2026-12-02"]);
    expect(periodRange("this_week", today)).toEqual(["2026-11-30", today]);
    expect(periodRange("this_month", today)).toEqual(["2026-12-01", today]);
    expect(periodRange("last_month", today)).toEqual(["2026-11-01", "2026-11-30"]);
    expect(periodRange("last_month", "2026-01-10")).toEqual(["2025-12-01", "2025-12-31"]);
    expect(periodRange("this_year", today)).toEqual(["2026-01-01", today]);
  });
});
