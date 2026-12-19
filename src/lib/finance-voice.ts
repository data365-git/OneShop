// Telegram bot: ovozli/matnli kirim-chiqim. Server qismi.
// Pul yozuvi FAQAT "Tasdiqlash" bosilganda va web'dagi "Yangi to'lov" bilan
// bir xil mantiq (createPayments -> applyPaymentChange, balanceCache, audit) orqali yaratiladi.

import { prisma } from "@/lib/prisma";
import { buildSession, hasPermission } from "@/lib/auth";
import { ApiError } from "@/lib/api";
import { createPaymentBody, createPayments, logFinance, type CreatePaymentBody } from "@/lib/finance";
import { EFFECTIVE_PAYMENT_WHERE, directionOf, tashkentDayStart, transactionNumber, tashkentToday } from "@/lib/finance-core";
import { loadFinanceOptions } from "@/lib/finance-options";
import { staffKeyboard } from "@/lib/bot/menus";
import { notifyPayment } from "@/lib/finance-notify";
import { parseFinanceText, isGeminiConfigured } from "@/lib/gemini";
import {
  HELP_TEXT,
  INPUT_PROMPT,
  LIST_TITLE,
  addDays,
  buildDraft,
  dateKeyboard,
  dateLabel,
  detectAmount,
  detectCurrency,
  detectKind,
  draftKeyboard,
  draftText,
  fmtMoney,
  listKeyboard,
  pickBest,
  resolveAccount,
  type AiHints,
  type Draft,
  type DraftInput,
  type Kind,
  type Options,
} from "@/lib/finance-voice-core";
import { answerCallbackQuery, appUrl, editMessageText, editOrSend, escape, sendMessage, type InlineMarkup } from "@/lib/telegram";

export const DRAFT_TTL_MS = 30 * 60 * 1000;

export interface StaffUser {
  id: string;
  name: string;
  canWrite: boolean;
  canRead: boolean;
  /** Akkaunt vaqtincha bloklangan (xato kodlar / "Bu men emasman"): "ruxsat yo'q" deb adashtirmaslik uchun */
  locked?: boolean;
}

/** Telegram ID -> tizim xodimi (User.telegramChatId), finance.write ruxsati bilan. */
export async function findStaffByTelegramId(tgId: number): Promise<StaffUser | null> {
  const u = await prisma.user.findFirst({
    where: { telegramChatId: String(tgId), isActive: true },
    select: { id: true, name: true, lockedUntil: true },
  });
  if (!u) return null;
  if (u.lockedUntil && u.lockedUntil > new Date()) return { id: u.id, name: u.name, canWrite: false, canRead: false, locked: true };
  const session = await buildSession(u.id);
  return { id: u.id, name: u.name, canWrite: hasPermission(session, "finance.write"), canRead: hasPermission(session, "finance.read") };
}

/** Matnda summa bor-yo'qligi. */
export function hasAmountInText(text: string): boolean {
  return detectAmount(text) !== null;
}

/** Matn moliyaviy xabarga o'xshaydimi (summa + yo'nalish)? Kontragent rolidagi odamni adashtirmaslik uchun. */
export function looksFinancial(text: string): boolean {
  return detectAmount(text) !== null && detectKind(text) !== null;
}

// Ovozli xabar har safar 5 ta so'rov bilan ro'yxat yig'masin (OS-092): 30 soniyalik kesh.
const OPTIONS_TTL_MS = 30_000;
let optionsCache: { at: number; value: Promise<Options> } | null = null;

export function optionsForParse(): Promise<Options> {
  const now = Date.now();
  if (optionsCache && now - optionsCache.at < OPTIONS_TTL_MS) return optionsCache.value;
  const value = loadOptionsUncached();
  optionsCache = { at: now, value };
  // Xato keshda qolib ketmasin
  value.catch(() => {
    if (optionsCache?.value === value) optionsCache = null;
  });
  return value;
}

/** Testlar va yangi ma'lumot kiritilgandan keyin */
export function clearOptionsCache() {
  optionsCache = null;
}

