// Davomat: xodim saytdagi tugma orqali "Ishga keldim", "Tanaffus",
// "Davom etish", "Ketdim" ni belgilaydi. Foydalanuvchi xodimga
// Employee.userId orqali bog'langan bo'lishi kerak.
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/api";
import type { SessionUser } from "@/lib/auth";
import { tashkentDateTime, tashkentToday } from "@/lib/finance-core";
import { autoCloseAt, parseWorkSchedule, tashkentClock, workedMinutes } from "@/lib/staff-core";

export type AttendanceAction = "in" | "pause" | "resume" | "out";

export interface MyAttendance {
  /** none - bugun hali kelmagan yoki ketgan; working - ishda; paused - tanaffusda */
  state: "none" | "working" | "paused";
  /** Ochiq yozuvning kelgan vaqti (ISO) */
  clockIn: string | null;
  /** Ochiq tanaffus boshlangan vaqt (ISO) */
  pauseStart: string | null;
  /** Bugun yopilgan yozuvlarda ishlangan daqiqalar */
  doneTodayMinutes: number;
  /** Ochiq yozuvda hozirgacha ishlangan daqiqalar (tanaffussiz) */
  openMinutes: number;
  /** Ochiq yozuvdagi tanaffuslar (jonli taymer uchun) */
  pauses: { start: string; end: string | null }[];
}

function dayStart(date: string) {
  return new Date(`${date}T00:00:00+05:00`);
}

async function findEmployee(userId: string) {
  return prisma.employee.findUnique({
    where: { userId },
    select: { counterpartyId: true, workSchedule: true, counterparty: { select: { status: true } } },
  });
}

/** Avvalgi kunlardan ochiq qolgan yozuvlarni jadval bo'yicha yopadi */
async function closeStale(employeeId: string, schedule: unknown) {
  const today = dayStart(tashkentToday());
  const stale = await prisma.attendance.findMany({
    where: { employeeId, clockOut: null, clockIn: { lt: today } },
    include: { pauses: true },
  });
  const sched = parseWorkSchedule(schedule);
  for (const a of stale) {
    const out = autoCloseAt(a.clockIn, sched);
    await prisma.$transaction([
      prisma.attendancePause.updateMany({
        where: { attendanceId: a.id, pauseEnd: null },
        data: { pauseEnd: out },
      }),
      prisma.attendance.update({
        where: { id: a.id },
        data: {
          clockOut: out,
          totalHours: Math.round((workedMinutes(a.clockIn, out, a.pauses) / 60) * 100) / 100,
        },
      }),
    ]);
  }
}

async function readState(employeeId: string): Promise<MyAttendance> {
  const now = new Date();
  const today = dayStart(tashkentToday());
  const rows = await prisma.attendance.findMany({
    where: { employeeId, OR: [{ clockOut: null }, { clockIn: { gte: today } }] },
    include: { pauses: { orderBy: { pauseStart: "asc" } } },
    orderBy: { clockIn: "asc" },
  });
  const open = rows.find((r) => !r.clockOut) ?? null;
  const doneTodayMinutes = rows
    .filter((r) => r.clockOut)
    .reduce((s, r) => s + workedMinutes(r.clockIn, r.clockOut!, r.pauses), 0);
  const openPause = open?.pauses.find((p) => !p.pauseEnd) ?? null;
  return {
    state: !open ? "none" : openPause ? "paused" : "working",
    clockIn: open?.clockIn.toISOString() ?? null,
    pauseStart: openPause?.pauseStart.toISOString() ?? null,
    doneTodayMinutes,
    openMinutes: open ? workedMinutes(open.clockIn, now, open.pauses) : 0,
    pauses: open?.pauses.map((p) => ({ start: p.pauseStart.toISOString(), end: p.pauseEnd?.toISOString() ?? null })) ?? [],
  };
}

