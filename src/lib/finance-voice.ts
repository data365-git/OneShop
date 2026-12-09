// Telegram bot: ovozli/matnli kirim-chiqim. Server qismi.
// Pul yozuvi FAQAT "Tasdiqlash" bosilganda va web'dagi "Yangi to'lov" bilan
// bir xil mantiq (createPayments -> applyPaymentChange, balanceCache, audit) orqali yaratiladi.

import { prisma } from "@/lib/prisma";
import { buildSession, hasPermission } from "@/lib/auth";
import { ApiError } from "@/lib/api";
import { createPaymentBody, createPayments, logFinance, type CreatePaymentBody } from "@/lib/finance";
import { transactionNumber, tashkentToday } from "@/lib/finance-core";
import { loadFinanceOptions } from "@/lib/finance-options";
import { notifyClientAboutPayment } from "@/lib/finance-notify";
import { parseFinanceText, isGeminiConfigured } from "@/lib/gemini";
import {
  HELP_TEXT,
  LIST_TITLE,
  buildDraft,
  detectAmount,
  detectKind,
  draftKeyboard,
  draftText,
  fmtMoney,
  listKeyboard,
  type AiHints,
  type Draft,
  type Kind,
  type Options,
} from "@/lib/finance-voice-core";
import { answerCallbackQuery, editMessageText, sendMessage, escape } from "@/lib/telegram";

export const DRAFT_TTL_MS = 30 * 60 * 1000;

export interface StaffUser {
  id: string;
  name: string;
  canWrite: boolean;
}

/** Telegram ID -> tizim xodimi (User.telegramChatId), finance.write ruxsati bilan. */
export async function findStaffByTelegramId(tgId: number): Promise<StaffUser | null> {
  const u = await prisma.user.findFirst({
    where: { telegramChatId: String(tgId), isActive: true },
    select: { id: true, name: true, lockedUntil: true },
  });
  if (!u) return null;
  if (u.lockedUntil && u.lockedUntil > new Date()) return { id: u.id, name: u.name, canWrite: false };
  const session = await buildSession(u.id);
  return { id: u.id, name: u.name, canWrite: hasPermission(session, "finance.write") };
}

/** Matnda summa bor-yo'qligi. */
export function hasAmountInText(text: string): boolean {
  return detectAmount(text) !== null;
}

/** Matn moliyaviy xabarga o'xshaydimi (summa + yo'nalish)? Kontragent rolidagi odamni adashtirmaslik uchun. */
export function looksFinancial(text: string): boolean {
  return detectAmount(text) !== null && detectKind(text) !== null;
}

async function optionsForParse(): Promise<Options> {
  const o = await loadFinanceOptions();
  return {
    accounts: o.accounts.map((a) => ({ id: a.id, name: a.name, type: a.type, currency: a.currency, isActive: a.isActive })),
    categories: o.categories.map((c) => ({
      id: c.id,
      name: c.name,
      type: c.type,
      archived: c.archived,
      isSystem: c.isSystem,
      subcategories: c.subcategories,
    })),
    counterparties: o.counterparties,
    departments: o.departments.map((d) => ({ id: d.id, name: d.name, isActive: d.isActive })),
  };
}

async function aiHints(text: string, options: Options, todayIso: string): Promise<AiHints | null> {
  if (!isGeminiConfigured()) return null;
  try {
    return await parseFinanceText(text, {
      todayIso,
      accounts: options.accounts.filter((a) => a.isActive).map((a) => `${a.name} (${a.currency})`),
      categories: options.categories
        .filter((c) => !c.archived && !c.isSystem)
        .map((c) => ({ name: c.name, type: c.type, subs: c.subcategories.filter((s) => !s.archived).map((s) => s.name) })),
      counterparties: options.counterparties.map((c) => c.name).slice(0, 400),
      departments: options.departments.filter((d) => d.isActive).map((d) => d.name),
    });
  } catch (e) {
    console.error("[finance-voice] AI tahlil ishlamadi, qoidali tahlil:", e instanceof Error ? e.message : e);
    return null;
  }
}

