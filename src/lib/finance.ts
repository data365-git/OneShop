// Moliya operatsiyalarining bazaga tegadigan qismi: balansni yangilash,
// operatsiya yaratish (bo'lish, komissiya, fayl, takroriy), filtrlar va
// ekranga yuboriladigan ko'rinish.

import { z } from "zod";
import type { Payment, PaymentMethod, PaymentStatus, PaymentTxType, Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { ApiError } from "./api";
import {
  checkOrderPayment,
  diffCreditorEffects,
  diffEffects,
  directionOf,
  hasAtMostTwoDecimals,
  missingRate,
  nextRecurrenceDate,
  parseSeqQuery,
  paymentEffects,
  PERIODS,
  periodRange,
  receiptLabel,
  RECURRENCE_INTERVALS,
  round2,
  tashkentDateTime,
  tashkentDayEnd,
  tashkentDayStart,
  tashkentToday,
  toTashkentParts,
  transactionNumber,
  txTypeFor,
  usdAmountFor,
  validateSplit,
  type CreditorParty,
  type Direction,
  type EffectInput,
  type Period,
  type RecurrenceInterval,
} from "./finance-core";

export type Tx = Prisma.TransactionClient;

export const COMMISSION_CATEGORY_NAME = "Bank / to'lov komissiyasi";
export const ADJUSTMENT_CATEGORY_NAME = "Balansni to'g'rilash (Korrektirovka)";

/** Biriktiriladigan fayl: PDF, PNG, JPG - 5 MB gacha */
export const ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;
const ATTACHMENT_MIME: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
};

// ── Zod shakllari ───────────────────────────────────────────────

const money = z
  .number()
  .finite()
  .positive("Summa noldan katta bo'lishi kerak")
  .max(1_000_000_000_000, "Summa juda katta")
  .refine(hasAtMostTwoDecimals, "Ko'pi bilan ikki kasr");
const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Sana YYYY-MM-DD ko'rinishida bo'lishi kerak");
const timeOnly = z.string().regex(/^\d{2}:\d{2}$/, "Vaqt HH:MM ko'rinishida bo'lishi kerak");
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional();

export const paymentMethodSchema = z.enum(["CASH", "CARD", "BANK", "PAYME", "CLICK"]);
export const paymentStatusSchema = z.enum(["CONFIRMED", "PENDING", "CANCELLED"]);

export const createPaymentBody = z.object({
  kind: z.enum(["IN", "OUT", "TRANSFER"]),
  accountId: z.string().min(1),
  /** Ko'chirishda yoki qismlarsiz yozuvda */
  amount: money.optional(),
  /** Bo'lish: summa bir nechta kategoriyaga (har qism - alohida operatsiya) */
  parts: z
    .array(
      z.object({
        categoryId: z.string().min(1).nullable().optional(),
        subcategoryId: z.string().min(1).nullable().optional(),
        amount: money,
      })
    )
    .min(1)
    .max(10)
    .optional(),
  categoryId: z.string().min(1).nullable().optional(),
  subcategoryId: z.string().min(1).nullable().optional(),
  targetAccountId: z.string().min(1).optional(),
  /** Valyutalari har xil hisoblar orasida: qabul qiluvchiga tushadigan summa */
  targetAmount: money.optional(),
  counterpartyId: z.string().min(1).nullable().optional(),
  /** Ro'yxatda yo'q kontragent - matn */
  counterpartyName: optText(200),
  orderId: z.string().optional(),
  /** Buyurtma qolgan qarzidan ko'p to'lashni tasdiqlash */
  allowOverpay: z.boolean().optional(),
  description: z.string().trim().max(1000).optional(),
  date: dateOnly.optional(),
  time: timeOnly.optional(),
  paymentMethod: paymentMethodSchema.optional(),
  status: paymentStatusSchema.optional(),
  department: optText(60),
  project: optText(120),
  responsibleId: z.string().min(1).nullable().optional(),
  /** 1 USD necha hisob valyutasida */
  exchangeRate: z.number().finite().positive().max(1_000_000).nullable().optional(),
  /** Alohida chiqim bo'lib yoziladigan komissiya (hisob valyutasida) */
  commission: money.optional(),
  attachment: z
    .object({
      name: z.string().trim().min(1).max(200),
      data: z.string().min(4).max(Math.ceil(ATTACHMENT_MAX_BYTES / 3) * 4 + 200),
    })
    .optional(),
  recurrence: z
    .object({
      interval: z.enum(RECURRENCE_INTERVALS),
      /** past - to'lov bo'lgan; future - hali bo'lmagan (kutilmoqda, balansga ta'sir qilmaydi) */
      mode: z.enum(["past", "future"]),
      nextOn: dateOnly.optional(),
    })
    .optional(),
  /** "Takroriy to'lovlar" dan "To'landi" */
  recurringPaymentId: z.string().min(1).optional(),
  /** "Rejalangan to'lovlar" dan "To'landi": to'lov yaratilgach shu reja "to'langan" bo'ladi */
  plannedPaymentId: z.string().min(1).optional(),
});
export type CreatePaymentBody = z.infer<typeof createPaymentBody>;

export const patchPaymentBody = z.object({
  amount: money.optional(),
  accountId: z.string().min(1).optional(),
  targetAccountId: z.string().min(1).optional(),
  targetAmount: money.nullable().optional(),
  kind: z.enum(["IN", "OUT"]).optional(),
  categoryId: z.string().min(1).nullable().optional(),
  subcategoryId: z.string().min(1).nullable().optional(),
  counterpartyId: z.string().min(1).nullable().optional(),
  counterpartyName: optText(200),
  /** Buyurtmaga bog'lash / uzish (null) */
  orderId: z.string().min(1).nullable().optional(),
  allowOverpay: z.boolean().optional(),
  department: optText(60),
  project: optText(120),
  responsibleId: z.string().min(1).nullable().optional(),
  paymentMethod: paymentMethodSchema.optional(),
  status: paymentStatusSchema.optional(),
  date: dateOnly.optional(),
  time: timeOnly.optional(),
  description: z.string().trim().max(1000).optional(),
  exchangeRate: z.number().finite().positive().max(1_000_000).nullable().optional(),
});
export type PatchPaymentBody = z.infer<typeof patchPaymentBody>;

export const batchUpdateBody = z.object({
  ids: z.array(z.string().min(1)).min(1).max(500),
  updates: z
    .object({
      status: paymentStatusSchema.optional(),
      department: z.string().trim().min(1).max(60).optional(),
      accountId: z.string().min(1).optional(),
      categoryId: z.string().min(1).optional(),
      paymentMethod: paymentMethodSchema.optional(),
    })
    .refine((v) => Object.keys(v).length > 0, "Hech narsa o'zgartirilmadi"),
});

