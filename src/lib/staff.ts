// Tizim akkauntlari (login) va xodim profili: server qismi.
// Qoidalar:
//  1. Parolni rahbar o'ylab topmaydi - server vaqtinchalik parol beradi va
//     uni javobda BIR MARTA qaytaradi; xodim birinchi kirishda almashtiradi.
//  2. Bloklash va parolni tiklash xodimning barcha sessiyalarini darhol yopadi.
//  3. O'zini bloklab yoki o'z boshqaruv huquqini olib tashlab bo'lmaydi.
import { randomInt } from "node:crypto";
import { z } from "zod";
import type { Currency, Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { unlinkIfPhoneChanged } from "@/lib/bot/identity";
import { ApiError } from "@/lib/api";
import { defaultPermissionsForRole, hashPassword, revokeUserSessions, type SessionUser } from "@/lib/auth";
import { generateTemporaryPassword, isWorkDayValid, normalizeTelegram, sortWorkSchedule } from "@/lib/staff-core";
import { canonicalRole, isFullAccess } from "@/lib/permissions-core";
import { applyPaymentChange, ensureSystemCategory, latestUsdRate } from "@/lib/finance";
import { round2, tashkentDateTime, tashkentToday, toTashkentParts, txTypeFor, usdAmountFor } from "@/lib/finance-core";

export const ALL_ROLES: Role[] = [
  "SUPER_ADMIN", "ADMIN", "MANAGER", "USER", "RAHBAR", "SOTUVCHI", "SEX_MUDIRI",
  "OMBORCHI", "BUXGALTER", "TAMINOTCHI", "MIJOZ", "HAYDOVCHI", "SELLER", "WAREHOUSE", "ACCOUNTANT",
];

/** Yangi akkauntda tanlanadigan rollar (eskilari ro'yxatda ko'rsatilmaydi) */
export const ASSIGNABLE_ROLES: Role[] = ["RAHBAR", "SOTUVCHI", "SEX_MUDIRI", "OMBORCHI", "BUXGALTER", "TAMINOTCHI", "MIJOZ", "HAYDOVCHI", "USER"];

const role = z.enum(ALL_ROLES as [Role, ...Role[]]);
export const usernameSchema = z
  .string()
  .trim()
  .min(3, "Login kamida 3 belgi")
  .max(32)
  .regex(/^[a-zA-Z0-9._-]+$/, "Login faqat lotin harfi, raqam va . _ - belgilaridan");

export const accountCreateBody = z.object({
  username: usernameSchema,
  name: z.string().trim().min(1, "Ismi kerak").max(200),
  role,
  isActive: z.boolean().default(true),
  /** Xodim profilidan ochilganda - akkaunt shu xodimga bog'lanadi */
  employeeId: z.string().min(1).optional(),
});

export const accountPatchBody = z.object({
  username: usernameSchema.optional(),
  name: z.string().trim().min(1).max(200).optional(),
  role: role.optional(),
  isActive: z.boolean().optional(),
});

function tempPassword() {
  return generateTemporaryPassword((max) => randomInt(max));
}

/**
 * Rahbar akkauntini (va Rahbar rolini berishni) faqat rahbar boshqaradi:
 * aks holda sozlamaga kirgan admin o'zini rahbar qilib olishi yoki
 * rahbarni bloklashi mumkin bo'lardi.
 */
export function assertOwnerGuard(actor: SessionUser, ...roles: (Role | null | undefined)[]) {
  if (isFullAccess(actor.permissions)) return;
  if (roles.some((r) => r && canonicalRole(r) === "RAHBAR")) {
    throw new ApiError("Rahbar akkauntini faqat rahbar o'zgartira oladi", 403, "OWNER_ONLY");
  }
}

function canManageWith(perms: string[]) {
  return perms.includes("*") || perms.includes("settings.write") || perms.includes("settings.*");
}

async function log(actorId: string, action: "CREATE" | "UPDATE" | "DELETE", description: string, screen = "/xodimlar") {
  await prisma.log.create({ data: { userId: actorId, screen, action, description } });
}

export async function createAccount(body: z.infer<typeof accountCreateBody>, actor: SessionUser) {
  const taken = await prisma.user.findUnique({ where: { username: body.username } });
  if (taken) throw new ApiError("Bu login band - boshqasini tanlang", 409, "USERNAME_TAKEN");
  if (body.employeeId) {
    const emp = await prisma.employee.findUnique({ where: { counterpartyId: body.employeeId } });
    if (!emp) throw new ApiError("Xodim topilmadi", 404);
    if (emp.userId) throw new ApiError("Bu xodimning akkaunti allaqachon bor", 409, "ACCOUNT_EXISTS");
  }
  assertOwnerGuard(actor, body.role);
  const temporaryPassword = tempPassword();
  const user = await prisma.user.create({
    data: {
      username: body.username,
      name: body.name,
      role: body.role,
      isActive: body.isActive,
      password: await hashPassword(temporaryPassword),
      mustChangePassword: true,
    },
  });
  if (body.employeeId) {
    await prisma.employee.update({ where: { counterpartyId: body.employeeId }, data: { userId: user.id } });
  }
  await log(actor.id, "CREATE", `Akkaunt yaratildi: ${user.username}`);
  return { user: { id: user.id, username: user.username, name: user.name, role: user.role }, temporaryPassword };
}

export async function updateAccount(id: string, body: z.infer<typeof accountPatchBody>, actor: SessionUser) {
  const current = await prisma.user.findUnique({ where: { id }, include: { customRole: true } });
  if (!current) throw new ApiError("Foydalanuvchi topilmadi", 404);
  assertOwnerGuard(actor, current.role, body.role);
  if (id === actor.id) {
    if (body.isActive === false) throw new ApiError("O'zingizni bloklay olmaysiz", 422, "SELF_LOCKOUT");
    if (body.role && body.role !== current.role && !current.customRole && !canManageWith(defaultPermissionsForRole(body.role))) {
      throw new ApiError("O'zingizdan boshqaruv huquqini olib tashlay olmaysiz", 422, "SELF_LOCKOUT");
    }
  }
  if (body.username && body.username !== current.username) {
    const taken = await prisma.user.findUnique({ where: { username: body.username } });
    if (taken) throw new ApiError("Bu login band - boshqasini tanlang", 409, "USERNAME_TAKEN");
  }
  const user = await prisma.user.update({
    where: { id },
    data: { username: body.username, name: body.name, role: body.role, isActive: body.isActive },
  });
  // Bloklansa - ochiq sessiyalari darhol yopiladi
  if (body.isActive === false && current.isActive) await revokeUserSessions(id);
  await log(actor.id, "UPDATE", `Akkaunt: ${user.username}${body.isActive === false ? " (bloklandi)" : ""}`);
  return { id: user.id, username: user.username, name: user.name, role: user.role, isActive: user.isActive };
}

/** Parolni tiklash: yangi vaqtinchalik parol, majburiy almashtirish, barcha sessiyalar yopiladi */
export async function resetPassword(id: string, actor: SessionUser) {
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) throw new ApiError("Foydalanuvchi topilmadi", 404);
  assertOwnerGuard(actor, user.role);
  const temporaryPassword = tempPassword();
  await prisma.user.update({
    where: { id },
    data: { password: await hashPassword(temporaryPassword), mustChangePassword: true },
  });
  await revokeUserSessions(id);
  await log(actor.id, "UPDATE", `Parol tiklandi: ${user.username}`);
  return { temporaryPassword, name: user.name, username: user.username };
}

