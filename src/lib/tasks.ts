// Vazifalar bo'limi: server qismi (baza, ruxsat, faollik tarixi, eslatma).
// Kim nimani ko'radi: rahbariyat (tasks.manage) - hammasini; qolganlar -
// faqat o'ziga berilgan va o'zi qo'shgan vazifalarni. Boshqa xodimga
// vazifa berish va berilgan vazifani o'zgartirish - rahbariyat yoki
// vazifani qo'shgan odam; mas'ul xodim faqat holatini o'zgartiradi.
import { sellerScope } from "@/app/api/orders/helpers";
import { clientScope, isClientScoped } from "@/lib/client-scope";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/api";
import { hasPermission, type SessionUser } from "@/lib/auth";
import { tashkentToday } from "@/lib/finance-core";
import { counterpartyTypeLabel } from "@/lib/labels";
import { COLOR_NAMES } from "@/components/finance/colors";
import {
  TASK_DEPARTMENTS,
  TASK_PRIORITIES,
  DEPARTMENT_LABEL,
  canAssignTo,
  canDeleteTask,
  canEditTask,
  canManageTasks,
  departmentsFor,
  editedLabels,
  isDepartment,
  type TaskDepartment,
  type TaskPriority,
} from "@/lib/tasks-core";

// ── Validatsiya ─────────────────────────────────────────────────

const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Sana YYYY-MM-DD bo'lishi kerak");
const id = z.string().min(1).max(64);

export const taskCreateBody = z.object({
  title: z.string().trim().min(1, "Nomi bo'sh").max(300),
  description: z.string().trim().max(10_000).nullable().optional(),
  department: z.enum(TASK_DEPARTMENTS),
  /** Berilmasa - bo'limning birinchi ochiq holati */
  statusId: id.optional(),
  priority: z.enum(TASK_PRIORITIES).nullable().optional(),
  isBug: z.boolean().optional(),
  assigneeId: id.nullable().optional(),
  dueDate: dateOnly.nullable().optional(),
  orderId: id.nullable().optional(),
  counterpartyId: id.nullable().optional(),
  relatedTaskId: id.nullable().optional(),
  /** Kichik vazifa: asosiy vazifa (bo'limi asosiynikidan olinadi) */
  parentId: id.optional(),
});
export type TaskCreateBody = z.infer<typeof taskCreateBody>;

export const taskPatchBody = taskCreateBody.omit({ parentId: true }).partial();
export type TaskPatchBody = z.infer<typeof taskPatchBody>;

export const taskCommentBody = z.object({ text: z.string().trim().min(1, "Izoh bo'sh").max(5000) });

export const statusCreateBody = z.object({
  name: z.string().trim().min(1, "Nomi bo'sh").max(40),
  color: z.enum(COLOR_NAMES),
  /** null - umumiy (hamma bo'limda) */
  department: z.enum(TASK_DEPARTMENTS).nullable(),
  isDone: z.boolean().optional(),
});
export const statusPatchBody = statusCreateBody.partial().extend({
  /** Ustunni chapga/o'ngga surish */
  move: z.enum(["left", "right"]).optional(),
});

// ── Ko'rinish ──────────────────────────────────────────────────

export interface PersonRef {
  id: string;
  name: string;
}

