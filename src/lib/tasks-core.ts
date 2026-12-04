// Vazifalar bo'limining sof qismi (bazaga murojaat yo'q - testlanadi):
// bo'limlar, ustuvorlik, kim nimani ko'radi, kalendar va "bugungi vazifalar".

export const TASK_DEPARTMENTS = ["sales", "production", "warehouse", "finance", "logistics", "general"] as const;
export type TaskDepartment = (typeof TASK_DEPARTMENTS)[number];

export const DEPARTMENT_LABEL: Record<TaskDepartment, string> = {
  sales: "Sotuv",
  production: "Ishlab chiqarish",
  warehouse: "Ombor",
  finance: "Moliya",
  logistics: "Logistika",
  general: "Umumiy",
};

export const TASK_PRIORITIES = ["urgent", "high", "normal", "low"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const PRIORITY_LABEL: Record<TaskPriority, string> = {
  urgent: "Shoshilinch",
  high: "Muhim",
  normal: "Oddiy",
  low: "Past",
};

/** Saralash uchun: kichik raqam - yuqoriroq */
export const PRIORITY_RANK: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };

export function isDepartment(v: unknown): v is TaskDepartment {
  return typeof v === "string" && (TASK_DEPARTMENTS as readonly string[]).includes(v);
}

interface PermUser {
  permissions: string[];
}

function has(user: PermUser, perm: string): boolean {
  if (user.permissions.includes("*") || user.permissions.includes(perm)) return true;
  return user.permissions.includes(`${perm.split(".")[0]}.*`);
}

export function canManageTasks(user: PermUser): boolean {
  return has(user, "tasks.manage");
}

/**
 * Xodim qaysi bo'limlarga tegishli - rolining ruxsatlaridan kelib chiqadi
 * (maxsus rollar ham shu bilan ishlaydi). "Umumiy" - hammaga.
 */
export function departmentsFor(user: PermUser): TaskDepartment[] {
  if (canManageTasks(user)) return [...TASK_DEPARTMENTS];
  const out = new Set<TaskDepartment>(["general"]);
  if (has(user, "crm.read") || (has(user, "orders.write") && has(user, "clients.write"))) out.add("sales");
  if (has(user, "catalog.write")) out.add("production");
  if (has(user, "warehouse.write")) out.add("warehouse");
  if (has(user, "finance.write")) out.add("finance");
  if (has(user, "warehouse.write")) out.add("logistics");
  return TASK_DEPARTMENTS.filter((d) => out.has(d));
}

/** Vazifani ko'ra oladimi: rahbariyat - hammasini; qolganlar - faqat o'ziga berilgan yoki o'zi qo'shganini */
export function canSeeTask(
  user: PermUser & { id: string },
  task: { assigneeId: string | null; createdById: string | null }
): boolean {
  if (canManageTasks(user)) return true;
  return task.assigneeId === user.id || task.createdById === user.id;
}

/**
 * Vazifa mazmunini (nomi, mas'ul, muddat, bo'lim...) o'zgartirish:
 * rahbariyat yoki vazifani qo'shgan odam. Vazifa berilgan xodim faqat
 * holatini o'zgartiradi, izoh va kichik vazifa qo'shadi.
 */
export function canEditTask(user: PermUser & { id: string }, task: { createdById: string | null }): boolean {
  return canManageTasks(user) || task.createdById === user.id;
}

/** Vazifani kimga berish mumkin: rahbariyat - istalgan xodimga; qolganlar - faqat o'ziga */
export function canAssignTo(user: PermUser & { id: string }, assigneeId: string | null | undefined): boolean {
  return !assigneeId || assigneeId === user.id || canManageTasks(user);
}

/** O'chirish: rahbariyat yoki vazifani qo'shgan odam */
export function canDeleteTask(user: PermUser & { id: string }, task: { createdById: string | null }): boolean {
  return canManageTasks(user) || task.createdById === user.id;
}

/** O'zgartirilgan maydonlar faollik tarixi uchun */
export const EDITABLE_FIELDS = [
  ["title", "nomi"],
  ["description", "izohi"],
  ["department", "bo'limi"],
  ["priority", "ustuvorligi"],
  ["isBug", "turi"],
  ["assigneeId", "mas'uli"],
  ["dueDate", "muddati"],
  ["orderId", "buyurtmasi"],
  ["counterpartyId", "kontragenti"],
  ["relatedTaskId", "bog'liq vazifasi"],
] as const;

export function editedLabels(
  body: Record<string, unknown>,
  current: Record<string, unknown>
): string[] {
  return EDITABLE_FIELDS.filter(([key]) => body[key] !== undefined && norm(body[key]) !== norm(current[key])).map(
    ([, label]) => label
  );
}

function norm(v: unknown): unknown {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (v === "" || v === undefined) return null;
  return v;
}

// ── Muddat ──────────────────────────────────────────────────────

/** Muddat holati: o'tgan, bugun, yaqin (3 kun), keyin */
export function dueState(due: string | null, today: string, done: boolean): "overdue" | "today" | "soon" | "later" | null {
  if (!due || done) return null;
  if (due < today) return "overdue";
  if (due === today) return "today";
  const diff = (Date.parse(due) - Date.parse(today)) / 86_400_000;
  return diff <= 3 ? "soon" : "later";
}

/**
 * "Bugungi vazifalaringiz": menga berilgan, bajarilmagan va muddati bugun
 * yoki o'tgan (yoki muddatsiz, lekin shoshilinch yoki muhim).
 */
export function isTodayTask(
  t: { assigneeId: string | null; dueDate: string | null; priority: string | null; done: boolean; deleted?: boolean },
  userId: string,
  today: string
): boolean {
  if (t.done || t.deleted || t.assigneeId !== userId) return false;
  if (t.dueDate) return t.dueDate <= today;
  return t.priority === "urgent" || t.priority === "high";
}

/** Ro'yxat tartibi: muddati o'tganlar, ustuvorlik, muddat, raqam */
export function compareTasks(
  a: { priority: string | null; dueDate: string | null; number: number },
  b: { priority: string | null; dueDate: string | null; number: number }
): number {
  const pa = PRIORITY_RANK[a.priority ?? ""] ?? 4;
  const pb = PRIORITY_RANK[b.priority ?? ""] ?? 4;
  if (pa !== pb) return pa - pb;
  if (a.dueDate !== b.dueDate) {
    if (!a.dueDate) return 1;
    if (!b.dueDate) return -1;
    return a.dueDate < b.dueDate ? -1 : 1;
  }
  return b.number - a.number;
}

// ── Kalendar ────────────────────────────────────────────────────

/**
 * Oy kalendari: dushanbadan boshlanadigan haftalar, har kun `YYYY-MM-DD`.
 * Oyga tegishli bo'lmagan kunlar ham (to'liq hafta uchun) qaytadi.
 */
export function monthGrid(month: string): string[][] {
  const [y, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const offset = (first.getUTCDay() + 6) % 7; // dushanba = 0
  const start = Date.UTC(y, m - 1, 1 - offset);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const weeks = Math.ceil((offset + daysInMonth) / 7);
  return Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => new Date(start + (w * 7 + d) * 86_400_000).toISOString().slice(0, 10))
  );
}

export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
}

export const MONTH_NAMES = [
  "Yanvar", "Fevral", "Mart", "Aprel", "May", "Iyun",
  "Iyul", "Avgust", "Sentabr", "Oktabr", "Noyabr", "Dekabr",
];