// ── Xodim profili ──────────────────────────────────────────────

const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Sana YYYY-MM-DD");
const nullableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional();

export const workDayBody = z
  .object({
    weekday: z.number().int().min(1).max(7),
    startsAt: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Vaqt SS:DD"),
    endsAt: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Vaqt SS:DD"),
  })
  .refine(isWorkDayValid, { message: "Ish boshlanishi va tugashi bir xil bo'lmasin" });

export const employeePatchBody = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  phone: nullableText(30),
  phone2: nullableText(30),
  email: z
    .string()
    .trim()
    .max(200)
    .transform((v) => (v === "" ? null : v))
    .pipe(z.string().email("Email noto'g'ri yozilgan").nullable())
    .nullable()
    .optional(),
  telegram: z.string().max(80).nullable().optional(),
  address: nullableText(300),
  notes: nullableText(2000),
  position: nullableText(100),
  carNumber: nullableText(20),
  baseSalary: z.number().min(0).max(1e12).optional(),
  salaryCurrency: z.enum(["UZS", "USD", "EUR", "RUB"]).optional(),
  salaryType: z.enum(["FIXED", "KPI", "MIXED"]).optional(),
  kpiPercentage: z.number().min(0).max(100).optional(),
  startDate: dateOnly.nullable().optional(),
  birthDate: dateOnly.nullable().optional(),
  workSchedule: z
    .array(workDayBody)
    .max(7)
    .refine((d) => new Set(d.map((x) => x.weekday)).size === d.length, "Bir kun ikki marta yozilgan")
    .optional(),
});