async function loadOptionsUncached(): Promise<Options> {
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

export const NO_WRITE = "Sizda moliya yozuvlarini qo'shish ruxsati yo'q. Rahbarga murojaat qiling.";
export const LOCKED_MSG = "Akkauntingiz vaqtincha bloklangan. Rahbar ERPda blokni ochgach qayta urinib ko'ring.";
/** Ruxsat yo'qmi yoki akkaunt bloklanganmi - shunga mos xabar */
export const noWriteText = (staff: Pick<StaffUser, "locked">) => (staff.locked ? LOCKED_MSG : NO_WRITE);

/**
 * Ovoz/matn -> qoralama xabari. Hech narsa yozilmaydi, faqat qoralama saqlanadi.
 * progress - "eshityapman" xabari: qoralama aynan o'shaning o'rniga chiqadi (chat to'lib ketmaydi).
 */
export async function startFinanceDraft(
  chatId: number,
  staff: StaffUser,
  text: string,
  source: "voice" | "text",
  progress?: number,
  preloaded?: Promise<Options>,
  /** Ovoz yo'lida AI takliflari transkripsiya bilan birga kelgan: ikkinchi LLM chaqiruvi kerak emas (OS-092) */
  precomputedAi?: AiHints | null
) {
  const reply = (t: string, markup?: InlineMarkup) => editOrSend(chatId, progress, t, markup);
  const heard = source === "voice" ? `🎙 <i>${escape(text.slice(0, 600))}</i>\n\n` : "";
  if (!staff.canWrite) {
    await reply(noWriteText(staff));
    return;
  }
  const todayIso = tashkentToday();
  const options = await (preloaded ?? optionsForParse());
  const ai = precomputedAi !== undefined ? precomputedAi : await aiHints(text, options, todayIso);
  const draft = buildDraft({ text, options, ai, todayIso });

  if (!(draft.amount > 0)) {
    await reply(heard + "Summani tushunolmadim. Summasi bilan qayta yuboring, masalan: <i>kassadan 500 ming so'm transportga to'ladim</i>.");
    return;
  }
  if (draft.amount > 1_000_000_000_000) {
    await reply(heard + "Summa juda katta ko'rindi. Iltimos, qayta tekshirib yuboring.");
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
  draft.msg = await reply(heard + draftText(draft, todayIso), draftKeyboard(row.id, draft));
  await prisma.telegramFinanceDraft.update({ where: { id: row.id }, data: { payload: draft as unknown as object } });
}

/** Qoralama tugmasidan keyin yozilgan/aytilgan qiymat. true - matn qoralamaga tegishli edi. */
export async function handleDraftInput(chatId: number, staff: StaffUser, text: string): Promise<boolean> {
  const row = await prisma.telegramFinanceDraft.findFirst({
    where: { userId: staff.id, status: "PENDING", expiresAt: { gt: new Date() }, payload: { path: ["wait"], string_contains: "" } },
    orderBy: { updatedAt: "desc" },
  });
  const d = row?.payload as unknown as Draft | undefined;
  if (!row || !d?.wait) return false;
  const field = d.wait;
  let note = "";
  // To'liq yangi gap ("kassadan 500 ming transportga to'ladim") - eski qoralamaga emas, yangisiga
  if (field !== "note" && looksFinancial(text) && text.trim().split(/\s+/).length >= 5) {
    d.wait = null;
    await saveDraftRow(row.id, d);
    return false;
  }

  if (field === "amount") {
    const amount = detectAmount(text);
    if (!amount || amount > 1_000_000_000_000) {
      await sendMessage(chatId, "Summani tushunolmadim. " + INPUT_PROMPT.amount);
      return true;
    }
    d.amount = amount;
    const cur = detectCurrency(text);
    if (cur && cur !== d.currency) {
      const acc = resolveAccount((await optionsForParse()).accounts, cur, null, "");
      d.currency = cur;
      d.currencyStated = true;
      d.accountId = acc.account?.id ?? null;
      d.accountLabel = acc.account ? `${acc.account.name} (${acc.account.currency})` : null;
      d.lists.a = acc.candidates.slice(0, 10).map((a) => ({ id: a.id, label: `${a.name} (${a.currency})` }));
    }
  } else if (field === "party") {
    const query = text.trim().slice(0, 200);
    const found = pickBest(query, (await optionsForParse()).counterparties);
    if (found.status === "ambiguous") {
      d.lists.p = found.candidates.map((c) => ({ id: c.id, label: c.name }));
      d.wait = null;
      await saveDraftRow(row.id, d);
      await sendMessage(chatId, "👤 Bir nechta o'xshash ism bor, birini tanlang:", { reply_markup: listKeyboard(row.id, "p", d) });
      return true;
    }
    d.counterpartyId = found.status === "match" ? found.item.id : null;
    d.counterpartyName = found.status === "match" ? found.item.name : query;
    if (found.status === "none") note = "ℹ️ Bu ism ro'yxatda yo'q - matn sifatida yoziladi, balansga ta'sir qilmaydi.\n\n";
  } else {
    d.description = text.trim().slice(0, 300);
  }

  d.wait = null;
  // Yangi xabar pastga tushadi, eski qoralamaning tugmalari olib tashlanadi - bitta faol qoralama qoladi
  const old = d.msg;
  // Avval baza, keyin ekran: ekranda yangi summa turib, tugma eskisini yozib yuborishi mumkin emas
  await saveDraftRow(row.id, d);
  d.msg = (await sendMessage(chatId, note + draftText(d, tashkentToday()), { reply_markup: draftKeyboard(row.id, d) })).message_id;
  await saveDraftRow(row.id, d);
  if (old) await editMessageText(chatId, old, "✏️ Qoralama o'zgartirildi - yangisi pastda.", { reply_markup: { inline_keyboard: [] } }).catch(() => {});
  return true;
}

const saveDraftRow = (id: string, d: Draft) =>
  prisma.telegramFinanceDraft.update({ where: { id }, data: { payload: d as unknown as object } });

// ── Xodim menyusi (faqat o'qish) ────────────────────────────────

export async function sendAccounts(chatId: number, staff: StaffUser) {
  if (!staff.canRead) return sendMessage(chatId, "Sizda moliyani ko'rish ruxsati yo'q.", { reply_markup: staffKeyboard });
  const rows = await prisma.account.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  if (!rows.length) return sendMessage(chatId, "Faol hisoblar yo'q.", { reply_markup: staffKeyboard });
  const total: Record<string, number> = {};
  for (const a of rows) total[a.currency] = (total[a.currency] ?? 0) + a.balanceCache;
  return sendMessage(
    chatId,
    `💼 <b>Hisoblar</b>\n\n${rows.map((a) => `${a.type === "CASH" ? "💵" : "🏦"} ${escape(a.name)}: <b>${fmtMoney(a.balanceCache, a.currency)}</b>`).join("\n")}` +
      `\n\nJami: ${Object.entries(total).map(([c, v]) => `<b>${fmtMoney(v, c)}</b>`).join(" + ")}`,
    { reply_markup: staffKeyboard }
  );
}

export async function sendToday(chatId: number, staff: StaffUser) {
  if (!staff.canRead) return sendMessage(chatId, "Sizda moliyani ko'rish ruxsati yo'q.", { reply_markup: staffKeyboard });
  const since = tashkentDayStart(tashkentToday());
  const rows = await prisma.payment.findMany({
    where: { date: { gte: since }, type: { not: "TRANSFER" }, ...EFFECTIVE_PAYMENT_WHERE },
    orderBy: { createdAt: "desc" },
    include: { account: { select: { name: true } } },
    take: 200,
  });
  if (!rows.length) return sendMessage(chatId, "🧾 Bugun hali yozuv yo'q.", { reply_markup: staffKeyboard });
  const sum = { IN: {} as Record<string, number>, OUT: {} as Record<string, number> };
  for (const p of rows) {
    const k = directionOf(p.type) === "IN" ? "IN" : "OUT";
    sum[k][p.currency] = (sum[k][p.currency] ?? 0) + p.amount;
  }
  const fmt = (o: Record<string, number>) => Object.entries(o).map(([c, v]) => fmtMoney(v, c)).join(" + ") || "0";
  return sendMessage(
    chatId,
    `🧾 <b>Bugungi yozuvlar: ${rows.length} ta</b>\n📥 Kirim: <b>${fmt(sum.IN)}</b>\n📤 Chiqim: <b>${fmt(sum.OUT)}</b>\n\n` +
      rows
        .slice(0, 12)
        .map((p) => `${directionOf(p.type) === "IN" ? "📥" : "📤"} ${fmtMoney(p.amount, p.currency)} - ${escape((p.counterpartyNameSnapshot || p.description || p.account?.name || "").slice(0, 60))}`)
        .join("\n") +
      (rows.length > 12 ? `\n… yana ${rows.length - 12} ta` : ""),
    { reply_markup: staffKeyboard }
  );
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
  if (row.status === "CONFIRMING") return { ok: false, code: "BUSY", message: "Yozilmoqda. Bir daqiqadan keyin ham o'zgarmasa, ERPda Tranzaksiyalarni tekshiring." };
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

  let created: Awaited<ReturnType<ConfirmDeps["create"]>>;
  try {
    created = await deps.create(userId, bodyFromDraft(d));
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

  // Pul YOZILDI. Shu nuqtadan keyingi xato qoralamani qayta ochmasligi shart - aks holda ikkinchi
  // bosish ikkinchi to'lovni yaratardi. Status CONFIRMING'da qolsa ham takror yozilmaydi.
  const ids = created.map((p) => p.id);
  const main = created[0];
  const safe = async <T>(what: string, job: () => Promise<T>): Promise<T | null> => {
    try {
      return await job();
    } catch (e) {
      console.error(`[finance-voice] ${what}:`, e);
      return null;
    }
  };
  await safe("qoralama yopilmadi", () => deps.finish(draftId, "DONE", ids));
  {
    const kindLabel = d.kind === "IN" ? "kirim" : "chiqim";
    await safe("jurnal", () =>
      deps.log(
        userId,
        `Telegram bot orqali operatsiya qo'shildi: ${kindLabel} ${d.amount} ${main.currency} (${created.map((p) => transactionNumber(p.seq)).join(", ")})`
      )
    );
    deps.after?.({ counterpartyId: d.counterpartyId, amount: d.amount, currency: main.currency, kind: d.kind });
    const balance = main.accountId ? await safe("balans", () => deps.balanceOf(main.accountId!)) : null;
    const text =
      `✅ <b>Yozildi: ${escape(transactionNumber(main.seq))}</b>\n` +
      `${d.kind === "IN" ? "📥 Kirim" : "📤 Chiqim"}: <b>${fmtMoney(d.amount, main.currency)}</b>\n` +
      (d.counterpartyName ? `👤 ${escape(d.counterpartyName)}\n` : "") +
      (d.categoryLabel ? `📂 ${escape(d.categoryLabel)}\n` : "") +
      (d.date && d.date !== tashkentToday() ? `📅 ${dateLabel(d.date, tashkentToday())}\n` : "") +
      `🏦 ${escape(d.accountLabel ?? "")}` +
      (balance !== null ? `\n💼 Yangi balans: <b>${fmtMoney(balance, main.currency)}</b>` : "");
    return { ok: true, text, paymentIds: ids };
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
    if (info.counterpartyId) {
      notifyPayment({ counterpartyId: info.counterpartyId, kind: info.kind, amount: info.amount, currency: info.currency }).catch((e) =>
        console.error("[finance-voice] kontragentga xabar:", e)
      );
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
  const closeMsg = async (text: string, markup?: InlineMarkup) => {
    if (chatId) await editOrSend(chatId, msgId, text, markup).catch(() => {});
  };
  // Bloklangan ("Bu men emasman") yoki ruxsati olingan xodim eski qoralama bilan ham yozolmaydi
  if (!staff.canWrite) {
    await answerCallbackQuery(q.id, noWriteText(staff), true);
    return true;
  }

  if (op === "ok") {
    const res = await confirmDraft(defaultDeps, id, staff.id);
    if (res.ok) {
      await answerCallbackQuery(q.id, "Yozildi");
      const url = appUrl("/moliya/tranzaksiyalar");
      await closeMsg(res.text, url ? { inline_keyboard: [[{ text: "🔎 ERPda ko'rish", url }]] } : undefined);
    } else {
      // Xato ekranda oynacha bo'lib chiqadi, qoralama va tugmalari joyida qoladi
      await answerCallbackQuery(q.id, res.message, true);
      if (res.code === "EXPIRED" || res.code === "DONE" || res.code === "NOT_FOUND") {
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
  if (msgId) d.msg = msgId;
  d.wait = null;
  const save = (next: Draft) => saveDraftRow(id, next);

  if (op === "e" && (a === "amount" || a === "party" || a === "note")) {
    d.wait = a as DraftInput;
    await save(d);
    await answerCallbackQuery(q.id);
    if (chatId && msgId) {
      await editMessageText(chatId, msgId, `${draftText(d, tashkentToday())}\n\n${INPUT_PROMPT[a]}`, {
        reply_markup: { inline_keyboard: [[{ text: "⬅️ Orqaga", callback_data: `fd:${id}:b` }]] },
      });
    }
    return true;
  }

  if (op === "D") {
    await answerCallbackQuery(q.id);
    if (chatId && msgId) {
      await editMessageText(chatId, msgId, `📅 Sanani tanlang\n\n${draftText(d, tashkentToday())}`, { reply_markup: dateKeyboard(id, tashkentToday()) });
    }
    return true;
  }

  if (op === "d") {
    const ago = Number(a);
    if (Number.isInteger(ago) && ago >= 0 && ago <= 31) d.date = addDays(tashkentToday(), -ago);
    await save(d);
    await answerCallbackQuery(q.id, "Sana tanlandi");
    await show(q, d, id);
    return true;
  }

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
    await save(d);
    await answerCallbackQuery(q.id);
    await show(q, d, id);
    return true;
  }

  await answerCallbackQuery(q.id);
  return true;
}

export { HELP_TEXT };