/** Ovoz/matn -> qoralama xabari. Hech narsa yozilmaydi, faqat qoralama saqlanadi. */
export async function startFinanceDraft(chatId: number, staff: StaffUser, text: string, source: "voice" | "text") {
  if (!staff.canWrite) {
    await sendMessage(chatId, "Sizda moliya yozuvlarini qo'shish ruxsati yo'q. Rahbarga murojaat qiling.");
    return;
  }
  const todayIso = tashkentToday();
  const options = await optionsForParse();
  const ai = await aiHints(text, options, todayIso);
  const draft = buildDraft({ text, options, ai, todayIso });

  if (!(draft.amount > 0)) {
    await sendMessage(chatId, "Summani tushunolmadim. Iltimos, summani aniq ayting, masalan: <i>500 ming so'm</i>.\n\n" + HELP_TEXT);
    return;
  }
  if (draft.amount > 1_000_000_000_000) {
    await sendMessage(chatId, "Summa juda katta ko'rindi. Iltimos, qayta tekshirib yuboring.");
    return;
  }

  const row = await prisma.telegramFinanceDraft.create({
    data: {
      userId: staff.id,
      chatId: String(chatId),
      source,
      sourceText: text.slice(0, 1000),
      payload: draft as unknown as object,
      expiresAt: new Date(Date.now() + DRAFT_TTL_MS),
    },
  });
  await sendMessage(chatId, draftText(draft, todayIso), { reply_markup: draftKeyboard(row.id, draft) });
}

// ── Tasdiqlash (sinovdan o'tkaziladigan yadro) ──────────────────

export interface DraftRow {
  id: string;
  userId: string;
  status: string;
  expiresAt: Date;
  payload: unknown;
}

export interface ConfirmDeps {
  getDraft(id: string): Promise<DraftRow | null>;
  /** PENDING -> CONFIRMING; faqat bitta chaqiruv uchun true (takroriy bosishdan himoya) */
  claim(id: string): Promise<boolean>;
  finish(id: string, status: "DONE" | "PENDING", paymentIds?: string[]): Promise<void>;
  canWrite(userId: string): Promise<boolean>;
  accountCurrency(accountId: string): Promise<string | null>;
  create(userId: string, body: CreatePaymentBody): Promise<{ id: string; seq: number; accountId: string | null; currency: string; amount: number; type: string; status: string; orderId: string | null }[]>;
  balanceOf(accountId: string): Promise<number | null>;
  log(userId: string, description: string): Promise<void>;
  after?(info: { counterpartyId: string | null; amount: number; currency: string; kind: Kind }): void;
  now(): Date;
}

export type ConfirmResult =
  | { ok: true; text: string; paymentIds: string[] }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN" | "DONE" | "BUSY" | "EXPIRED" | "INCOMPLETE" | "NO_PERMISSION" | "FAILED"; message: string };

export function bodyFromDraft(d: Draft): CreatePaymentBody {
  return createPaymentBody.parse({
    kind: d.kind,
    accountId: d.accountId,
    amount: d.amount,
    categoryId: d.categoryId ?? undefined,
    subcategoryId: d.subcategoryId ?? undefined,
    counterpartyId: d.counterpartyId ?? undefined,
    counterpartyName: d.counterpartyId ? undefined : (d.counterpartyName ?? undefined),
    description: d.description || undefined,
    date: d.date ?? undefined,
    department: d.departmentName ?? undefined,
  });
}