const toDate = (v: string | null | undefined) => (v === undefined ? undefined : v === null ? null : new Date(`${v}T00:00:00.000Z`));

export async function updateEmployee(id: string, body: z.infer<typeof employeePatchBody>, actor: SessionUser) {
  const emp = await prisma.employee.findUnique({ where: { counterpartyId: id }, include: { counterparty: true } });
  if (!emp || emp.counterparty.deletedAt) throw new ApiError("Xodim topilmadi", 404);
  let telegram: string | null | undefined;
  if (body.telegram !== undefined) {
    const t = normalizeTelegram(body.telegram);
    if (t === false) throw new ApiError("Telegram username noto'g'ri (5-32 belgi: a-z, 0-9, _)", 422, "TELEGRAM");
    telegram = t;
    // Bitta faol xodimda bo'lishi kerak - aks holda xabar noto'g'ri odamga boradi
    if (t && t.toLowerCase() !== (emp.counterparty.telegram ?? "").toLowerCase()) {
      const holder = await prisma.counterparty.findFirst({
        where: { id: { not: id }, deletedAt: null, status: "active", telegram: { equals: t, mode: "insensitive" } },
        select: { name: true },
      });
      if (holder) throw new ApiError(`Bu Telegram username "${holder.name}" da yozilgan`, 409, "TELEGRAM_TAKEN");
    }
  }
  await prisma.$transaction([
    prisma.counterparty.update({
      where: { id },
      data: {
        name: body.name,
        phone: body.phone,
        phone2: body.phone2,
        email: body.email,
        telegram,
        address: body.address,
        notes: body.notes,
      },
    }),
    prisma.employee.update({
      where: { counterpartyId: id },
      data: {
        position: body.position,
        carNumber: body.carNumber,
        baseSalary: body.baseSalary,
        salaryCurrency: body.salaryCurrency,
        salaryType: body.salaryType,
        kpiPercentage: body.kpiPercentage,
        startDate: toDate(body.startDate),
        birthDate: toDate(body.birthDate),
        workSchedule: body.workSchedule ? (sortWorkSchedule(body.workSchedule) as unknown as Prisma.InputJsonValue) : undefined,
      },
    }),
  ]);
  // Telefon almashdi: eski raqam egasining botdagi kirishi yopiladi
  if (body.phone !== undefined || body.phone2 !== undefined) {
    const { phone, phone2 } = emp.counterparty;
    await unlinkIfPhoneChanged(emp.counterparty, {
      phone: body.phone === undefined ? phone : (body.phone ?? null),
      phone2: body.phone2 === undefined ? phone2 : (body.phone2 ?? null),
    });
  }
  // Ism o'zgarsa - bog'langan akkauntdagi ism ham
  if (body.name && emp.userId) await prisma.user.update({ where: { id: emp.userId }, data: { name: body.name } });
  await log(actor.id, "UPDATE", `Xodim: ${body.name ?? emp.counterparty.name}`);
}

