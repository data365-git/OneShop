import { describe, expect, it } from "vitest";
import { payrollRemaining } from "@/lib/staff-core";

describe("payrollRemaining", () => {
  it("to'lov bo'lmasa - butun oylik qoldiq", () => {
    expect(payrollRemaining(5_000_000, "UZS", [])).toMatchObject({ paid: 0, remaining: 5_000_000, over: 0 });
  });
  it("avans + qolgan qism yig'iladi", () => {
    const r = payrollRemaining(5_000_000, "UZS", [
      { amount: 2_000_000, currency: "UZS" },
      { amount: 1_500_000, currency: "UZS" },
    ]);
    expect(r).toMatchObject({ paid: 3_500_000, remaining: 1_500_000, over: 0 });
  });
  it("ortiqcha to'langan - qoldiq 0, ortiqcha alohida", () => {
    const r = payrollRemaining(1_000, "UZS", [{ amount: 1_200, currency: "UZS" }]);
    expect(r).toMatchObject({ remaining: 0, over: 200 });
  });
  it("boshqa valyutadagi to'lov qoldiqni kamaytirmaydi, alohida ko'rsatiladi", () => {
    const r = payrollRemaining(1_000_000, "UZS", [{ amount: 100, currency: "USD" }]);
    expect(r.paid).toBe(0);
    expect(r.remaining).toBe(1_000_000);
    expect(r.paidOther).toEqual({ USD: 100 });
  });
  it("kasr summalarda suzuvchi nuqta xatosi yo'q", () => {
    const r = payrollRemaining(0.3, "USD", [{ amount: 0.1, currency: "USD" }, { amount: 0.2, currency: "USD" }]);
    expect(r.remaining).toBe(0);
    expect(r.over).toBe(0);
  });
});
