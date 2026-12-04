import { describe, expect, it } from "vitest";
import {
  canAssignTo,
  canDeleteTask,
  canEditTask,
  canSeeTask,
  compareTasks,
  departmentsFor,
  dueState,
  editedLabels,
  isTodayTask,
  monthGrid,
  shiftMonth,
} from "@/lib/tasks-core";

const seller = { id: "u1", permissions: ["orders.read", "orders.write", "clients.read", "clients.write", "crm.*", "tasks.read", "tasks.write"] };
const keeper = { id: "u2", permissions: ["warehouse.*", "shipments.*", "catalog.read", "tasks.read", "tasks.write"] };
const accountant = { id: "u3", permissions: ["finance.*", "reports.*", "tasks.read", "tasks.write"] };
const boss = { id: "u4", permissions: ["*"] };
const admin = { id: "u5", permissions: ["tasks.*"] };

describe("departmentsFor", () => {
  it("rol ruxsatlaridan bo'limlar chiqadi, umumiy - hammaga", () => {
    expect(departmentsFor(seller)).toEqual(["sales", "general"]);
    expect(departmentsFor(keeper)).toEqual(["warehouse", "logistics", "general"]);
    expect(departmentsFor(accountant)).toEqual(["finance", "general"]);
  });
  it("rahbariyat hamma bo'limni ko'radi", () => {
    expect(departmentsFor(boss)).toHaveLength(6);
    expect(departmentsFor(admin)).toHaveLength(6);
  });
});

describe("canSeeTask / canEditTask / canAssignTo / canDeleteTask", () => {
  const foreign = { assigneeId: null, createdById: "x" };
  it("boshqaning vazifasi ko'rinmaydi, hatto o'z bo'limida bo'lsa ham", () => {
    expect(canSeeTask(seller, foreign)).toBe(false);
    expect(canSeeTask(accountant, foreign)).toBe(false);
  });
  it("rahbariyat hammasini ko'radi", () => {
    expect(canSeeTask(boss, foreign)).toBe(true);
    expect(canSeeTask(admin, foreign)).toBe(true);
  });
  it("o'ziga berilgan yoki o'zi qo'shgani - ko'rinadi", () => {
    expect(canSeeTask(seller, { ...foreign, assigneeId: "u1" })).toBe(true);
    expect(canSeeTask(seller, { ...foreign, createdById: "u1" })).toBe(true);
  });
  it("o'zgartirish - qo'shgan odam yoki rahbariyat; mas'ul xodim emas", () => {
    expect(canEditTask(seller, { createdById: "u1" })).toBe(true);
    expect(canEditTask(seller, { createdById: "x" })).toBe(false);
    expect(canEditTask(admin, { createdById: "x" })).toBe(true);
  });
  it("boshqa xodimga berish - faqat rahbariyat", () => {
    expect(canAssignTo(seller, "u1")).toBe(true);
    expect(canAssignTo(seller, null)).toBe(true);
    expect(canAssignTo(seller, "u2")).toBe(false);
    expect(canAssignTo(admin, "u2")).toBe(true);
  });
  it("o'chirish - qo'shgan odam yoki rahbariyat", () => {
    expect(canDeleteTask(seller, { createdById: "u1" })).toBe(true);
    expect(canDeleteTask(seller, { createdById: "x" })).toBe(false);
    expect(canDeleteTask(admin, { createdById: "x" })).toBe(true);
  });
});

describe("muddat", () => {
  const today = "2026-12-03";
  it("dueState", () => {
    expect(dueState("2026-12-01", today, false)).toBe("overdue");
    expect(dueState(today, today, false)).toBe("today");
    expect(dueState("2026-12-06", today, false)).toBe("soon");
    expect(dueState("2026-12-10", today, false)).toBe("later");
    expect(dueState("2026-12-01", today, true)).toBeNull();
    expect(dueState(null, today, false)).toBeNull();
  });
  it("isTodayTask: menga, ochiq, muddati bugun/o'tgan yoki muddatsiz shoshilinch", () => {
    const base = { assigneeId: "u1", dueDate: today, priority: null, done: false };
    expect(isTodayTask(base, "u1", today)).toBe(true);
    expect(isTodayTask({ ...base, dueDate: "2026-11-20" }, "u1", today)).toBe(true);
    expect(isTodayTask({ ...base, dueDate: "2026-12-04" }, "u1", today)).toBe(false);
    expect(isTodayTask({ ...base, done: true }, "u1", today)).toBe(false);
    expect(isTodayTask(base, "u2", today)).toBe(false);
    expect(isTodayTask({ ...base, dueDate: null }, "u1", today)).toBe(false);
    expect(isTodayTask({ ...base, dueDate: null, priority: "urgent" }, "u1", today)).toBe(true);
  });
});

describe("compareTasks", () => {
  it("ustuvorlik, keyin muddat, keyin yangisi", () => {
    const list = [
      { number: 1, priority: null, dueDate: null },
      { number: 2, priority: "low", dueDate: "2026-12-01" },
      { number: 3, priority: "urgent", dueDate: null },
      { number: 4, priority: "high", dueDate: "2026-12-10" },
      { number: 5, priority: "high", dueDate: "2026-12-05" },
      { number: 6, priority: null, dueDate: null },
    ];
    expect([...list].sort(compareTasks).map((t) => t.number)).toEqual([3, 5, 4, 2, 6, 1]);
  });
});

describe("editedLabels", () => {
  it("faqat haqiqatan o'zgargan maydonlar", () => {
    const current = { title: "A", dueDate: new Date("2026-12-03T00:00:00Z"), assigneeId: null, description: null };
    expect(editedLabels({ title: "A", dueDate: "2026-12-03" }, current)).toEqual([]);
    expect(editedLabels({ title: "B", assigneeId: "u1", description: "" }, current)).toEqual(["nomi", "mas'uli"]);
  });
});

describe("kalendar", () => {
  it("dekabr 2026: dushanbadan, 5 hafta", () => {
    const g = monthGrid("2026-12");
    expect(g).toHaveLength(5);
    expect(g[0][0]).toBe("2026-11-30");
    expect(g[0][1]).toBe("2026-12-01");
    expect(g[4][6]).toBe("2027-01-03");
  });
  it("fevral 2027 - 4 hafta (1-fevral dushanba)", () => {
    const g = monthGrid("2027-02");
    expect(g).toHaveLength(4);
    expect(g[0][0]).toBe("2027-02-01");
  });
  it("shiftMonth yil chegarasidan o'tadi", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  });
});