/**
 * Ishdan bo'shatish / qaytarish. Bo'shatilganda akkaunti bloklanadi va
 * sessiyalari yopiladi; tarix (oylik, davomat, buyurtmalar) qoladi.
 */
export async function setEmployeeActive(id: string, active: boolean, actor: SessionUser) {
  const emp = await prisma.employee.findUnique({ where: { counterpartyId: id }, include: { counterparty: true, user: { select: { role: true } } } });
  if (!emp || emp.counterparty.deletedAt) throw new ApiError("Xodim topilmadi", 404);
  if (!active) assertOwnerGuard(actor, emp.user?.role);
  if (!active && emp.userId === actor.id) throw new ApiError("O'zingizni ishdan bo'shata olmaysiz", 422, "SELF_LOCKOUT");
  await prisma.counterparty.update({ where: { id }, data: { status: active ? "active" : "inactive" } });
  if (!active && emp.userId) {
    await prisma.user.update({ where: { id: emp.userId }, data: { isActive: false } });
    await revokeUserSessions(emp.userId);
  }
  await log(actor.id, "UPDATE", `${emp.counterparty.name}: ${active ? "ishga qaytarildi" : "ishdan bo'shatildi"}`);
}

/** Mavjud akkauntni xodimga bog'lash yoki uzish */
export async function linkAccount(id: string, userId: string | null, actor: SessionUser) {
  const emp = await prisma.employee.findUnique({ where: { counterpartyId: id }, include: { counterparty: true } });
  if (!emp) throw new ApiError("Xodim topilmadi", 404);
  if (userId) {
    const other = await prisma.employee.findFirst({ where: { userId, counterpartyId: { not: id } }, include: { counterparty: true } });
    if (other) throw new ApiError(`Bu akkaunt "${other.counterparty.name}" ga bog'langan`, 409, "ACCOUNT_LINKED");
    const u = await prisma.user.findUnique({ where: { id: userId } });
    if (!u) throw new ApiError("Akkaunt topilmadi", 404);
  }
  await prisma.employee.update({ where: { counterpartyId: id }, data: { userId } });
  await log(actor.id, "UPDATE", `${emp.counterparty.name}: akkaunt ${userId ? "bog'landi" : "uzildi"}`);
}

// ── Xodim yaratish / o'chirish ─────────────────────────────────

export const employeeCreateBody = z.object({
  name: z.string().trim().min(1, "Ismi kerak").max(200),
  phone: nullableText(30),
  position: nullableText(100),
  carNumber: nullableText(20),
  baseSalary: z.number().min(0).max(1e12).optional(),
  salaryCurrency: z.enum(["UZS", "USD", "EUR", "RUB"]).optional(),
  startDate: dateOnly.nullable().optional(),
});

/** Kontragent (turi: xodim) + xodim profili - bitta tranzaksiyada */
export async function createEmployee(body: z.infer<typeof employeeCreateBody>, actor: SessionUser) {
  const party = await prisma.counterparty.create({
    data: {
      type: "EMPLOYEE",
      name: body.name,
      phone: body.phone ?? null,
      employee: {
        create: {
          position: body.position ?? null,
          carNumber: body.carNumber ?? null,
          baseSalary: body.baseSalary ?? 0,
          salaryCurrency: body.salaryCurrency ?? "UZS",
          startDate: toDate(body.startDate) ?? null,
        },
      },
    },
  });
  await log(actor.id, "CREATE", `Xodim qo'shildi: ${party.name}`);
  return party;
}