export async function confirmDraft(deps: ConfirmDeps, draftId: string, userId: string): Promise<ConfirmResult> {
  const row = await deps.getDraft(draftId);
  if (!row) return { ok: false, code: "NOT_FOUND", message: "Qoralama topilmadi." };
  if (row.userId !== userId) return { ok: false, code: "FORBIDDEN", message: "Bu qoralama sizniki emas." };
  if (row.status === "DONE") return { ok: false, code: "DONE", message: "Bu yozuv allaqachon kiritilgan." };
  if (row.status === "CONFIRMING") return { ok: false, code: "BUSY", message: "Yozilmoqda, kuting." };
  if (row.status !== "PENDING") return { ok: false, code: "NOT_FOUND", message: "Qoralama bekor qilingan." };
  if (row.expiresAt.getTime() < deps.now().getTime()) {
    return { ok: false, code: "EXPIRED", message: "Qoralama muddati o'tdi. Xabarni qayta yuboring." };
  }
  if (!(await deps.canWrite(userId))) {
    return { ok: false, code: "NO_PERMISSION", message: "Sizda moliya yozuvlarini qo'shish ruxsati yo'q." };
  }

  const d = row.payload as Draft;
  if (!d.kind) return { ok: false, code: "INCOMPLETE", message: "Avval kirim yoki chiqimni tanlang." };
  if (!d.accountId) return { ok: false, code: "INCOMPLETE", message: "Avval hisobni tanlang." };
  if (!(d.amount > 0) || !Number.isFinite(d.amount)) return { ok: false, code: "INCOMPLETE", message: "Summa noto'g'ri." };
  const accCur = await deps.accountCurrency(d.accountId);
  if (!accCur) return { ok: false, code: "INCOMPLETE", message: "Hisob topilmadi, qayta tanlang." };
  if (accCur !== d.currency) {
    return { ok: false, code: "INCOMPLETE", message: `Hisob valyutasi ${accCur}, summa ${d.currency}. Hisobni qayta tanlang.` };
  }

  if (!(await deps.claim(draftId))) {
    return { ok: false, code: "BUSY", message: "Bu yozuv allaqachon qayta ishlanmoqda yoki kiritilgan." };
  }

  try {
    const body = bodyFromDraft(d);
    const created = await deps.create(userId, body);
    const ids = created.map((p) => p.id);
    await deps.finish(draftId, "DONE", ids);
    const main = created[0];
    const kindLabel = d.kind === "IN" ? "kirim" : "chiqim";
    await deps.log(
      userId,
      `Telegram bot orqali operatsiya qo'shildi: ${kindLabel} ${d.amount} ${main.currency} (${created.map((p) => transactionNumber(p.seq)).join(", ")})`
    );
    deps.after?.({ counterpartyId: d.counterpartyId, amount: d.amount, currency: main.currency, kind: d.kind });
    const balance = main.accountId ? await deps.balanceOf(main.accountId) : null;
    const text =
      `✅ <b>Yozildi: ${escape(transactionNumber(main.seq))}</b>\n` +
      `${d.kind === "IN" ? "📥 Kirim" : "📤 Chiqim"}: <b>${fmtMoney(d.amount, main.currency)}</b>\n` +
      `🏦 ${escape(d.accountLabel ?? "")}` +
      (balance !== null ? `\n💼 Yangi balans: <b>${fmtMoney(balance, main.currency)}</b>` : "");
    return { ok: true, text, paymentIds: ids };
  } catch (e) {
    await deps.finish(draftId, "PENDING");
    const message =
      e instanceof ApiError
        ? e.message
        : e instanceof Error && e.name === "ZodError"
          ? "Ma'lumotlar noto'g'ri, qoralamani tekshiring."
          : "Yozishda xatolik. Qayta urinib ko'ring.";
    if (!(e instanceof ApiError)) console.error("[finance-voice] tasdiqlashda xato:", e);
    return { ok: false, code: "FAILED", message };
  }
}

const defaultDeps: ConfirmDeps = {
  getDraft: (id) => prisma.telegramFinanceDraft.findUnique({ where: { id } }),
  claim: async (id) => (await prisma.telegramFinanceDraft.updateMany({ where: { id, status: "PENDING" }, data: { status: "CONFIRMING" } })).count === 1,
  finish: async (id, status, paymentIds) => {
    await prisma.telegramFinanceDraft.update({ where: { id }, data: { status, ...(paymentIds ? { paymentIds } : {}) } });
  },
  canWrite: async (userId) => hasPermission(await buildSession(userId), "finance.write"),
  accountCurrency: async (id) => (await prisma.account.findUnique({ where: { id }, select: { currency: true } }))?.currency ?? null,
  create: (userId, body) => createPayments(userId, body),
  balanceOf: async (id) => (await prisma.account.findUnique({ where: { id }, select: { balanceCache: true } }))?.balanceCache ?? null,
  log: (userId, description) => logFinance(userId, "CREATE", description).then(() => undefined),
  after: (info) => {
    if (info.kind === "IN" && info.counterpartyId) {
      notifyClientAboutPayment(info.counterpartyId, info.amount, info.currency, undefined).catch(() => {});
    }
  },
  now: () => new Date(),
};

// ── Callback (tugmalar) ─────────────────────────────────────────

type CbQuery = { id: string; from: { id: number }; data?: string; message?: { message_id: number; chat: { id: number } } };

async function show(q: CbQuery, d: Draft, id: string) {
  if (!q.message) return;
  await editMessageText(q.message.chat.id, q.message.message_id, draftText(d, tashkentToday()), { reply_markup: draftKeyboard(id, d) });
}