// Takroriy to'lovlar ro'yxatidagi yozuv
export const recurringBody = z.object({
  name: z.string().trim().min(1).max(120),
  amount: z.number().finite().positive(),
  currency: z.enum(["UZS", "USD", "EUR", "RUB"]).default("UZS"),
  accountId: z.string().min(1).nullable().optional(),
  categoryId: z.string().min(1).nullable().optional(),
  department: z.string().trim().max(60).nullable().optional(),
  counterpartyName: z.string().trim().max(200).nullable().optional(),
  interval: z.enum(RECURRENCE_INTERVALS).default("monthly"),
  nextDueOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  isActive: z.boolean().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

export const trashBody = z.object({ reason: z.string().trim().max(300).optional() });
export const batchTrashBody = z.object({
  ids: z.array(z.string().min(1)).min(1).max(500),
  reason: z.string().trim().max(300).optional(),
});

// ── Balans ──────────────────────────────────────────────────────

/** Balans va kreditor qarziga ta'sir qiladigan maydonlar */
export type PaymentEffectRow = Pick<Payment, keyof EffectInput | "counterpartyId" | "currency"> & { usdAmount?: number | null };

function effectInput(p: Pick<Payment, keyof EffectInput>): EffectInput {
  return {
    type: p.type,
    amount: p.amount,
    status: p.status,
    accountId: p.accountId,
    targetAccountId: p.targetAccountId,
    targetAmount: p.targetAmount,
    orderId: p.orderId,
    deletedAt: p.deletedAt,
    voidedAt: p.voidedAt,
  };
}

/**
 * Operatsiya o'zgarganda hisoblar balansini, buyurtmaning to'langan
 * summasini va (yetkazib beruvchi / qarz beruvchi bo'lsa) kontragentga
 * qarzimizni yangilaydi. Chiqim hisobni manfiyga tushirsa - xato (OneShop
 * qoidasi: "naqd kassada yo'q bo'lsa, olmadi"). Foydalanuvchiga aytiladigan
 * ogohlantirishlarni qaytaradi (masalan qarz valyutasi mos emas).
 */
export async function applyPaymentChange(
  tx: Tx,
  before: PaymentEffectRow | null,
  after: PaymentEffectRow | null,
  opts: { allowNegative?: boolean } = {}
): Promise<{ warnings: string[] }> {
  const diff = diffEffects(before && effectInput(before), after && effectInput(after));
  for (const [accountId, delta] of Object.entries(diff.accounts)) {
    const acc = await tx.account.update({
      where: { id: accountId },
      data: { balanceCache: { increment: delta } },
      select: { name: true, balanceCache: true, currency: true },
    });
    if (delta < 0 && !opts.allowNegative && acc.balanceCache < -0.001) {
      const had = round2(acc.balanceCache - delta);
      throw new ApiError(
        `${acc.name}da yetarli mablag' yo'q - mavjud: ${had.toLocaleString("ru-RU")} ${acc.currency}`,
        422,
        "INSUFFICIENT_FUNDS"
      );
    }
  }
  for (const [orderId, delta] of Object.entries(diff.orders)) {
    await tx.order.update({ where: { id: orderId }, data: { paidAmount: { increment: delta } } });
  }

  // Kreditorlar: kontragentga qarzimiz (faqat SUPPLIER / LENDER / OTHER)
  const warnings: string[] = [];
  const cpIds = [...new Set([before?.counterpartyId, after?.counterpartyId].filter((v): v is string => !!v))];
  if (cpIds.length > 0) {
    const cps = await tx.counterparty.findMany({
      where: { id: { in: cpIds } },
      select: { id: true, name: true, type: true, balanceCurrency: true },
    });
    const parties: Record<string, CreditorParty> = {};
    const names: Record<string, string> = {};
    for (const c of cps) {
      parties[c.id] = {
        type: c.type,
        balanceCurrency: c.balanceCurrency,
        usdRate: c.balanceCurrency === "USD" ? null : await latestUsdRate(c.balanceCurrency),
      };
      names[c.id] = c.name;
    }
    const eff = diffCreditorEffects(before, after, parties, names);
    for (const [id, delta] of Object.entries(eff.deltas)) {
      await tx.counterparty.update({ where: { id }, data: { balanceValue: { increment: delta } } });
    }
    warnings.push(...eff.warnings);
  }
  return { warnings };
}

export async function ensureSystemCategory(tx: Tx, name: string, type: "income" | "expense") {
  return tx.transactionCategory.upsert({
    where: { name },
    update: { isSystem: true },
    create: { name, type, isSystem: true },
  });
}

/** Hisob valyutasining oxirgi kursi (1 USD = ?). Hozircha faqat so'm uchun saqlanadi */
export async function latestUsdRate(currency: string): Promise<number | null> {
  if (currency === "USD") return null;
  const fx = await prisma.fxRate.findFirst({
    where: { base: "USD", quote: currency as "UZS" | "EUR" | "RUB" },
    orderBy: { effectiveAt: "desc" },
  });
  if (fx) return fx.rate;
  if (currency === "UZS") {
    const s = await prisma.setting.findUnique({ where: { key: "exchange_rate_usd" } });
    const rate = (s?.value as { rate?: number } | null)?.rate;
    return typeof rate === "number" && rate > 0 ? rate : null;
  }
  return null;
}

// ── Fayl ────────────────────────────────────────────────────────

export function decodeAttachment(att: { name: string; data: string }): {
  name: string;
  mime: string;
  size: number;
  data: Uint8Array<ArrayBuffer>;
} {
  const ext = att.name.split(".").pop()?.toLowerCase() ?? "";
  const mime = ATTACHMENT_MIME[ext];
  if (!mime) throw new ApiError("Faqat PDF, PNG yoki JPG fayl biriktirish mumkin", 422, "ATTACHMENT_INVALID");
  const raw = att.data.includes(",") ? att.data.slice(att.data.indexOf(",") + 1) : att.data;
  const buf = Buffer.from(raw, "base64");
  const data = new Uint8Array(new ArrayBuffer(buf.length));
  data.set(buf);
  if (data.length === 0 || data.length > ATTACHMENT_MAX_BYTES) {
    throw new ApiError("Fayl hajmi 5 MB dan oshmasligi kerak", 422, "ATTACHMENT_INVALID");
  }
  // Fayl ichidagi belgi kengaytmaga mos kelishi kerak
  const head = buf.subarray(0, 8);
  const ok =
    (mime === "application/pdf" && head.subarray(0, 4).toString("latin1") === "%PDF") ||
    (mime === "image/png" && head[0] === 0x89 && head.subarray(1, 4).toString("latin1") === "PNG") ||
    (mime === "image/jpeg" && head[0] === 0xff && head[1] === 0xd8);
  if (!ok) throw new ApiError("Fayl turi kengaytmasiga mos emas", 422, "ATTACHMENT_INVALID");
  return { name: att.name, mime, size: data.length, data };
}

// ── Yaratish ────────────────────────────────────────────────────

function resolveOccurredAt(date?: string, time?: string): Date {
  const now = toTashkentParts(new Date());
  if (!date && !time) return new Date();
  return tashkentDateTime(date ?? now.date, time ?? now.time);
}

/**
 * "Yangi to'lov": kirim, chiqim yoki ko'chirish. Bo'lingan bo'lsa har qism
 * alohida operatsiya; komissiya - alohida chiqim. Hammasi bitta tranzaksiyada.
 */
export async function createPayments(userId: string, body: CreatePaymentBody): Promise<Payment[]> {
  return (await createPaymentsDetailed(userId, body)).payments;
}

/** `createPayments` + foydalanuvchiga aytiladigan ogohlantirishlar (kreditor valyutasi va h.k.) */
export async function createPaymentsDetailed(
  userId: string,
  body: CreatePaymentBody
): Promise<{ payments: Payment[]; warnings: string[] }> {
  const warnings: string[] = [];
  if (body.orderId && body.kind !== "IN") {
    throw new ApiError("Buyurtmaga faqat mijozdan kirim bog'lanadi", 422, "ORDER_MISMATCH");
  }
  const account = await prisma.account.findUnique({ where: { id: body.accountId } });
  if (!account) throw new ApiError("Hisob topilmadi", 404, "ACCOUNT_NOT_FOUND");
  if (!account.isActive) throw new ApiError("Faol bo'lmagan (arxivdagi) hisobga yozib bo'lmaydi", 409, "ACCOUNT_ARCHIVED");

  const occurredAt = resolveOccurredAt(body.date, body.time);
  const dateIso = toTashkentParts(occurredAt).date;
  const status: PaymentStatus =
    body.recurrence?.mode === "future" ? "PENDING" : (body.status ?? "CONFIRMED");
  const recurrence = body.recurrence?.interval ?? null;
  const recurrenceNextOn = body.recurrence
    ? new Date(body.recurrence.nextOn ?? nextRecurrenceDate(dateIso, body.recurrence.interval as RecurrenceInterval))
    : null;

  // Kontragent
  let counterpartyName: string | null = body.counterpartyName ?? null;
  let counterpartyType: string | null = null;
  if (body.counterpartyId) {
    const cp = await prisma.counterparty.findUnique({
      where: { id: body.counterpartyId },
      select: { name: true, type: true },
    });
    if (!cp) throw new ApiError("Kontragent topilmadi", 404, "COUNTERPARTY_NOT_FOUND");
    counterpartyName = cp.name;
    counterpartyType = cp.type;
  }
  if (body.responsibleId) {
    const u = await prisma.user.findUnique({ where: { id: body.responsibleId }, select: { id: true } });
    if (!u) throw new ApiError("Mas'ul xodim topilmadi", 404, "USER_NOT_FOUND");
  }

  const rate =
    body.exchangeRate === null
      ? null
      : (body.exchangeRate ?? (account.currency === "USD" ? null : await latestUsdRate(account.currency)));

  const common = {
    date: occurredAt,
    status,
    paymentMethod: (body.paymentMethod ?? (account.type === "CASH" ? "CASH" : "BANK")) as PaymentMethod,
    accountId: account.id,
    currency: account.currency,
    department: body.department ?? null,
    project: body.project ?? null,
    responsibleId: body.responsibleId ?? null,
    description: body.description?.trim() || null,
    recurrence,
    recurrenceNextOn,
    recurringPaymentId: body.recurringPaymentId ?? null,
    sourceType: "MANUAL" as const,
    createdById: userId,
  };

  const attachment = body.attachment ? decodeAttachment(body.attachment) : null;

  // ── Ko'chirish ──
  if (body.kind === "TRANSFER") {
    if (!body.targetAccountId) throw new ApiError("Qabul qiluvchi hisobni tanlang", 422, "TARGET_REQUIRED");
    if (body.targetAccountId === account.id) {
      throw new ApiError("Manba va manzil hisob bir xil bo'lishi mumkin emas", 422, "TRANSFER_SAME_ACCOUNT");
    }
    const amount = body.amount ?? body.parts?.reduce((s, p) => s + p.amount, 0);
    if (!amount) throw new ApiError("Summani kiriting", 422, "AMOUNT_REQUIRED");
    const target = await prisma.account.findUnique({ where: { id: body.targetAccountId } });
    if (!target) throw new ApiError("Qabul qiluvchi hisob topilmadi", 404, "ACCOUNT_NOT_FOUND");
    if (!target.isActive) throw new ApiError("Qabul qiluvchi hisob arxivda", 409, "ACCOUNT_ARCHIVED");
    const cross = target.currency !== account.currency;
    if (cross && !body.targetAmount) {
      throw new ApiError(
        `Valyutalar har xil (${account.currency} -> ${target.currency}) - qabul qiluvchi hisobga tushadigan summani kiriting`,
        422,
        "TARGET_AMOUNT_REQUIRED"
      );
    }
    const targetAmount = cross ? body.targetAmount! : null;
    const usd =
      account.currency === "USD"
        ? round2(amount)
        : cross && target.currency === "USD"
          ? round2(targetAmount!)
          : usdAmountFor(amount, account.currency, rate);
    const payments = await prisma.$transaction(async (tx) => {
      const att = attachment ? await tx.paymentAttachment.create({ data: attachment }) : null;
      const created = await tx.payment.create({
        data: {
          ...common,
          paymentMethod: body.paymentMethod ?? "CASH",
          type: "TRANSFER",
          amount: round2(amount),
          targetAccountId: target.id,
          targetAmount,
          exchangeRateSnapshot: cross ? round2((targetAmount! / amount) * 1e6) / 1e6 : rate,
          usdAmount: usd,
          description: common.description ?? `Ko'chirish: ${account.name} -> ${target.name}`,
          attachmentId: att?.id ?? null,
        },
      });
      await applyPaymentChange(tx, null, created);
      const extra = await createCommission(tx, body, account, common, att?.id ?? null, rate);
      await advanceRecurring(tx, body.recurringPaymentId);
      await markPlannedPaid(tx, body.plannedPaymentId, created.id);
      return [created, ...extra];
    });
    return { payments, warnings };
  }

  // ── Kirim / chiqim ──
  const parts =
    body.parts ??
    (body.amount
      ? [{ categoryId: body.categoryId ?? null, subcategoryId: body.subcategoryId ?? null, amount: body.amount }]
      : []);
  const splitError = validateSplit(parts);
  if (splitError) throw new ApiError(splitError, 422, "SPLIT_INVALID");

  const wantType = body.kind === "IN" ? "income" : "expense";
  const catIds = [...new Set(parts.map((p) => p.categoryId).filter((v): v is string => !!v))];
  if (catIds.length > 0) {
    const cats = await prisma.transactionCategory.findMany({ where: { id: { in: catIds } } });
    if (cats.length !== catIds.length) throw new ApiError("Kategoriya topilmadi", 404, "CATEGORY_NOT_FOUND");
    for (const c of cats) {
      if (c.type !== wantType) {
        throw new ApiError(
          `"${c.name}" - ${c.type === "income" ? "kirim" : "chiqim"} kategoriyasi, bu operatsiyaga mos emas`,
          422,
          "CATEGORY_TYPE_MISMATCH"
        );
      }
      if (c.archivedAt) throw new ApiError(`"${c.name}" kategoriyasi arxivda`, 409, "CATEGORY_ARCHIVED");
    }
  }
  const subIds = parts.map((p) => p.subcategoryId).filter((v): v is string => !!v);
  if (subIds.length > 0) {
    const subs = await prisma.transactionSubcategory.findMany({ where: { id: { in: subIds } } });
    for (const p of parts) {
      if (!p.subcategoryId) continue;
      const sub = subs.find((s) => s.id === p.subcategoryId);
      if (!sub || sub.categoryId !== p.categoryId) {
        throw new ApiError("Subkategoriya tanlangan kategoriyaga tegishli emas", 422, "SUBCATEGORY_INVALID");
      }
    }
  }

  // Buyurtmaga bog'lash: faqat mijozdan kirim, buyurtma shu mijozniki,
  // valyutasi mos va qarzdan ortiq bo'lmasligi kerak. Sababsiz jimgina
  // tashlab yuborilmaydi - foydalanuvchi aniq xabar oladi.
  let linkedOrderId: string | null = null;
  if (body.orderId) {
    if (!body.counterpartyId || counterpartyType !== "CLIENT") {
      throw new ApiError("Buyurtmaga to'lov qabul qilish uchun mijozni tanlang", 422, "ORDER_MISMATCH");
    }
    const order = await prisma.order.findUnique({ where: { id: body.orderId } });
    if (!order) throw new ApiError("Buyurtma topilmadi", 404, "ORDER_NOT_FOUND");
    if (order.clientId !== body.counterpartyId) {
      throw new ApiError(`${order.orderNumber} tanlangan mijozning buyurtmasi emas`, 422, "ORDER_MISMATCH");
    }
    if (order.status === "CANCELLED") {
      throw new ApiError(`${order.orderNumber} bekor qilingan - unga to'lov qabul qilib bo'lmaydi`, 409, "ORDER_CANCELLED");
    }
    const issue = checkOrderPayment(
      order,
      account.currency,
      parts.reduce((s, p) => s + p.amount, 0),
      { allowOverpay: body.allowOverpay }
    );
    if (issue) throw new ApiError(issue.message, 422, issue.code);
    linkedOrderId = order.id;
  }

  const type = txTypeFor(account.type, body.kind);
  const payments = await prisma.$transaction(async (tx) => {
    const att = attachment ? await tx.paymentAttachment.create({ data: attachment }) : null;
    const created: Payment[] = [];
    for (const part of parts) {
      const p = await tx.payment.create({
        data: {
          ...common,
          type,
          amount: round2(part.amount),
          categoryId: part.categoryId ?? null,
          subcategoryId: part.subcategoryId ?? null,
          counterpartyId: body.counterpartyId ?? null,
          counterpartyNameSnapshot: counterpartyName,
          orderId: linkedOrderId,
          exchangeRateSnapshot: rate,
          usdAmount: usdAmountFor(part.amount, account.currency, rate),
          attachmentId: att?.id ?? null,
        },
      });
      const r = await applyPaymentChange(tx, null, p);
      warnings.push(...r.warnings);
      created.push(p);
    }
    const extra = await createCommission(tx, body, account, common, att?.id ?? null, rate);
    await advanceRecurring(tx, body.recurringPaymentId);
    await markPlannedPaid(tx, body.plannedPaymentId, created[0]?.id);
    return [...created, ...extra];
  });
  return { payments, warnings: [...new Set(warnings)] };
}

async function createCommission(
  tx: Tx,
  body: CreatePaymentBody,
  account: { id: string; type: "CASH" | "BANK"; currency: string },
  common: { date: Date; status: PaymentStatus; paymentMethod: PaymentMethod; createdById: string; department: string | null; project: string | null; responsibleId: string | null },
  attachmentId: string | null,
  rate: number | null
): Promise<Payment[]> {
  if (!body.commission) return [];
  const cat = await ensureSystemCategory(tx, COMMISSION_CATEGORY_NAME, "expense");
  const p = await tx.payment.create({
    data: {
      date: common.date,
      status: common.status,
      paymentMethod: common.paymentMethod,
      department: common.department,
      project: common.project,
      responsibleId: common.responsibleId,
      createdById: common.createdById,
      type: txTypeFor(account.type, "OUT"),
      accountId: account.id,
      amount: round2(body.commission),
      currency: account.currency as Payment["currency"],
      categoryId: cat.id,
      description: `Komissiya${body.description ? `: ${body.description}` : ""}`,
      sourceType: "MANUAL",
      exchangeRateSnapshot: rate,
      usdAmount: usdAmountFor(body.commission, account.currency, rate),
      attachmentId,
    },
  });
  await applyPaymentChange(tx, null, p);
  return [p];
}

/** "Takroriy to'lovlar" dagi yozuvning keyingi muddatini suradi */
async function advanceRecurring(tx: Tx, id?: string) {
  if (!id) return;
  const r = await tx.recurringPayment.findUnique({ where: { id } });
  if (!r) throw new ApiError("Takroriy to'lov topilmadi", 404, "RECURRING_NOT_FOUND");
  const next = nextRecurrenceDate(r.nextDueOn.toISOString().slice(0, 10), r.interval as RecurrenceInterval);
  await tx.recurringPayment.update({
    where: { id },
    data: { nextDueOn: new Date(next), lastPaidAt: new Date(), remindedForDue: null },
  });
}

/** "Rejalangan to'lovlar" dagi yozuvni to'langan deb belgilaydi (to'lov yaratilgan tranzaksiyada) */
async function markPlannedPaid(tx: Tx, id?: string, paymentId?: string) {
  if (!id) return;
  const r = await tx.plannedPayment.findFirst({ where: { id, deletedAt: null } });
  if (!r) throw new ApiError("Rejalangan to'lov topilmadi", 404, "PLANNED_NOT_FOUND");
  if (r.status === "PAID") throw new ApiError("Bu reja allaqachon to'langan", 409, "PLANNED_ALREADY_PAID");
  await tx.plannedPayment.update({ where: { id }, data: { status: "PAID", paidAt: new Date(), paymentId: paymentId ?? null } });
}

// ── Tahrirlash ──────────────────────────────────────────────────

/** Boshqa bo'lim bilan bog'langan (oylik) operatsiyada pulga tegadigan maydonlar o'zgarmaydi */
export function lockReason(p: Pick<Payment, "sourceType">): string | null {
  if (p.sourceType === "PAYROLL") {
    return "Bu oylik to'lovi - summasi, hisobi va holati \"Xodimlar -> Oylik\" sahifasidan o'zgartiriladi";
  }
  return null;
}

const MONEY_FIELDS = ["amount", "accountId", "targetAccountId", "targetAmount", "kind", "status"] as const;

export async function updatePayment(userId: string, id: string, body: PatchPaymentBody): Promise<Payment> {
  return (await updatePaymentDetailed(userId, id, body)).payment;
}

export async function updatePaymentDetailed(
  userId: string,
  id: string,
  body: PatchPaymentBody
): Promise<{ payment: Payment; warnings: string[] }> {
  void userId;
  const before = await prisma.payment.findUnique({ where: { id } });
  if (!before || before.purgedAt) throw new ApiError("Operatsiya topilmadi", 404, "PAYMENT_NOT_FOUND");
  if (before.deletedAt) throw new ApiError("Korzinadagi operatsiyani avval tiklang", 409, "PAYMENT_TRASHED");
  const lock = lockReason(before);
  if (lock && MONEY_FIELDS.some((f) => body[f] !== undefined)) throw new ApiError(lock, 409, "PAYMENT_LOCKED");

  const dir: Direction = directionOf(before.type);
  const data: Prisma.PaymentUncheckedUpdateInput = {};

  // Hisob va tur
  let accountId = before.accountId;
  let accountCurrency: string = before.currency;
  if (body.accountId !== undefined && body.accountId !== before.accountId) {
    const acc = await prisma.account.findUnique({ where: { id: body.accountId } });
    if (!acc) throw new ApiError("Hisob topilmadi", 404, "ACCOUNT_NOT_FOUND");
    if (!acc.isActive) throw new ApiError("Arxivdagi hisob tanlanmaydi", 409, "ACCOUNT_ARCHIVED");
    if (dir === "TRANSFER" && acc.currency !== before.currency) {
      throw new ApiError("Ko'chirishda manba hisob valyutasi o'zgarmaydi", 422, "CURRENCY_MISMATCH");
    }
    accountId = acc.id;
    accountCurrency = acc.currency;
    data.accountId = acc.id;
    data.currency = acc.currency;
    if (dir !== "TRANSFER") data.type = txTypeFor(acc.type, body.kind ?? dir);
  }
  if (body.kind !== undefined && dir !== "TRANSFER" && body.kind !== dir) {
    const acc = await prisma.account.findUnique({ where: { id: accountId! } });
    data.type = txTypeFor(acc!.type, body.kind);
    // Yo'nalish o'zgarsa eski kategoriya mos kelmaydi
    if (body.categoryId === undefined) {
      data.categoryId = null;
      data.subcategoryId = null;
    }
  }
  if (dir === "TRANSFER" && (body.targetAccountId ?? before.targetAccountId) === accountId) {
    throw new ApiError("Manba va manzil hisob bir xil bo'lishi mumkin emas", 422, "TRANSFER_SAME_ACCOUNT");
  }
  if (dir === "TRANSFER" && body.targetAccountId !== undefined) {
    const t = await prisma.account.findUnique({ where: { id: body.targetAccountId } });
    if (!t) throw new ApiError("Qabul qiluvchi hisob topilmadi", 404, "ACCOUNT_NOT_FOUND");
    data.targetAccountId = t.id;
  }
  if (dir === "TRANSFER" && body.targetAmount !== undefined) data.targetAmount = body.targetAmount;

  if (body.amount !== undefined) data.amount = round2(body.amount);
  if (body.status !== undefined) data.status = body.status;
  if (body.paymentMethod !== undefined) data.paymentMethod = body.paymentMethod;
  if (body.department !== undefined) data.department = body.department;
  if (body.project !== undefined) data.project = body.project;
  if (body.description !== undefined) data.description = body.description || null;

  if (body.responsibleId !== undefined) {
    if (body.responsibleId) {
      const u = await prisma.user.findUnique({ where: { id: body.responsibleId }, select: { id: true } });
      if (!u) throw new ApiError("Mas'ul xodim topilmadi", 404, "USER_NOT_FOUND");
    }
    data.responsibleId = body.responsibleId;
  }
  if (body.counterpartyId !== undefined) {
    if (body.counterpartyId) {
      const cp = await prisma.counterparty.findUnique({ where: { id: body.counterpartyId }, select: { name: true } });
      if (!cp) throw new ApiError("Kontragent topilmadi", 404, "COUNTERPARTY_NOT_FOUND");
      data.counterpartyId = body.counterpartyId;
      data.counterpartyNameSnapshot = cp.name;
    } else {
      data.counterpartyId = null;
      data.counterpartyNameSnapshot = body.counterpartyName ?? before.counterpartyNameSnapshot;
    }
  } else if (body.counterpartyName !== undefined) {
    data.counterpartyNameSnapshot = body.counterpartyName;
    data.counterpartyId = null;
  }

  // Buyurtma bilan bog'lanish: mijoz yoki yo'nalish o'zgarsa eski buyurtma
  // bog'lanishi uziladi (boshqa mijozning buyurtmasiga yopishib qolmasin)
  const finalDir: Direction = data.type ? directionOf(data.type as PaymentTxType) : dir;
  const finalCounterpartyId =
    body.counterpartyId !== undefined
      ? body.counterpartyId
      : body.counterpartyName !== undefined
        ? null
        : before.counterpartyId;
  let finalOrderId: string | null = before.orderId;
  if (before.orderId && (finalCounterpartyId !== before.counterpartyId || finalDir !== "IN")) finalOrderId = null;
  if (body.orderId !== undefined) finalOrderId = body.orderId;
  if (finalOrderId) {
    const order = await prisma.order.findUnique({ where: { id: finalOrderId } });
    if (!order) throw new ApiError("Buyurtma topilmadi", 404, "ORDER_NOT_FOUND");
    if (finalDir !== "IN") throw new ApiError("Buyurtmaga faqat mijozdan kirim bog'lanadi", 422, "ORDER_MISMATCH");
    if (!finalCounterpartyId || order.clientId !== finalCounterpartyId) {
      throw new ApiError(`${order.orderNumber} tanlangan mijozning buyurtmasi emas`, 422, "ORDER_MISMATCH");
    }
    if (order.status === "CANCELLED" && finalOrderId !== before.orderId) {
      throw new ApiError(`${order.orderNumber} bekor qilingan - unga to'lov bog'lab bo'lmaydi`, 409, "ORDER_CANCELLED");
    }
    const finalAmt = body.amount !== undefined ? round2(body.amount) : before.amount;
    if (finalOrderId !== before.orderId || body.amount !== undefined || accountCurrency !== before.currency) {
      const wasCounted = before.orderId === finalOrderId && !!paymentEffects(effectInput(before)).orders[finalOrderId];
      const issue = checkOrderPayment(order, accountCurrency, finalAmt, {
        allowOverpay: body.allowOverpay,
        previousAmount: wasCounted ? before.amount : 0,
      });
      if (issue) throw new ApiError(issue.message, 422, issue.code);
    }
  }
  if (finalOrderId !== before.orderId) data.orderId = finalOrderId;

  if (body.categoryId !== undefined) {
    if (dir === "TRANSFER" && body.categoryId) {
      throw new ApiError("Ko'chirishda kategoriya bo'lmaydi", 422, "CATEGORY_INVALID");
    }
    if (body.categoryId) {
      const c = await prisma.transactionCategory.findUnique({ where: { id: body.categoryId } });
      if (!c) throw new ApiError("Kategoriya topilmadi", 404, "CATEGORY_NOT_FOUND");
      const finalType = (data.type as PaymentTxType | undefined) ?? before.type;
      const wantType = directionOf(finalType) === "IN" ? "income" : "expense";
      if (c.type !== wantType) throw new ApiError(`"${c.name}" bu operatsiya turiga mos emas`, 422, "CATEGORY_TYPE_MISMATCH");
      if (c.archivedAt && c.id !== before.categoryId) {
        throw new ApiError(`"${c.name}" kategoriyasi arxivda`, 409, "CATEGORY_ARCHIVED");
      }
    }
    data.categoryId = body.categoryId;
    if (body.subcategoryId === undefined && body.categoryId !== before.categoryId) data.subcategoryId = null;
  }
  if (body.subcategoryId !== undefined) {
    if (body.subcategoryId) {
      const sub = await prisma.transactionSubcategory.findUnique({ where: { id: body.subcategoryId } });
      const catId = (data.categoryId as string | null | undefined) ?? before.categoryId;
      if (!sub || sub.categoryId !== catId) {
        throw new ApiError("Subkategoriya tanlangan kategoriyaga tegishli emas", 422, "SUBCATEGORY_INVALID");
      }
    }
    data.subcategoryId = body.subcategoryId;
  }

  if (body.date !== undefined || body.time !== undefined) {
    const cur = toTashkentParts(before.date);
    data.date = tashkentDateTime(body.date ?? cur.date, body.time ?? cur.time);
  }

  // Kurs va dollar ekvivalenti
  const finalAmount = (data.amount as number | undefined) ?? before.amount;
  if (dir !== "TRANSFER") {
    const rate =
      body.exchangeRate !== undefined
        ? body.exchangeRate
        : accountCurrency !== before.currency
          ? await latestUsdRate(accountCurrency)
          : before.exchangeRateSnapshot;
    data.exchangeRateSnapshot = accountCurrency === "USD" ? null : rate;
    data.usdAmount = usdAmountFor(finalAmount, accountCurrency, rate);
  } else if (body.amount !== undefined || body.targetAmount !== undefined || body.exchangeRate !== undefined) {
    const finalTargetId = (data.targetAccountId as string | undefined) ?? before.targetAccountId;
    const t = finalTargetId
      ? await prisma.account.findUnique({ where: { id: finalTargetId }, select: { currency: true } })
      : null;
    const cross = !!t && t.currency !== accountCurrency;
    const ta = data.targetAmount !== undefined ? (data.targetAmount as number | null) : before.targetAmount;
    if (cross && ta && finalAmount) data.exchangeRateSnapshot = Math.round((ta / finalAmount) * 1e6) / 1e6;
    if (accountCurrency === "USD") data.usdAmount = round2(finalAmount);
    else if (cross && t!.currency === "USD" && ta) data.usdAmount = round2(ta);
    else {
      // Bir valyutali (yoki dollarsiz) ko'chirish: dollar ekvivalenti summaga qarab qayta hisoblanadi
      const rate =
        body.exchangeRate !== undefined
          ? body.exchangeRate
          : before.targetAmount || !before.exchangeRateSnapshot
            ? await latestUsdRate(accountCurrency)
            : before.exchangeRateSnapshot;
      data.usdAmount = usdAmountFor(finalAmount, accountCurrency, rate);
      if (!cross) data.exchangeRateSnapshot = rate;
    }
  }

  return prisma.$transaction(async (tx) => {
    const after = await tx.payment.update({ where: { id }, data });
    if (after.type === "TRANSFER" && after.targetAccountId) {
      const t = await tx.account.findUnique({ where: { id: after.targetAccountId } });
      if (t && t.currency !== after.currency && !after.targetAmount) {
        throw new ApiError("Valyutalar har xil - qabul qiluvchiga tushgan summani kiriting", 422, "TARGET_AMOUNT_REQUIRED");
      }
      if (t && t.currency === after.currency && after.targetAmount) {
        await tx.payment.update({ where: { id }, data: { targetAmount: null } });
        after.targetAmount = null;
      }
    }
    const r = await applyPaymentChange(tx, before, after);
    return { payment: after, warnings: r.warnings };
  });
}

/** Bir nechta operatsiyani birdan: holat, bo'lim, hisob, kategoriya, to'lov usuli */
export async function batchUpdate(userId: string, ids: string[], updates: z.infer<typeof batchUpdateBody>["updates"]) {
  const rows = await prisma.payment.findMany({ where: { id: { in: ids }, deletedAt: null, purgedAt: null } });
  if (rows.length !== ids.length) throw new ApiError("Ba'zi operatsiyalar topilmadi yoki korzinada", 404, "PAYMENT_NOT_FOUND");
  if (updates.accountId || updates.status) {
    const locked = rows.find((r) => lockReason(r));
    if (locked) throw new ApiError(`${transactionNumber(locked.seq)}: ${lockReason(locked)}`, 409, "PAYMENT_LOCKED");
  }
  let category: { id: string; type: string; name: string } | null = null;
  if (updates.categoryId) {
    category = await prisma.transactionCategory.findUnique({ where: { id: updates.categoryId } });
    if (!category) throw new ApiError("Kategoriya topilmadi", 404, "CATEGORY_NOT_FOUND");
    const wrong = rows.find(
      (r) => r.type === "TRANSFER" || (directionOf(r.type) === "IN" ? "income" : "expense") !== category!.type
    );
    if (wrong) {
      throw new ApiError(
        `${transactionNumber(wrong.seq)}: "${category.name}" kategoriyasi bu operatsiya turiga mos emas`,
        422,
        "CATEGORY_TYPE_MISMATCH"
      );
    }
  }
  let account: { id: string; type: "CASH" | "BANK"; currency: string; isActive: boolean } | null = null;
  if (updates.accountId) {
    account = await prisma.account.findUnique({ where: { id: updates.accountId } });
    if (!account) throw new ApiError("Hisob topilmadi", 404, "ACCOUNT_NOT_FOUND");
    if (!account.isActive) throw new ApiError("Arxivdagi hisob tanlanmaydi", 409, "ACCOUNT_ARCHIVED");
    const wrong = rows.find((r) => r.currency !== account!.currency || r.targetAccountId === account!.id);
    if (wrong) {
      throw new ApiError(
        `${transactionNumber(wrong.seq)}: hisob valyutasi mos emas yoki ko'chirish o'zidan o'ziga bo'lib qoladi`,
        422,
        "CURRENCY_MISMATCH"
      );
    }
  }
  void userId;
  return prisma.$transaction(async (tx) => {
    const out: Payment[] = [];
    for (const before of rows) {
      const data: Prisma.PaymentUncheckedUpdateInput = {};
      if (updates.status) data.status = updates.status;
      if (updates.department) data.department = updates.department;
      if (updates.paymentMethod) data.paymentMethod = updates.paymentMethod;
      if (category) {
        data.categoryId = category.id;
        if (before.categoryId !== category.id) data.subcategoryId = null;
      }
      if (account) {
        data.accountId = account.id;
        if (before.type !== "TRANSFER") data.type = txTypeFor(account.type, directionOf(before.type));
      }
      const after = await tx.payment.update({ where: { id: before.id }, data });
      await applyPaymentChange(tx, before, after);
      out.push(after);
    }
    return out;
  });
}

// ── Korzina ─────────────────────────────────────────────────────

export async function trashPayments(userId: string, ids: string[], reason?: string) {
  const rows = await prisma.payment.findMany({ where: { id: { in: ids }, purgedAt: null } });
  if (rows.length !== ids.length) throw new ApiError("Operatsiya topilmadi", 404, "PAYMENT_NOT_FOUND");
  const locked = rows.find((r) => lockReason(r));
  if (locked) throw new ApiError(`${transactionNumber(locked.seq)}: ${lockReason(locked)}`, 409, "PAYMENT_LOCKED");
  return prisma.$transaction(async (tx) => {
    let count = 0;
    for (const before of rows) {
      if (before.deletedAt) continue;
      const after = await tx.payment.update({
        where: { id: before.id },
        data: {
          deletedAt: new Date(),
          deletedById: userId,
          deletedReason: reason?.trim() || "Foydalanuvchi tomonidan korzinaga yuborildi",
        },
      });
      // Korzinaga tushganda pul hisobga qaytadi - manfiy bo'lsa ham ruxsat
      // (masalan, kirimni o'chirish hisobni minusga tushirishi mumkin)
      await applyPaymentChange(tx, before, after, { allowNegative: true });
      // Shu to'lov yopgan reja qayta "rejada" bo'ladi (bog'lanish saqlanadi - tiklansa yana yopiladi)
      await tx.plannedPayment.updateMany({
        where: { paymentId: before.id, status: "PAID" },
        data: { status: "PLANNED", paidAt: null },
      });
      count++;
    }
    return count;
  });
}

export const PAYROLL_RESTORE_BLOCK =
  "Oylik yozuvi o'chirilgan - to'lovni Xodimlar -> Oyliklar bo'limidan qayta kiriting";

/** Oylik yozuvi (PayrollAccrual) o'chirilgan oylik to'lovini tiklab bo'lmaydi - yetim operatsiya bo'lib qoladi */
export async function payrollOrphanIds(rows: { id: string; sourceType: string; sourceId: string | null }[]): Promise<Set<string>> {
  const payroll = rows.filter((r) => r.sourceType === "PAYROLL");
  if (payroll.length === 0) return new Set();
  const accruals = await prisma.payrollAccrual.findMany({
    where: { id: { in: payroll.map((r) => r.sourceId).filter((v): v is string => !!v) } },
    select: { id: true },
  });
  const alive = new Set(accruals.map((a) => a.id));
  return new Set(payroll.filter((r) => !r.sourceId || !alive.has(r.sourceId)).map((r) => r.id));
}

export async function restorePayment(id: string) {
  const before = await prisma.payment.findUnique({ where: { id } });
  if (!before || before.purgedAt || !before.deletedAt) {
    throw new ApiError("Korzinada bunday operatsiya yo'q", 404, "PAYMENT_NOT_FOUND");
  }
  if ((await payrollOrphanIds([before])).has(before.id)) throw new ApiError(PAYROLL_RESTORE_BLOCK, 409, "PAYROLL_ORPHAN");
  return prisma.$transaction(async (tx) => {
    const after = await tx.payment.update({
      where: { id },
      data: { deletedAt: null, deletedById: null, deletedReason: null },
    });
    await applyPaymentChange(tx, before, after);
    await reclosePlans(tx, [id]);
    return after;
  });
}

/** Bir nechta operatsiyani birdan tiklash (bitta tranzaksiya: biri xato bersa hech biri tiklanmaydi) */
export async function restorePayments(ids: string[]) {
  const rows = await prisma.payment.findMany({ where: { id: { in: ids }, purgedAt: null, deletedAt: { not: null } } });
  if (rows.length !== ids.length) throw new ApiError("Ba'zi operatsiyalar korzinada topilmadi", 404, "PAYMENT_NOT_FOUND");
  const orphans = await payrollOrphanIds(rows);
  if (orphans.size > 0) {
    const first = rows.find((r) => orphans.has(r.id))!;
    throw new ApiError(`${transactionNumber(first.seq)}: ${PAYROLL_RESTORE_BLOCK}`, 409, "PAYROLL_ORPHAN");
  }
  return prisma.$transaction(async (tx) => {
    for (const before of rows) {
      const after = await tx.payment.update({
        where: { id: before.id },
        data: { deletedAt: null, deletedById: null, deletedReason: null },
      });
      await applyPaymentChange(tx, before, after);
    }
    await reclosePlans(tx, rows.map((r) => r.id));
    return rows.length;
  });
}

/** Korzinadan butunlay: ekranda ko'rinmaydi, lekin bazada iz qoladi */
export async function purgePayments(ids?: string[]) {
  const where: Prisma.PaymentWhereInput = { deletedAt: { not: null }, purgedAt: null };
  if (ids) where.id = { in: ids };
  const gone = await prisma.payment.findMany({ where, select: { id: true } });
  if (gone.length === 0) return 0;
  const goneIds = gone.map((p) => p.id);
  const [res] = await prisma.$transaction([
    prisma.payment.updateMany({ where: { id: { in: goneIds } }, data: { purgedAt: new Date() } }),
    // Butunlay o'chirilgan to'lov endi rejani qayta yopa olmaydi - bog'lanish uziladi
    prisma.plannedPayment.updateMany({ where: { paymentId: { in: goneIds }, status: { not: "PAID" } }, data: { paymentId: null } }),
  ]);
  return res.count;
}

/** Korzinadan tiklangan to'lov o'zi yopgan (hali ochiq) rejani yana "to'langan" qiladi */
async function reclosePlans(tx: Tx, paymentIds: string[]) {
  await tx.plannedPayment.updateMany({
    where: { paymentId: { in: paymentIds }, status: "PLANNED", deletedAt: null },
    data: { status: "PAID", paidAt: new Date() },
  });
}

// ── Filtrlar ────────────────────────────────────────────────────

export interface PaymentFilters {
  q?: string;
  dir?: string;
  status?: string;
  account?: string;
  category?: string;
  department?: string;
  method?: string;
  period?: string;
  from?: string;
  to?: string;
  norate?: string;
  /** Kontragent (mijoz, yetkazib beruvchi, xodim...) id */
  counterparty?: string;
  /** Buyurtma id */
  order?: string;
  /** Mas'ul xodim (User) id */
  responsible?: string;
  /** Takroriy to'lov yozuvi id */
  recurring?: string;
}

/** Faol filtrlar (sahifa, eksport va ommaviy amallar uchun bir xil) */
export function buildPaymentWhere(f: PaymentFilters, opts: { trash?: boolean } = {}): Prisma.PaymentWhereInput {
  const and: Prisma.PaymentWhereInput[] = [
    opts.trash ? { deletedAt: { not: null }, purgedAt: null } : { deletedAt: null },
  ];
  if (f.dir === "IN") and.push({ type: { in: ["CASH_IN", "BANK_IN"] } });
  else if (f.dir === "OUT") and.push({ type: { in: ["CASH_OUT", "BANK_OUT"] } });
  else if (f.dir === "TRANSFER") and.push({ type: "TRANSFER" });
  if (f.status && ["CONFIRMED", "PENDING", "CANCELLED"].includes(f.status)) {
    and.push({ status: f.status as PaymentStatus });
  }
  if (f.account) and.push({ OR: [{ accountId: f.account }, { targetAccountId: f.account }] });
  if (f.category) {
    if (f.category === "none") and.push({ categoryId: null });
    else if (f.category.startsWith("sub:")) and.push({ subcategoryId: f.category.slice(4) });
    else and.push({ categoryId: f.category });
  }
  if (f.counterparty) and.push({ counterpartyId: f.counterparty });
  if (f.order) and.push({ orderId: f.order });
  if (f.responsible) and.push({ responsibleId: f.responsible });
  if (f.recurring) and.push({ recurringPaymentId: f.recurring });
  if (f.department) and.push(f.department === "none" ? { department: null } : { department: f.department });
  if (f.method && ["CASH", "CARD", "BANK", "PAYME", "CLICK"].includes(f.method)) {
    and.push({ paymentMethod: f.method as PaymentMethod });
  }
  let from = f.from;
  let to = f.to;
  if (f.period && (PERIODS as readonly string[]).includes(f.period)) {
    [from, to] = periodRange(f.period as Period, tashkentToday());
  }
  if (from || to) {
    and.push({
      date: {
        ...(from ? { gte: tashkentDayStart(from) } : {}),
        ...(to ? { lte: tashkentDayEnd(to) } : {}),
      },
    });
  }
  if (f.norate === "1") {
    and.push({ usdAmount: null, currency: { not: "USD" }, type: { not: "TRANSFER" } });
  }
  const q = f.q?.trim();
  if (q) {
    const or: Prisma.PaymentWhereInput[] = [
      { counterpartyNameSnapshot: { contains: q, mode: "insensitive" } },
      { counterparty: { is: { name: { contains: q, mode: "insensitive" } } } },
      { category: { is: { name: { contains: q, mode: "insensitive" } } } },
      { subcategory: { is: { name: { contains: q, mode: "insensitive" } } } },
      { description: { contains: q, mode: "insensitive" } },
      { account: { is: { name: { contains: q, mode: "insensitive" } } } },
      { targetAccount: { is: { name: { contains: q, mode: "insensitive" } } } },
      { receiptNumber: { contains: q, mode: "insensitive" } },
      { project: { contains: q, mode: "insensitive" } },
      { department: { contains: q, mode: "insensitive" } },
      { sourceLabel: { contains: q, mode: "insensitive" } },
    ];
    const seq = parseSeqQuery(q);
    if (seq !== null) or.push({ seq });
    const num = Number(q.replace(/\s/g, "").replace(",", "."));
    if (Number.isFinite(num) && num > 0) or.push({ amount: num });
    and.push({ OR: or });
  }
  return { AND: and };
}

// ── Ekranga yuboriladigan ko'rinish ─────────────────────────────

export const paymentInclude = {
  account: { select: { id: true, name: true, currency: true } },
  targetAccount: { select: { id: true, name: true, currency: true } },
  counterparty: { select: { id: true, name: true, type: true } },
  category: { select: { id: true, name: true, color: true, icon: true } },
  subcategory: { select: { id: true, name: true } },
  responsible: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
  deletedBy: { select: { id: true, name: true } },
  order: { select: { id: true, orderNumber: true } },
  attachment: { select: { id: true, name: true, mime: true, size: true } },
} satisfies Prisma.PaymentInclude;

export type PaymentWithRelations = Prisma.PaymentGetPayload<{ include: typeof paymentInclude }>;

export interface PaymentRow {
  id: string;
  seq: number;
  number: string;
  receipt: string;
  type: PaymentTxType;
  dir: Direction;
  status: PaymentStatus;
  amount: number;
  currency: string;
  date: string;
  dateOnly: string;
  time: string;
  accountId: string | null;
  accountName: string | null;
  targetAccountId: string | null;
  targetAccountName: string | null;
  targetAmount: number | null;
  targetCurrency: string | null;
  categoryId: string | null;
  categoryName: string | null;
  categoryColor: string | null;
  categoryIcon: string | null;
  subcategoryId: string | null;
  subcategoryName: string | null;
  counterpartyId: string | null;
  counterpartyName: string | null;
  /** CLIENT / SUPPLIER / EMPLOYEE ... - havola qaysi sahifaga olib borishini aniqlaydi */
  counterpartyType: string | null;
  department: string | null;
  project: string | null;
  responsibleId: string | null;
  responsibleName: string | null;
  createdByName: string | null;
  paymentMethod: PaymentMethod;
  description: string | null;
  sourceType: string;
  sourceLabel: string | null;
  orderId: string | null;
  orderNumber: string | null;
  exchangeRate: number | null;
  usdAmount: number | null;
  missingRate: boolean;
  recurrence: string | null;
  recurrenceNextOn: string | null;
  attachment: { id: string; name: string; mime: string; size: number } | null;
  createdAt: string;
  deletedAt: string | null;
  deletedReason: string | null;
  deletedByName: string | null;
  voided: boolean;
  lockReason: string | null;
  /** Korzinada: nega tiklab bo'lmaydi (bo'sh - tiklash mumkin). Sahifa to'ldiradi */
  restoreBlock: string | null;
}

export function toPaymentRow(p: PaymentWithRelations): PaymentRow {
  const parts = toTashkentParts(p.date);
  return {
    id: p.id,
    seq: p.seq,
    number: transactionNumber(p.seq),
    receipt: receiptLabel(p),
    type: p.type,
    dir: directionOf(p.type),
    status: p.status,
    amount: p.amount,
    currency: p.currency,
    date: p.date.toISOString(),
    dateOnly: parts.date,
    time: parts.time,
    accountId: p.accountId,
    accountName: p.account?.name ?? null,
    targetAccountId: p.targetAccountId,
    targetAccountName: p.targetAccount?.name ?? null,
    targetAmount: p.targetAmount,
    targetCurrency: p.targetAccount?.currency ?? null,
    categoryId: p.categoryId,
    categoryName: p.category?.name ?? null,
    categoryColor: p.category?.color ?? null,
    categoryIcon: p.category?.icon ?? null,
    subcategoryId: p.subcategoryId,
    subcategoryName: p.subcategory?.name ?? null,
    counterpartyId: p.counterpartyId,
    counterpartyName: p.counterparty?.name ?? p.counterpartyNameSnapshot ?? null,
    counterpartyType: p.counterparty?.type ?? null,
    department: p.department,
    project: p.project,
    responsibleId: p.responsibleId,
    responsibleName: p.responsible?.name ?? null,
    createdByName: p.createdBy?.name ?? null,
    paymentMethod: p.paymentMethod,
    // Eski yozuvlardagi uzun tire - ko'rinishda oddiy "-"
    description: p.description?.replace(/\u2014/g, "-") ?? null,
    sourceType: p.sourceType,
    sourceLabel: p.sourceLabel,
    orderId: p.orderId,
    orderNumber: p.order?.orderNumber ?? null,
    exchangeRate: p.exchangeRateSnapshot,
    usdAmount: p.usdAmount,
    missingRate: missingRate(p),
    recurrence: p.recurrence,
    recurrenceNextOn: p.recurrenceNextOn ? p.recurrenceNextOn.toISOString().slice(0, 10) : null,
    attachment: p.attachment,
    createdAt: p.createdAt.toISOString(),
    deletedAt: p.deletedAt?.toISOString() ?? null,
    deletedReason: p.deletedReason,
    deletedByName: p.deletedBy?.name ?? null,
    voided: !!p.voidedAt,
    lockReason: lockReason(p),
    restoreBlock: null,
  };
}

export async function logFinance(userId: string, action: "CREATE" | "UPDATE" | "DELETE", description: string) {
  await prisma.log.create({
    data: { userId, screen: "/moliya/tranzaksiyalar", action, description },
  });
}

// ── Kirimda ta'minotchi qarzi ───────────────────────────────────

const LOT_DEBT_KIND = "SUPPLIER_LOT_DEBT";

/**
 * Ta'minotchidan tovar kirim qilinganda unga qarzimiz oshadi (miqdor x
 * tannarx). Qarz bitta valyutada yuritiladi: boshqa valyutadagi kirim joriy
 * kurs bilan aylantiriladi; kurs bo'lmasa qarz yozilmaydi va ogohlantirish
 * qaytadi. Partiya o'chirilsa `reverseSupplierLotDebt` aynan shu summani
 * qaytaradi (yozuv Log.metadata'da saqlanadi).
 */
export async function addSupplierLotDebt(
  tx: Tx,
  data: { supplierId: string; lotId: string; amount: number; currency: string; userId?: string; label: string }
): Promise<string | null> {
  if (!(data.amount > 0)) return null;
  const party = await tx.counterparty.findUnique({
    where: { id: data.supplierId },
    select: { id: true, name: true, balanceCurrency: true, balanceValue: true },
  });
  if (!party) return null;
  let amount: number | null = round2(data.amount);
  let currency = party.balanceCurrency;
  if (Math.abs(party.balanceValue) <= 0.009) {
    currency = data.currency as typeof currency;
  } else if (party.balanceCurrency !== data.currency) {
    const fromRate = data.currency === "USD" ? 1 : await latestUsdRate(data.currency);
    const toRate = party.balanceCurrency === "USD" ? 1 : await latestUsdRate(party.balanceCurrency);
    amount = fromRate && toRate ? round2((data.amount / fromRate) * toRate) : null;
  }
  if (amount == null) {
    return `${party.name} qarzi ${party.balanceCurrency}da, kirim ${data.currency}da va kurs yo'q - qarz yozilmadi`;
  }
  await tx.counterparty.update({
    where: { id: party.id },
    data: {
      balanceCurrency: currency,
      balanceValue: currency === party.balanceCurrency ? { increment: amount } : amount,
    },
  });
  await tx.log.create({
    data: {
      userId: data.userId,
      screen: "/moliya/kreditorlar",
      action: "UPDATE",
      description: `Kirim qarzi: ${party.name} +${amount.toLocaleString("ru-RU")} ${currency} (${data.label})`,
      metadata: { kind: LOT_DEBT_KIND, lotId: data.lotId, counterpartyId: party.id, amount, currency },
    },
  });
  return null;
}

/** Partiya o'chirilganda kirimda yozilgan ta'minotchi qarzini qaytaradi */
export async function reverseSupplierLotDebt(tx: Tx, lotId: string, userId?: string): Promise<void> {
  const rec = await tx.log.findFirst({
    where: { metadata: { path: ["lotId"], equals: lotId }, AND: [{ metadata: { path: ["kind"], equals: LOT_DEBT_KIND } }] },
    orderBy: { createdAt: "desc" },
  });
  const m = rec?.metadata as { counterpartyId?: string; amount?: number; currency?: string } | null;
  if (!m?.counterpartyId || !m.amount) return;
  const party = await tx.counterparty.findUnique({ where: { id: m.counterpartyId }, select: { name: true, balanceCurrency: true } });
  if (!party || party.balanceCurrency !== m.currency) return;
  await tx.counterparty.update({ where: { id: m.counterpartyId }, data: { balanceValue: { decrement: m.amount } } });
  await tx.log.create({
    data: {
      userId,
      screen: "/moliya/kreditorlar",
      action: "UPDATE",
      description: `Kirim qarzi qaytarildi (partiya o'chirildi): ${party.name} -${m.amount.toLocaleString("ru-RU")} ${m.currency}`,
      metadata: { kind: "SUPPLIER_LOT_DEBT_REVERSED", lotId, counterpartyId: m.counterpartyId, amount: m.amount, currency: m.currency },
    },
  });
}

// ── Kirimda to'lov (kassadan chiqim) ────────────────────────────

/**
 * Kirim tasdiqlanganda kassadan chiqim yozuvi (tranzaksiya ichida). Hisob
 * balansi kamayadi; ta'minotchi berilsa unga qarzimiz ham shu summaga
 * kamayadi (oddiy chiqim bilan bir xil qoida). Pul yetmasa xato - butun kirim
 * qaytariladi.
 */
export async function recordReceiptPayment(
  tx: Tx,
  data: {
    userId?: string;
    accountId: string;
    amount: number;
    counterpartyId?: string | null;
    categoryName: string;
    description: string;
    sourceId: string;
    sourceLabel?: string;
  }
): Promise<{ payment: Payment; warnings: string[] }> {
  const account = await tx.account.findUnique({ where: { id: data.accountId } });
  if (!account) throw new ApiError("Hisob topilmadi", 404, "ACCOUNT_NOT_FOUND");
  if (!account.isActive) throw new ApiError("Faol bo'lmagan (arxivdagi) hisobga yozib bo'lmaydi", 409, "ACCOUNT_ARCHIVED");
  const amount = round2(data.amount);
  if (!(amount > 0)) throw new ApiError("To'lov summasi noldan katta bo'lsin", 422, "VALIDATION");
  let counterpartyName: string | null = null;
  if (data.counterpartyId) {
    const cp = await tx.counterparty.findUnique({ where: { id: data.counterpartyId }, select: { name: true } });
    counterpartyName = cp?.name ?? null;
  }
  const rate = account.currency === "USD" ? null : await latestUsdRate(account.currency);
  const category = await ensureSystemCategory(tx, data.categoryName, "expense");
  const payment = await tx.payment.create({
    data: {
      date: new Date(),
      status: "CONFIRMED",
      paymentMethod: account.type === "CASH" ? "CASH" : "BANK",
      type: txTypeFor(account.type, "OUT"),
      accountId: account.id,
      amount,
      currency: account.currency,
      categoryId: category.id,
      counterpartyId: data.counterpartyId ?? null,
      counterpartyNameSnapshot: counterpartyName,
      description: data.description,
      sourceType: "BATCH_RECEIVE",
      sourceId: data.sourceId,
      sourceLabel: data.sourceLabel ?? null,
      exchangeRateSnapshot: rate,
      usdAmount: usdAmountFor(amount, account.currency, rate),
      createdById: data.userId ?? null,
    },
  });
  const r = await applyPaymentChange(tx, null, payment);
  return { payment, warnings: r.warnings };
}