export interface TaskView {
  id: string;
  number: number;
  title: string;
  description: string | null;
  department: TaskDepartment;
  statusId: string;
  priority: TaskPriority | null;
  isBug: boolean;
  assignee: PersonRef | null;
  createdBy: PersonRef | null;
  dueDate: string | null;
  completedAt: string | null;
  order: { id: string; orderNumber: string } | null;
  counterparty: { id: string; name: string; type: string } | null;
  related: { id: string; number: number; title: string } | null;
  parentId: string | null;
  subtaskTotal: number;
  subtaskDone: number;
  commentCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface TaskStatusView {
  id: string;
  department: TaskDepartment | null;
  name: string;
  color: string;
  position: number;
  isDone: boolean;
}

export interface TaskEventView {
  id: string;
  kind: "comment" | "created" | "status" | "edited";
  text: string;
  author: PersonRef | null;
  createdAt: string;
}

const person = { select: { id: true, name: true } } as const;

const taskInclude = {
  assignee: person,
  createdBy: person,
  order: { select: { id: true, orderNumber: true } },
  counterparty: { select: { id: true, name: true, type: true } },
  relatedTask: { select: { id: true, number: true, title: true } },
  subtasks: { where: { deletedAt: null }, select: { status: { select: { isDone: true } } } },
  _count: { select: { events: { where: { kind: "comment" } } } },
} satisfies Prisma.TaskInclude;

type TaskRow = Prisma.TaskGetPayload<{ include: typeof taskInclude }>;

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const dateColumn = (v: string | null | undefined) =>
  v === undefined ? undefined : v === null ? null : new Date(`${v}T00:00:00.000Z`);

function toView(r: TaskRow): TaskView {
  return {
    id: r.id,
    number: r.number,
    title: r.title,
    description: r.description,
    department: (isDepartment(r.department) ? r.department : "general") as TaskDepartment,
    statusId: r.statusId,
    priority: (r.priority as TaskPriority | null) ?? null,
    isBug: r.isBug,
    assignee: r.assignee,
    createdBy: r.createdBy,
    dueDate: day(r.dueDate),
    completedAt: r.completedAt?.toISOString() ?? null,
    order: r.order,
    counterparty: r.counterparty ? { ...r.counterparty, type: String(r.counterparty.type) } : null,
    related: r.relatedTask,
    parentId: r.parentTaskId,
    subtaskTotal: r.subtasks.length,
    subtaskDone: r.subtasks.filter((s) => s.status.isDone).length,
    commentCount: r._count.events,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

function statusView(s: {
  id: string;
  department: string | null;
  name: string;
  color: string;
  position: number;
  isDone: boolean;
}): TaskStatusView {
  return {
    id: s.id,
    department: isDepartment(s.department) ? s.department : null,
    name: s.name,
    color: s.color,
    position: s.position,
    isDone: s.isDone,
  };
}

// ── Ruxsat ─────────────────────────────────────────────────────

export function visibleWhere(actor: SessionUser): Prisma.TaskWhereInput {
  if (canManageTasks(actor)) return { deletedAt: null };
  return {
    deletedAt: null,
    OR: [{ assigneeId: actor.id }, { createdById: actor.id }],
  };
}

async function load(taskId: string, actor: SessionUser) {
  const row = await prisma.task.findFirst({ where: { id: taskId, ...visibleWhere(actor) }, include: taskInclude });
  if (!row) throw new ApiError("Vazifa topilmadi yoki uni ko'rishga ruxsat yo'q", 404, "TASK_NOT_FOUND");
  return row;
}

function assertDepartment(actor: SessionUser, department: TaskDepartment) {
  if (!departmentsFor(actor).includes(department)) {
    throw new ApiError(`"${DEPARTMENT_LABEL[department]}" bo'limiga vazifa qo'sha olmaysiz`, 403, "TASK_DEPARTMENT");
  }
}

/** Holatni boshqarish: umumiysini - rahbariyat, bo'limnikini - shu bo'lim xodimi */
function assertStatusManage(actor: SessionUser, department: string | null) {
  if (canManageTasks(actor)) return;
  if (department && isDepartment(department) && departmentsFor(actor).includes(department) && department !== "general") return;
  throw new ApiError("Bu holatni o'zgartirishga ruxsat yo'q", 403, "FORBIDDEN");
}

async function statusesFor(department: string) {
  return prisma.taskStatus.findMany({
    where: { deletedAt: null, OR: [{ department: null }, { department }] },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
  });
}

async function statusFor(department: string, statusId?: string) {
  const list = await statusesFor(department);
  if (!statusId) {
    const first = list.find((s) => !s.isDone) ?? list[0];
    if (!first) throw new ApiError("Holatlar sozlanmagan", 422, "TASK_STATUS");
    return first;
  }
  const found = list.find((s) => s.id === statusId);
  if (!found) throw new ApiError("Holat topilmadi yoki bu bo'limga tegishli emas", 422, "TASK_STATUS");
  return found;
}

async function assertLinks(body: {
  assigneeId?: string | null;
  orderId?: string | null;
  counterpartyId?: string | null;
  relatedTaskId?: string | null;
}) {
  if (body.assigneeId) {
    const u = await prisma.user.findFirst({ where: { id: body.assigneeId, isActive: true }, select: { id: true } });
    if (!u) throw new ApiError("Mas'ul sifatida faqat faol xodim tanlanadi", 422, "TASK_PERSON");
  }
  if (body.orderId) {
    const o = await prisma.order.findUnique({ where: { id: body.orderId }, select: { id: true } });
    if (!o) throw new ApiError("Buyurtma topilmadi", 422, "TASK_ORDER");
  }
  if (body.counterpartyId) {
    const c = await prisma.counterparty.findUnique({ where: { id: body.counterpartyId }, select: { id: true } });
    if (!c) throw new ApiError("Kontragent topilmadi", 422, "TASK_COUNTERPARTY");
  }
  if (body.relatedTaskId) {
    const t = await prisma.task.findFirst({ where: { id: body.relatedTaskId, deletedAt: null }, select: { id: true } });
    if (!t) throw new ApiError("Bog'liq vazifa topilmadi", 422, "TASK_RELATED");
  }
}

/** Bildirishnoma (o'ziga o'zi yuborilmaydi) */
async function notify(userIds: (string | null | undefined)[], actorId: string, title: string, body: string, taskId: string) {
  const ids = [...new Set(userIds.filter((u): u is string => !!u && u !== actorId))];
  if (ids.length === 0) return;
  await prisma.notification.createMany({
    data: ids.map((userId) => ({ userId, type: "INFO" as const, title, body, link: `/vazifalar?task=${taskId}` })),
  });
}

// ── Ro'yxat ────────────────────────────────────────────────────

export interface TaskListFilter {
  orderId?: string;
  counterpartyId?: string;
}

export async function listTasks(actor: SessionUser, filter: TaskListFilter = {}) {
  const departments = departmentsFor(actor);
  const where: Prisma.TaskWhereInput = { ...visibleWhere(actor) };
  if (filter.orderId) where.orderId = filter.orderId;
  if (filter.counterpartyId) where.counterpartyId = filter.counterpartyId;
  const [tasks, statuses, people] = await Promise.all([
    prisma.task.findMany({ where, include: taskInclude, orderBy: [{ number: "desc" }], take: 2000 }),
    prisma.taskStatus.findMany({ where: { deletedAt: null }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] }),
    prisma.user.findMany({
      where: { isActive: true, role: { notIn: ["MIJOZ", "TAMINOTCHI", "HAYDOVCHI"] } },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);
  return {
    tasks: tasks.map(toView),
    statuses: statuses
      .filter((s) => s.department === null || (departments as string[]).includes(s.department))
      .map(statusView),
    departments,
    people,
    canManage: canManageTasks(actor),
  };
}

export type TaskListData = Awaited<ReturnType<typeof listTasks>>;

export async function taskDetail(taskId: string, actor: SessionUser) {
  const task = await load(taskId, actor);
  const [events, subtasks] = await Promise.all([
    prisma.taskEvent.findMany({ where: { taskId }, include: { author: person }, orderBy: { createdAt: "asc" } }),
    prisma.task.findMany({
      where: { parentTaskId: taskId, deletedAt: null },
      include: taskInclude,
      orderBy: { number: "asc" },
    }),
  ]);
  return {
    task: toView(task),
    subtasks: subtasks.map(toView),
    events: events.map(
      (e): TaskEventView => ({
        id: e.id,
        kind: e.kind as TaskEventView["kind"],
        text: e.text,
        author: e.author,
        createdAt: e.createdAt.toISOString(),
      })
    ),
    canDelete: canDeleteTask(actor, task),
    canEdit: canEditTask(actor, task),
    canAssign: canManageTasks(actor),
  };
}

// ── Yaratish / o'zgartirish ────────────────────────────────────

function assertAssignee(actor: SessionUser, assigneeId: string | null | undefined) {
  if (!canAssignTo(actor, assigneeId)) {
    throw new ApiError("Vazifani boshqa xodimga faqat rahbariyat bera oladi", 403, "TASK_ASSIGN");
  }
}

export async function createTask(body: TaskCreateBody, actor: SessionUser) {
  assertAssignee(actor, body.assigneeId);
  let department = body.department;
  if (body.parentId) {
    const parent = await prisma.task.findFirst({
      where: { id: body.parentId, parentTaskId: null, ...visibleWhere(actor) },
      select: { department: true },
    });
    if (!parent) throw new ApiError("Asosiy vazifa topilmadi (kichik vazifaga kichik vazifa qo'shilmaydi)", 422, "TASK_PARENT");
    department = isDepartment(parent.department) ? parent.department : "general";
  } else {
    assertDepartment(actor, department);
  }
  const status = await statusFor(department, body.statusId);
  await assertLinks(body);
  const row = await prisma.task.create({
    data: {
      title: body.title,
      description: body.description || null,
      department,
      statusId: status.id,
      parentTaskId: body.parentId ?? null,
      priority: body.priority ?? null,
      isBug: body.isBug ?? false,
      assigneeId: body.assigneeId || null,
      createdById: actor.id,
      dueDate: dateColumn(body.dueDate) ?? null,
      orderId: body.orderId || null,
      counterpartyId: body.counterpartyId || null,
      relatedTaskId: body.relatedTaskId || null,
      completedAt: status.isDone ? new Date() : null,
      events: { create: { kind: "created", text: "Vazifa qo'shildi", authorId: actor.id } },
    },
    include: taskInclude,
  });
  await notify([row.assigneeId], actor.id, `Sizga vazifa berildi: #${row.number}`, `${row.title} (${actor.name})`, row.id);
  return toView(row);
}

export async function updateTask(taskId: string, body: TaskPatchBody, actor: SessionUser) {
  const current = await load(taskId, actor);
  if (!canEditTask(actor, current)) {
    const other = Object.entries(body).some(([k, v]) => k !== "statusId" && v !== undefined);
    if (other) {
      throw new ApiError("Bu vazifani faqat uni bergan odam yoki rahbariyat o'zgartiradi. Siz holatini o'zgartira olasiz", 403, "TASK_EDIT");
    }
  }
  if (body.assigneeId !== undefined && body.assigneeId !== current.assigneeId) assertAssignee(actor, body.assigneeId);
  let department = (isDepartment(current.department) ? current.department : "general") as TaskDepartment;
  if (body.department !== undefined && body.department !== department) {
    if (current.parentTaskId) throw new ApiError("Kichik vazifa bo'limi asosiy vazifadan olinadi", 422, "TASK_PARENT");
    assertDepartment(actor, body.department);
    department = body.department;
  }
  await assertLinks({
    assigneeId: body.assigneeId,
    orderId: body.orderId,
    counterpartyId: body.counterpartyId,
    relatedTaskId: body.relatedTaskId,
  });
  if (body.relatedTaskId === taskId) throw new ApiError("Vazifa o'ziga bog'lanmaydi", 422, "TASK_RELATED");

  const events: { kind: string; text: string; authorId: string }[] = [];
  let statusId: string | undefined;
  let completedAt: Date | null | undefined;
  const wantStatus = body.statusId ?? current.statusId;
  // Bo'lim almashsa va holat yangi bo'limda yo'q bo'lsa - birinchi ochiq holat
  const list = await statusesFor(department);
  let target = list.find((s) => s.id === wantStatus);
  if (!target) {
    if (body.statusId) throw new ApiError("Holat topilmadi yoki bu bo'limga tegishli emas", 422, "TASK_STATUS");
    target = list.find((s) => !s.isDone) ?? list[0];
    if (!target) throw new ApiError("Holatlar sozlanmagan", 422, "TASK_STATUS");
  }
  if (target.id !== current.statusId) {
    const from = await prisma.taskStatus.findUnique({ where: { id: current.statusId }, select: { name: true, isDone: true } });
    statusId = target.id;
    completedAt = target.isDone ? (current.completedAt ?? new Date()) : null;
    events.push({ kind: "status", text: `${from?.name ?? "-"} -> ${target.name}`, authorId: actor.id });
  }
  const edited = editedLabels(body as Record<string, unknown>, current as unknown as Record<string, unknown>);
  if (edited.length > 0) events.push({ kind: "edited", text: `O'zgartirildi: ${edited.join(", ")}`, authorId: actor.id });

  const row = await prisma.task.update({
    where: { id: taskId },
    data: {
      title: body.title,
      description: body.description === undefined ? undefined : body.description || null,
      department: body.department,
      statusId,
      completedAt,
      priority: body.priority,
      isBug: body.isBug,
      assigneeId: body.assigneeId === undefined ? undefined : body.assigneeId || null,
      dueDate: dateColumn(body.dueDate),
      // Muddat o'zgarsa - eslatma qaytadan yuboriladi
      remindedForDue: body.dueDate !== undefined ? null : undefined,
      orderId: body.orderId === undefined ? undefined : body.orderId || null,
      counterpartyId: body.counterpartyId === undefined ? undefined : body.counterpartyId || null,
      relatedTaskId: body.relatedTaskId === undefined ? undefined : body.relatedTaskId || null,
      events: events.length ? { create: events } : undefined,
    },
    include: taskInclude,
  });
  if (body.assigneeId && body.assigneeId !== current.assigneeId) {
    await notify([body.assigneeId], actor.id, `Sizga vazifa berildi: #${row.number}`, `${row.title} (${actor.name})`, row.id);
  }
  if (completedAt && !current.completedAt) {
    await notify([current.createdById], actor.id, `Vazifa bajarildi: #${row.number}`, `${row.title} (${actor.name})`, row.id);
  }
  return toView(row);
}

export async function removeTask(taskId: string, actor: SessionUser) {
  const current = await load(taskId, actor);
  if (!canDeleteTask(actor, current)) throw new ApiError("Vazifani faqat qo'shgan odam yoki rahbariyat o'chiradi", 403, "FORBIDDEN");
  const now = new Date();
  // Kichik vazifalari ham birga o'chadi
  await prisma.task.updateMany({ where: { OR: [{ id: taskId }, { parentTaskId: taskId }], deletedAt: null }, data: { deletedAt: now } });
  return { ok: true as const };
}

export async function addComment(taskId: string, text: string, actor: SessionUser) {
  const task = await load(taskId, actor);
  const e = await prisma.taskEvent.create({
    data: { taskId, kind: "comment", text, authorId: actor.id },
    include: { author: person },
  });
  await notify(
    [task.assigneeId, task.createdById],
    actor.id,
    `Izoh: #${task.number} ${task.title}`,
    `${actor.name}: ${text.slice(0, 140)}`,
    task.id
  );
  return {
    id: e.id,
    kind: "comment",
    text: e.text,
    author: e.author,
    createdAt: e.createdAt.toISOString(),
  } satisfies TaskEventView;
}

// ── Holatlar (doska ustunlari) ─────────────────────────────────

export async function createStatus(body: z.infer<typeof statusCreateBody>, actor: SessionUser) {
  assertStatusManage(actor, body.department);
  const last = await prisma.taskStatus.findFirst({
    where: { deletedAt: null, OR: [{ department: null }, ...(body.department ? [{ department: body.department }] : [])] },
    orderBy: { position: "desc" },
    select: { position: true },
  });
  const row = await prisma.taskStatus.create({
    data: {
      name: body.name,
      color: body.color,
      department: body.department,
      isDone: body.isDone ?? false,
      position: (last?.position ?? -1) + 1,
    },
  });
  return statusView(row);
}

export async function updateStatus(statusId: string, body: z.infer<typeof statusPatchBody>, actor: SessionUser) {
  const found = await prisma.taskStatus.findFirst({ where: { id: statusId, deletedAt: null } });
  if (!found) throw new ApiError("Holat topilmadi", 404, "TASK_STATUS");
  assertStatusManage(actor, found.department);
  if (body.department !== undefined && body.department !== found.department) {
    throw new ApiError("Holat bo'limini o'zgartirib bo'lmaydi - yangisini qo'shing", 422, "TASK_STATUS");
  }
  if (body.isDone === false && found.isDone) {
    const doneLeft = await prisma.taskStatus.count({ where: { deletedAt: null, isDone: true, department: null, id: { not: statusId } } });
    if (found.department === null && doneLeft === 0) {
      throw new ApiError("Kamida bitta umumiy \"bajarildi\" holati qolishi kerak", 422, "TASK_STATUS");
    }
  }
  if (body.move) {
    // Ko'rinadigan tartibda qo'shni ustun bilan o'rin almashadi
    const scope = await prisma.taskStatus.findMany({
      where: {
        deletedAt: null,
        OR: found.department ? [{ department: null }, { department: found.department }] : [{ department: null }],
      },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    });
    const idx = scope.findIndex((s) => s.id === statusId);
    const j = body.move === "left" ? idx - 1 : idx + 1;
    if (idx >= 0 && j >= 0 && j < scope.length) {
      const ordered = [...scope];
      [ordered[idx], ordered[j]] = [ordered[j], ordered[idx]];
      await prisma.$transaction(
        ordered.map((s, i) => prisma.taskStatus.update({ where: { id: s.id }, data: { position: i } }))
      );
    }
  }
  const row = await prisma.taskStatus.update({
    where: { id: statusId },
    data: { name: body.name, color: body.color, isDone: body.isDone },
  });
  if (body.isDone !== undefined && body.isDone !== found.isDone) {
    // Bu holatdagi vazifalarning bajarilgan sanasi ham moslashadi
    await prisma.task.updateMany({
      where: { statusId, completedAt: body.isDone ? null : { not: null } },
      data: { completedAt: body.isDone ? new Date() : null },
    });
  }
  return statusView(row);
}

export async function removeStatus(statusId: string, actor: SessionUser) {
  const found = await prisma.taskStatus.findFirst({ where: { id: statusId, deletedAt: null } });
  if (!found) throw new ApiError("Holat topilmadi", 404, "TASK_STATUS");
  assertStatusManage(actor, found.department);
  const used = await prisma.task.count({ where: { statusId, deletedAt: null } });
  if (used > 0) {
    throw new ApiError(`Bu holatda ${used} ta vazifa bor. Avval ularni boshqa holatga o'tkazing.`, 409, "TASK_STATUS_IN_USE");
  }
  if (found.department === null) {
    const rest = await prisma.taskStatus.findMany({ where: { deletedAt: null, department: null, id: { not: statusId } } });
    if (!rest.some((s) => !s.isDone) || !rest.some((s) => s.isDone)) {
      throw new ApiError("Kamida bitta ochiq va bitta \"bajarildi\" umumiy holat qolishi kerak", 422, "TASK_STATUS");
    }
  }
  await prisma.taskStatus.update({ where: { id: statusId }, data: { deletedAt: new Date() } });
  return { ok: true as const };
}

// ── Bugungi vazifalar ──────────────────────────────────────────

export interface TodayTask {
  id: string;
  number: number;
  title: string;
  dueDate: string | null;
  priority: string | null;
  overdue: boolean;
  order: string | null;
}

/** Menga berilgan, bajarilmagan, muddati bugun yoki o'tgan; muddatsizlardan - shoshilinch va muhim */
export async function todayTasks(actor: SessionUser, today = tashkentToday()): Promise<TodayTask[]> {
  const date = new Date(`${today}T00:00:00.000Z`);
  const rows = await prisma.task.findMany({
    where: {
      assigneeId: actor.id,
      deletedAt: null,
      status: { isDone: false },
      OR: [{ dueDate: { lte: date } }, { dueDate: null, priority: { in: ["urgent", "high"] } }],
    },
    orderBy: [{ dueDate: "asc" }, { number: "asc" }],
    take: 30,
    select: { id: true, number: true, title: true, dueDate: true, priority: true, order: { select: { orderNumber: true } } },
  });
  return rows.map((r) => {
    const due = day(r.dueDate);
    return {
      id: r.id,
      number: r.number,
      title: r.title,
      dueDate: due,
      priority: r.priority,
      overdue: due !== null && due < today,
      order: r.order?.orderNumber ?? null,
    };
  });
}

// ── Bog'lanish uchun qidiruv ───────────────────────────────────

export interface LinkOption {
  kind: "order" | "counterparty";
  id: string;
  label: string;
  hint: string;
}


export async function searchLinks(q: string, actor: SessionUser): Promise<LinkOption[]> {
  const term = q.trim();
  if (term.length < 1) return [];
  const out: LinkOption[] = [];
  if (hasPermission(actor, "orders.read")) {
    const orders = await prisma.order.findMany({
      where: {
        OR: [
          { orderNumber: { contains: term, mode: "insensitive" } },
          { clientNameSnapshot: { contains: term, mode: "insensitive" } },
          { client: { name: { contains: term, mode: "insensitive" } } },
        ],
        // Sotuvchi faqat o'z buyurtmalarini ko'radi (buyurtmalar sahifasidagidek)
        ...sellerScope(actor),
      },
      select: { id: true, orderNumber: true, clientNameSnapshot: true, client: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 8,
    });
    out.push(
      ...orders.map((o) => ({
        kind: "order" as const,
        id: o.id,
        label: o.orderNumber,
        hint: o.client?.name ?? o.clientNameSnapshot ?? "Buyurtma",
      }))
    );
  }
  if (hasPermission(actor, "clients.read") || hasPermission(actor, "counterparties.read")) {
    const parties = await prisma.counterparty.findMany({
      where: {
        OR: [
          { name: { contains: term, mode: "insensitive" } },
          { phone: { contains: term } },
        ],
        // Sotuvchi/menejer: mijozlar faqat o'zinikilari (boshqa turlar o'zgarmaydi)
        ...(isClientScoped(actor) ? { AND: [{ OR: [{ type: { not: "CLIENT" as const } }, clientScope(actor)] }] } : {}),
      },
      select: { id: true, name: true, type: true, phone: true },
      orderBy: { name: "asc" },
      take: 8,
    });
    out.push(
      ...parties.map((c) => ({
        kind: "counterparty" as const,
        id: c.id,
        label: c.name,
        hint: [counterpartyTypeLabel[c.type], c.phone].filter(Boolean).join(" · "),
      }))
    );
  }
  return out;
}


// ── Bosh sahifa: mening vazifalarim ────────────────────────────

export interface MyTaskSummary {
  open: number;
  overdue: number;
  next: { id: string; number: number; title: string; dueDate: string | null; overdue: boolean }[];
}

/** Menga biriktirilgan ochiq vazifalar soni, muddati o'tganlari va eng yaqin beshtasi */
export async function myTaskSummary(actor: SessionUser, today = tashkentToday()): Promise<MyTaskSummary> {
  const date = new Date(`${today}T00:00:00.000Z`);
  const base = { assigneeId: actor.id, deletedAt: null, parentTaskId: null, status: { isDone: false } } satisfies Prisma.TaskWhereInput;
  const [open, overdue, rows] = await Promise.all([
    prisma.task.count({ where: base }),
    prisma.task.count({ where: { ...base, dueDate: { lt: date } } }),
    prisma.task.findMany({
      where: base,
      orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { number: "asc" }],
      take: 5,
      select: { id: true, number: true, title: true, dueDate: true },
    }),
  ]);
  return {
    open,
    overdue,
    next: rows.map((r) => {
      const due = day(r.dueDate);
      return { id: r.id, number: r.number, title: r.title, dueDate: due, overdue: due !== null && due < today };
    }),
  };
}
