// Davomat: xodim saytdagi tugma orqali "Ishga keldim", "Tanaffus",
// "Davom etish", "Ketdim" ni belgilaydi. Foydalanuvchi xodimga
// Employee.userId orqali bog'langan bo'lishi kerak.
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/api";
import { tashkentToday } from "@/lib/finance-core";
import { autoCloseAt, parseWorkSchedule, workedMinutes } from "@/lib/staff-core";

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