/**
 * Xodimni o'chirish - faqat xatoga qo'shilgan (hech qanday tarixi yo'q)
 * yozuv uchun: oylik, davomat, buyurtma, to'lov yoki akkaunt bo'lsa -
 * "Ishdan bo'shatish" kerak (tarix saqlanadi). Yozuv yashiriladi (deletedAt).
 */
export async function deleteEmployee(id: string, actor: SessionUser) {
  const emp = await prisma.employee.findUnique({ where: { counterpartyId: id }, include: { counterparty: true } });
  if (!emp || emp.counterparty.deletedAt) throw new ApiError("Xodim topilmadi", 404);
  if (emp.userId === actor.id) throw new ApiError("O'zingizni o'chira olmaysiz", 422, "SELF_LOCKOUT");
  const [payroll, attendance, orders, payments] = await Promise.all([
    prisma.payrollAccrual.count({ where: { employeeId: id } }),
    prisma.attendance.count({ where: { employeeId: id } }),
    prisma.order.count({ where: { OR: [{ sellerEmployeeId: id }, { assignedEmployeeId: id }, { deliveryPaidToId: id }] } }),
    prisma.payment.count({ where: { counterpartyId: id, deletedAt: null } }),
  ]);
  const why: string[] = [];
  if (emp.userId) why.push("tizim akkaunti bog'langan");
  if (payroll) why.push(`${payroll} ta oylik yozuvi`);
  if (attendance) why.push(`${attendance} ta davomat yozuvi`);
  if (orders) why.push(`${orders} ta buyurtma`);
  if (payments) why.push(`${payments} ta moliya operatsiyasi`);
  if (why.length) {
    throw new ApiError(`O'chirib bo'lmaydi: ${why.join(", ")}. Tarix saqlanishi uchun "Ishdan bo'shatish"ni bosing.`, 409, "HAS_HISTORY");
  }
  await prisma.counterparty.update({ where: { id }, data: { deletedAt: new Date() } });
  await log(actor.id, "DELETE", `Xodim o'chirildi: ${emp.counterparty.name}`);
}

// ── Oylik to'lovlari ───────────────────────────────────────────
// Har bir to'lov - bitta PayrollAccrual qatori va unga `sourceId` orqali
// bog'langan moliya operatsiyasi (Payment, sourceType PAYROLL). Pul harakati
// (hisob balansi) faqat moliya yordamchisi `applyPaymentChange` orqali,
// o'chirish - moliya korzinasiga (tiklash mumkin) o'tkazish orqali.

export const PAYROLL_CATEGORY = "Oyliklar";

export const payrollBody = z.object({
  employeeId: z.string().min(1),
  accountId: z.string().min(1),
  amount: z.number().positive().max(1e12),
  period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Oy YYYY-MM ko'rinishida bo'lishi kerak"),
  /** To'lov sanasi (YYYY-MM-DD); bo'sh - hozir */
  date: dateOnly.nullable().optional(),
  note: z.string().trim().max(300).optional(),
});
export type PayrollBody = z.infer<typeof payrollBody>;

function payrollMoment(date: string | null | undefined): Date {
  const today = tashkentToday();
  if (!date || date === today) return new Date();
  if (date > today) throw new ApiError("To'lov sanasi kelajakda bo'lishi mumkin emas", 422, "FUTURE_DATE");
  return tashkentDateTime(date, "12:00");
}

function currencyWarning(accountCurrency: string, salaryCurrency: string): string | undefined {
  return accountCurrency === salaryCurrency
    ? undefined
    : `Diqqat: hisob valyutasi (${accountCurrency}) xodim oyligi valyutasidan (${salaryCurrency}) farq qiladi - to'lov ${accountCurrency}da yozildi.`;
}

type PayrollTx = Prisma.TransactionClient;