/** Topbar uchun: foydalanuvchi xodim bo'lmasa - null (tugma ko'rinmaydi) */
export async function getMyAttendance(userId: string): Promise<MyAttendance | null> {
  const emp = await findEmployee(userId);
  if (!emp || emp.counterparty.status === "inactive") return null;
  await closeStale(emp.counterpartyId, emp.workSchedule);
  return readState(emp.counterpartyId);
}

export async function applyAttendanceAction(userId: string, action: AttendanceAction): Promise<MyAttendance> {
  const emp = await findEmployee(userId);
  if (!emp) throw new ApiError("Akkauntingiz xodimga bog'lanmagan", 404, "NOT_EMPLOYEE");
  if (emp.counterparty.status === "inactive") throw new ApiError("Xodim ishdan bo'shatilgan", 403, "INACTIVE");
  const employeeId = emp.counterpartyId;
  await closeStale(employeeId, emp.workSchedule);

  const now = new Date();
  const open = await prisma.attendance.findFirst({
    where: { employeeId, clockOut: null },
    include: { pauses: true },
    orderBy: { clockIn: "desc" },
  });
  const openPause = open?.pauses.find((p) => !p.pauseEnd) ?? null;

  switch (action) {
    case "in":
      if (open) throw new ApiError("Siz allaqachon ishdasiz", 409, "ALREADY_IN");
      await prisma.attendance.create({
        data: { employeeId, clockIn: now, date: new Date(`${tashkentToday()}T00:00:00.000Z`) },
      });
      break;
    case "pause":
      if (!open) throw new ApiError("Avval \"Ishga keldim\" ni bosing", 409, "NOT_IN");
      if (openPause) throw new ApiError("Tanaffus allaqachon boshlangan", 409, "ALREADY_PAUSED");
      await prisma.attendancePause.create({ data: { attendanceId: open.id, pauseStart: now } });
      break;
    case "resume":
      if (!openPause) throw new ApiError("Tanaffus boshlanmagan", 409, "NOT_PAUSED");
      await prisma.attendancePause.update({
        where: { id: openPause.id },
        data: { pauseEnd: now, durationMinutes: Math.max(0, Math.round((now.getTime() - openPause.pauseStart.getTime()) / 60_000)) },
      });
      break;
    case "out": {
      if (!open) throw new ApiError("Siz hali ishga kelmagansiz", 409, "NOT_IN");
      const minutes = workedMinutes(open.clockIn, now, open.pauses);
      await prisma.$transaction([
        ...(openPause
          ? [
              prisma.attendancePause.update({
                where: { id: openPause.id },
                data: { pauseEnd: now, durationMinutes: Math.max(0, Math.round((now.getTime() - openPause.pauseStart.getTime()) / 60_000)) },
              }),
            ]
          : []),
        prisma.attendance.update({
          where: { id: open.id },
          data: { clockOut: now, totalHours: Math.round((minutes / 60) * 100) / 100 },
        }),
      ]);
      break;
    }
  }
  return readState(employeeId);
}

// ── Rahbar tuzatishi: davomat yozuvini qo'shish / o'zgartirish / o'chirish ──
// Xodim o'zi belgilamagan yoki noto'g'ri belgilagan kunni rahbar to'g'rilaydi.
// Har bir o'zgarish sababi bilan jurnalga yoziladi; ishlagan soat
// tanaffuslarni hisobga olib qayta hisoblanadi.

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Vaqt SS:DD ko'rinishida");

export const attendanceAdminBody = z.object({
  employeeId: z.string().min(1),
  /** Kelgan kun, Toshkent: YYYY-MM-DD */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Sana YYYY-MM-DD ko'rinishida"),
  clockIn: hhmm,
  /** Bo'sh - hali ishda */
  clockOut: hhmm.nullable().optional(),
  reason: z.string().trim().max(300).optional(),
});
export const attendanceAdminPatch = attendanceAdminBody.partial();

function totalHoursOf(clockIn: Date, clockOut: Date | null, pauses: { pauseStart: Date; pauseEnd: Date | null }[]) {
  return clockOut ? Math.round((workedMinutes(clockIn, clockOut, pauses) / 60) * 100) / 100 : null;
}