/** fd:<id>:<op>... tugmalari. true - bu bizning tugma edi. */
export async function handleFinanceCallback(q: CbQuery): Promise<boolean> {
  const data = q.data ?? "";
  if (!data.startsWith("fd:")) return false;
  const [, id, op, a, b] = data.split(":");

  const staff = await findStaffByTelegramId(q.from.id);
  if (!staff) {
    await answerCallbackQuery(q.id, "Siz tizim xodimi sifatida topilmadingiz");
    return true;
  }
  const row = id ? await prisma.telegramFinanceDraft.findUnique({ where: { id } }) : null;
  if (!row || row.userId !== staff.id) {
    await answerCallbackQuery(q.id, "Qoralama topilmadi");
    return true;
  }
  const chatId = q.message?.chat.id;
  const msgId = q.message?.message_id;
  const closeMsg = async (text: string) => {
    if (chatId && msgId) await editMessageText(chatId, msgId, text, { reply_markup: { inline_keyboard: [] } }).catch(() => {});
  };

  if (op === "ok") {
    const res = await confirmDraft(defaultDeps, id, staff.id);
    if (res.ok) {
      await answerCallbackQuery(q.id, "Yozildi");
      await closeMsg(res.text);
    } else {
      await answerCallbackQuery(q.id, res.message.slice(0, 190));
      if (res.code === "FAILED" || res.code === "INCOMPLETE") {
        if (chatId) await sendMessage(chatId, `❗ ${escape(res.message)}`).catch(() => {});
      } else if (res.code === "EXPIRED" || res.code === "DONE" || res.code === "NOT_FOUND") {
        await closeMsg(`ℹ️ ${escape(res.message)}`);
      }
    }
    return true;
  }

  if (row.status !== "PENDING" || row.expiresAt < new Date()) {
    await answerCallbackQuery(q.id, row.status === "DONE" ? "Bu yozuv allaqachon kiritilgan" : "Qoralama muddati o'tgan yoki bekor qilingan");
    await closeMsg(row.status === "DONE" ? "ℹ️ Bu yozuv allaqachon kiritilgan." : "ℹ️ Qoralama yopilgan. Xabarni qayta yuboring.");
    return true;
  }

  if (op === "no") {
    await prisma.telegramFinanceDraft.updateMany({ where: { id, status: "PENDING" }, data: { status: "CANCELLED" } });
    await answerCallbackQuery(q.id, "Bekor qilindi");
    await closeMsg("❌ Bekor qilindi. Hech narsa yozilmadi.");
    return true;
  }

  const d = row.payload as unknown as Draft;
  const save = (next: Draft) => prisma.telegramFinanceDraft.update({ where: { id }, data: { payload: next as unknown as object } });

  if (op === "k" && (a === "i" || a === "o")) {
    const kind: Kind = a === "i" ? "IN" : "OUT";
    d.kind = kind;
    const options = await optionsForParse();
    const wantType = kind === "IN" ? "income" : "expense";
    const cats = options.categories.filter((c) => !c.archived && !c.isSystem && c.type === wantType);
    if (d.categoryId && !cats.some((c) => c.id === d.categoryId)) {
      d.categoryId = null;
      d.subcategoryId = null;
      d.categoryLabel = null;
    }
    d.lists.c = cats.slice(0, 12).map((c) => ({ id: c.id, label: c.name }));
    await save(d);
    await answerCallbackQuery(q.id);
    await show(q, d, id);
    return true;
  }

  if (op === "L" && (a === "a" || a === "c" || a === "p")) {
    if (d.lists[a].length === 0) {
      await answerCallbackQuery(q.id, a === "a" ? `${d.currency} valyutasida hisob yo'q` : "Ro'yxat bo'sh");
      return true;
    }
    await answerCallbackQuery(q.id);
    if (chatId && msgId) {
      await editMessageText(chatId, msgId, `${LIST_TITLE[a]}\n\n${draftText(d, tashkentToday())}`, { reply_markup: listKeyboard(id, a, d) });
    }
    return true;
  }

  if (op === "s" && (a === "a" || a === "c" || a === "p")) {
    const cand = d.lists[a][Number(b)];
    if (!cand) {
      await answerCallbackQuery(q.id, "Tanlov topilmadi");
      return true;
    }
    if (a === "a") {
      d.accountId = cand.id;
      d.accountLabel = cand.label;
    } else if (a === "c") {
      d.categoryId = cand.id;
      d.subcategoryId = cand.subId ?? null;
      d.categoryLabel = cand.label;
    } else {
      d.counterpartyId = cand.id;
      d.counterpartyName = cand.label;
    }
    await save(d);
    await answerCallbackQuery(q.id, "Tanlandi");
    await show(q, d, id);
    return true;
  }

  if (op === "x" && (a === "c" || a === "p")) {
    if (a === "c") {
      d.categoryId = null;
      d.subcategoryId = null;
      d.categoryLabel = null;
    } else {
      d.counterpartyId = null;
      d.counterpartyName = null;
    }
    await save(d);
    await answerCallbackQuery(q.id, "Tozalandi");
    await show(q, d, id);
    return true;
  }

  if (op === "b") {
    await answerCallbackQuery(q.id);
    await show(q, d, id);
    return true;
  }

  await answerCallbackQuery(q.id);
  return true;
}

export { HELP_TEXT };