/** Oylik yozuviga bog'langan, o'chirilmagan operatsiya (eski yozuvlar uchun - xodim+summa bo'yicha moslash) */
export async function findPayrollPayment(tx: PayrollTx, accrual: { id: string; employeeId: string; amount: number }) {
  const linked = await tx.payment.findFirst({ where: { sourceType: "PAYROLL", sourceId: accrual.id, deletedAt: null, purgedAt: null } });
  if (linked) return linked;
  const orphan = await tx.payment.findFirst({
    where: { sourceType: "PAYROLL", sourceId: null, counterpartyId: accrual.employeeId, amount: accrual.amount, deletedAt: null, purgedAt: null },
  });
  if (orphan) await tx.payment.update({ where: { id: orphan.id }, data: { sourceId: accrual.id } });
  return orphan;
}

async function loadPayee(employeeId: string) {
  const employee = await prisma.employee.findUnique({
    where: { counterpartyId: employeeId },
    include: { counterparty: { select: { name: true, status: true, deletedAt: true } } },
  });
  if (!employee || employee.counterparty.deletedAt) throw new ApiError("Xodim topilmadi", 404);
  return employee;
}

async function loadAccount(accountId: string) {
  const account = await prisma.account.findUnique({ where: { id: accountId } });
  if (!account) throw new ApiError("Hisob topilmadi", 404);
  if (!account.isActive) throw new ApiError("Arxivdagi hisobdan to'lab bo'lmaydi", 409, "ACCOUNT_ARCHIVED");
  return account;
}

export async function createPayroll(body: PayrollBody, actor: SessionUser) {
  const employee = await loadPayee(body.employeeId);
  if (employee.counterparty.status === "inactive") {
    throw new ApiError("Ishdan ketgan xodimga oylik to'lab bo'lmaydi - avval uni ishga qaytaring", 409, "EMPLOYEE_INACTIVE");
  }
  const account = await loadAccount(body.accountId);
  const when = payrollMoment(body.date);
  const rate = account.currency === "USD" ? null : await latestUsdRate(account.currency);
  const note = body.note?.trim() || undefined;

  const accrual = await prisma.$transaction(async (tx) => {
    const cat = await ensureSystemCategory(tx, PAYROLL_CATEGORY, "expense");
    const payment = await tx.payment.create({
      data: {
        date: when,
        type: txTypeFor(account.type, "OUT"),
        paymentMethod: account.type === "CASH" ? "CASH" : "BANK",
        accountId: account.id,
        amount: round2(body.amount),
        currency: account.currency,
        exchangeRateSnapshot: rate,
        usdAmount: usdAmountFor(body.amount, account.currency, rate),
        counterpartyId: employee.counterpartyId,
        counterpartyNameSnapshot: employee.counterparty.name,
        categoryId: cat.id,
        description: note || `Oylik - ${body.period}`,
        sourceType: "PAYROLL",
        createdById: actor.id,
      },
    });
    // Hisobda mablag' yetmasa - 422 INSUFFICIENT_FUNDS, hammasi bekor bo'ladi
    await applyPaymentChange(tx, null, payment);
    const created = await tx.payrollAccrual.create({
      data: { employeeId: employee.counterpartyId, period: body.period, amount: round2(body.amount), currency: account.currency, note },
    });
    await tx.payment.update({ where: { id: payment.id }, data: { sourceId: created.id } });
    return created;
  });
  await log(actor.id, "CREATE", `Oylik to'landi: ${employee.counterparty.name} - ${body.amount} ${account.currency} (${body.period})`, "/xodimlar/oylik");
  return { accrual, warning: currencyWarning(account.currency, employee.salaryCurrency) };
}

export const payrollUpdateBody = payrollBody.partial({ accountId: true });

