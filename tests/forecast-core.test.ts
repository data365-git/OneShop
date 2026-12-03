import { describe, expect, it } from "vitest";
import {
  addMonths,
  deficitAdvice,
  makeConverter,
  manualPlan,
  progressPct,
  project,
  receivableSchedule,
  recurringCounts,
  yearMonths,
  type ForecastInput,
} from "@/lib/forecast-core";

const months = yearMonths(2026);

describe("oylar", () => {
  it("yil oylari va siljitish", () => {
    expect(months[0]).toBe("2026-01");
    expect(months[11]).toBe("2026-12");
    expect(addMonths("2026-11", 3)).toBe("2027-02");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
  });
  it("qo'lda modda rejasi", () => {
    const plan = manualPlan(100, ["2026-01", "2026-03"], months);
    expect(plan.slice(0, 4)).toEqual([100, 0, 100, 0]);
    expect(progressPct(50, 200)).toBe(25);
    expect(progressPct(10, 0)).toBeNull();
  });
});

describe("valyuta", () => {
  const conv = makeConverter({ USD: 1, UZS: 12_000, EUR: 0.9 }, "UZS");
  it("bir xil valyuta o'zgarmaydi", () => expect(conv(500, "UZS")).toBe(500));
  it("dollar so'mga", () => expect(conv(10, "USD")).toBe(120_000));
  it("operatsiyaning o'z kursi ustun", () => expect(conv(90, "EUR", 50)).toBe(600_000));
  it("kurs yo'q bo'lsa null", () => expect(makeConverter({ USD: 1 }, "UZS")(10, "USD")).toBeNull());
});

describe("takroriy to'lovlar", () => {
  it("oylik: muddati o'tgani joriy oyga, keyin har oy", () => {
    const c = recurringCounts("2026-10-15", "monthly", months, "2026-12");
    // 10 va 11-oy o'tgan - ikkalasi ham dekabrga, dekabrning o'zi ham
    expect(c[11]).toBe(3);
    expect(c.slice(0, 11).every((x) => x === 0)).toBe(true);
  });
  it("haftalik bir oyda 4-5 marta", () => {
    const c = recurringCounts("2026-03-02", "weekly", months, "2026-03");
    expect(c[2]).toBe(5);
    expect(c[3]).toBe(4);
  });
});

describe("buyurtma qarzi", () => {
  it("bir martalik: sanasi bo'yicha, o'tgani overdue", () => {
    expect(receivableSchedule({ remaining: 100, dueDate: "2026-05-10" }, months, "2026-03").byMonth[4]).toBe(100);
    expect(receivableSchedule({ remaining: 100, dueDate: "2026-01-10" }, months, "2026-03").overdue).toBe(100);
    expect(receivableSchedule({ remaining: 100 }, months, "2026-03").byMonth[2]).toBe(100);
  });
  it("bo'lib to'lash oylarga taqsimlanadi, yildan keyingisi later", () => {
    const s = receivableSchedule({ remaining: 250, installmentMonthly: 100, installmentNext: "2026-11-05" }, months, "2026-03");
    expect(s.byMonth[10]).toBe(100);
    expect(s.byMonth[11]).toBe(100);
    expect(s.later).toBe(50);
  });
});

function input(over: Partial<ForecastInput> = {}): ForecastInput {
  return {
    months,
    currentMonth: "2026-11",
    cash: 1000,
    overdueReceivables: 0,
    payables: 0,
    lines: [{ name: "Oyliklar", type: "expense", source: "PAYROLL", plan: months.map(() => 100) }],
    monthly: months.map((month) => ({
      month,
      incomeActual: 50,
      expenseActual: 40,
      incomePlan: 200,
      expensePlan: 300,
      receivables: 0,
      plannedIn: 0,
      plannedOut: 0,
    })),
    ...over,
  };
}

describe("prognoz", () => {
  it("o'tgan oylar haqiqat, joriy oy qolgani, keyingisi reja", () => {
    const p = project(input());
    expect(p.rows[0]).toMatchObject({ actual: true, income: 50, expense: 40, cash: null });
    // noyabr: qolgan tushum 200-50=150, qolgan xarajat 300-40=260 -> 1000-110
    expect(p.rows[10]).toMatchObject({ current: true, income: 200, expense: 300, cash: 890 });
    // dekabr: 200-300
    expect(p.rows[11].cash).toBe(790);
    expect(p.endCash).toBe(790);
    expect(p.salaryShare).toBe(33);
  });
  it("muddati o'tgan qarz va ta'minotchi qarzi joriy oyda", () => {
    const p = project(input({ overdueReceivables: 500, payables: 200 }));
    expect(p.rows[10].cash).toBe(1190);
  });
  it("agar...: oylik +10%, qo'shimcha tushum dekabrdan", () => {
    const p = project(input(), { extraIncome: 100, fromMonth: "2026-12", salesPct: 0, salaryPct: 10, otherPct: 0 });
    // dekabr: 200+100 - (300+10)
    expect(p.rows[11]).toMatchObject({ income: 300, expense: 310 });
  });
  it("defitsit tahlili", () => {
    const data = input({ cash: 0 });
    const p = project(data);
    const a = deficitAdvice(data, p)!;
    expect(a.firstNegativeMonth).toBe("2026-11");
    expect(a.minMonth).toBe("2026-12");
    expect(a.deficit).toBe(210);
    expect(a.extraPerMonth).toBe(105);
    expect(a.cutOtherPct).toBe(53); // 210 / (600-200)
  });
});