function times(date: string, clockIn: string, clockOut: string | null | undefined) {
  if (date > tashkentToday()) throw new ApiError("Kelajak sanasiga davomat yozib bo'lmaydi", 422, "FUTURE_DATE");
  const inAt = tashkentDateTime(date, clockIn);
  const outAt = clockOut ? tashkentDateTime(date, clockOut) : null;
  if (outAt && outAt <= inAt) throw new ApiError("Ketish vaqti kelish vaqtidan keyin bo'lishi kerak", 422, "BAD_TIMES");
  return { inAt, outAt };
}

async function adminLog(actorId: string, action: "CREATE" | "UPDATE" | "DELETE", text: string, reason?: string) {
  await prisma.log.create({
    data: { userId: actorId, screen: "/xodimlar/davomat", action, description: reason ? `${text} (sabab: ${reason})` : text },
  });
}

export async function createAttendance(body: z.infer<typeof attendanceAdminBody>, actor: SessionUser) {
  const emp = await prisma.employee.findUnique({
    where: { counterpartyId: body.employeeId },
    select: { counterpartyId: true, counterparty: { select: { name: true, deletedAt: true } } },
  });
  if (!emp || emp.counterparty.deletedAt) throw new ApiError("Xodim topilmadi", 404);
  const { inAt, outAt } = times(body.date, body.clockIn, body.clockOut);
  if (!outAt) {
    const open = await prisma.attendance.findFirst({ where: { employeeId: emp.counterpartyId, clockOut: null } });
    if (open) throw new ApiError("Bu xodimda hali yopilmagan yozuv bor - avval uni tugating", 409, "OPEN_EXISTS");
  }
  const created = await prisma.attendance.create({
    data: {
      employeeId: emp.counterpartyId,
      clockIn: inAt,
      clockOut: outAt,
      totalHours: totalHoursOf(inAt, outAt, []),
      date: new Date(`${body.date}T00:00:00.000Z`),
    },
  });
  await adminLog(actor.id, "CREATE", `Davomat qo'shildi: ${emp.counterparty.name}, ${body.date} ${body.clockIn}${body.clockOut ? `-${body.clockOut}` : ""}`, body.reason);
  return created;
}

export async function updateAttendance(id: string, body: z.infer<typeof attendanceAdminPatch>, actor: SessionUser) {
  const cur = await prisma.attendance.findUnique({
    where: { id },
    include: { pauses: true, employee: { select: { counterparty: { select: { name: true } } } } },
  });
  if (!cur) throw new ApiError("Davomat yozuvi topilmadi", 404);
  const was = tashkentClock(cur.clockIn);
  const date = body.date ?? was.date;
  const clockIn = body.clockIn ?? was.time;
  const clockOut = body.clockOut === undefined ? (cur.clockOut ? tashkentClock(cur.clockOut).time : null) : body.clockOut;
  const { inAt, outAt } = times(date, clockIn, clockOut);
  const updated = await prisma.$transaction(async (tx) => {
    return tx.attendance.update({
      where: { id },
      data: {
        clockIn: inAt,
        clockOut: outAt,
        totalHours: totalHoursOf(inAt, outAt, cur.pauses),
        date: new Date(`${date}T00:00:00.000Z`),
      },
    });
  });
  await adminLog(actor.id, "UPDATE", `Davomat to'g'irlandi: ${cur.employee.counterparty.name}, ${date} ${clockIn}${clockOut ? `-${clockOut}` : ""}`, body.reason);
  return updated;
}

export async function deleteAttendance(id: string, actor: SessionUser, reason?: string) {
  const cur = await prisma.attendance.findUnique({
    where: { id },
    include: { employee: { select: { counterparty: { select: { name: true } } } } },
  });
  if (!cur) throw new ApiError("Davomat yozuvi topilmadi", 404);
  await prisma.attendance.delete({ where: { id } });
  const c = tashkentClock(cur.clockIn);
  await adminLog(actor.id, "DELETE", `Davomat o'chirildi: ${cur.employee.counterparty.name}, ${c.date} ${c.time}`, reason);
}