export async function updatePayroll(id: string, body: z.infer<typeof payrollUpdateBody>, actor: SessionUser) {
  const accrual = await prisma.payrollAccrual.findUnique({ where: { id } });
  if (!accrual) throw new ApiError("Yozuv topilmadi", 404);
  const employee = await loadPayee(body.employeeId);
  const chosen = body.accountId ? await loadAccount(body.accountId) : null;
  const note = body.note?.trim() || undefined;

  const result = await prisma.$transaction(async (tx) => {
    const before = await findPayrollPayment(tx, accrual);
    // Bog'liq operatsiya topilsa - u ham, hisob balansi ham yangilanadi.
    // Topilmasa (eski/qo'lda yozuv) - faqat yozuvning o'zi to'g'irlanadi.
    let currency = accrual.currency as string;
    if (before) {
      const account = chosen ?? (before.accountId ? await tx.account.findUnique({ where: { id: before.accountId } }) : null);
      if (!account) throw new ApiError("Hisobni tanlang", 422, "ACCOUNT_REQUIRED");
      const rate = account.currency === "USD" ? null : await latestUsdRate(account.currency);
      const after = await tx.payment.update({
        where: { id: before.id },
        data: {
          ...(body.date && body.date !== toTashkentParts(before.date).date ? { date: payrollMoment(body.date) } : {}),
          type: txTypeFor(account.type, "OUT"),
          paymentMethod: account.type === "CASH" ? "CASH" : "BANK",
          accountId: account.id,
          amount: round2(body.amount),
          currency: account.currency,
          exchangeRateSnapshot: rate,
          usdAmount: usdAmountFor(body.amount, account.currency, rate),
          counterpartyId: employee.counterpartyId,
          counterpartyNameSnapshot: employee.counterparty.name,
          description: note || `Oylik - ${body.period}`,
        },
      });
      await applyPaymentChange(tx, before, after);
      currency = account.currency;
    } else if (chosen) {
      currency = chosen.currency;
    }
    await tx.payrollAccrual.update({
      where: { id },
      data: { employeeId: employee.counterpartyId, period: body.period, amount: round2(body.amount), currency: currency as Currency, note: note ?? null },
    });
    return { hadPayment: !!before, currency };
  });
  await log(actor.id, "UPDATE", `Oylik to'g'irlandi: ${employee.counterparty.name} - ${body.amount} ${result.currency} (${body.period})`, "/xodimlar/oylik");
  const warning = result.hadPayment
    ? currencyWarning(result.currency, employee.salaryCurrency)
    : "Bu yozuv bog'liq tranzaksiyasiz edi - yozuv to'g'irlandi, lekin hech qanday hisob balansi o'zgartirilmadi.";
  return { warning };
}

/** O'chirish: moliya operatsiyasi korzinaga tushadi (pul hisobga qaytadi), oylik yozuvi olib tashlanadi */
export async function deletePayroll(id: string, actor: SessionUser) {
  const accrual = await prisma.payrollAccrual.findUnique({
    where: { id },
    include: { employee: { include: { counterparty: { select: { name: true } } } } },
  });
  if (!accrual) throw new ApiError("Yozuv topilmadi", 404);
  await prisma.$transaction(async (tx) => {
    const before = await findPayrollPayment(tx, accrual);
    if (before) {
      const after = await tx.payment.update({
        where: { id: before.id },
        data: {
          deletedAt: new Date(),
          deletedById: actor.id,
          deletedReason: `Oylik yozuvi o'chirildi: ${accrual.employee.counterparty.name} (${accrual.period})`,
        },
      });
      await applyPaymentChange(tx, before, after, { allowNegative: true });
    }
    await tx.payrollAccrual.delete({ where: { id } });
  });
  await log(
    actor.id,
    "DELETE",
    `Oylik yozuvi o'chirildi: ${accrual.employee.counterparty.name} - ${accrual.amount} ${accrual.currency} (${accrual.period}), operatsiya korzinaga o'tdi, pul hisobga qaytarildi`,
    "/xodimlar/oylik"
  );
}
