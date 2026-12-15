// Telegram Bot API mijozi (buyurtma boti). Bot API 10.5 gacha bo'lgan imkoniyatlar:
// rangli tugmalar (style), vidjetlar (sendWidget), nusxalash tugmasi (copy_text).
//
// Ishonchlilik qoidalari:
//  - har so'rovga vaqt chegarasi bor (Telegram osilib qolsa ERP kutib qolmaydi);
//  - 429 (juda tez) javobida Telegram aytgan vaqtni kutib qayta yuboriladi;
//  - "message is not modified" xato emas;
//  - xato matniga bot tokeni hech qachon tushmaydi.

const TOKEN = process.env.TELEGRAM_BOT_TOKEN ?? "";
// TELEGRAM_API_BASE - faqat lokal sinov uchun (soxta Telegram serveri).
// Production'da belgilanmaydi, shuning uchun haqiqiy Telegram ishlatiladi.
const API_ROOT = process.env.TELEGRAM_API_BASE || "https://api.telegram.org";
const GROUP_CHAT_ID = process.env.TELEGRAM_GROUP_CHAT_ID ?? "";

const TIMEOUT_MS = 10_000;
const FILE_TIMEOUT_MS = 20_000;
/** Shundan uzoq kutish so'ralsa - kutmaymiz, xato qaytaramiz */
const MAX_RETRY_AFTER_S = 8;
const MAX_ATTEMPTS = 3;
const MAX_TEXT = 4096;

export function isTelegramConfigured() {
  return !!TOKEN;
}
export function isGroupConfigured() {
  return !!GROUP_CHAT_ID;
}
export function isGroupChat(chatId: number | string) {
  return !!GROUP_CHAT_ID && String(chatId) === GROUP_CHAT_ID;
}

export class TelegramError extends Error {
  constructor(
    readonly method: string,
    readonly code: number,
    readonly description: string
  ) {
    super(`Telegram ${method}: ${code} ${description}`);
    this.name = "TelegramError";
  }
  /** Foydalanuvchi botni bloklagan yoki akkaunt o'chirilgan */
  get unreachable() {
    return this.code === 403 || /chat not found|user is deactivated/i.test(this.description);
  }
}

interface ApiResponse {
  ok: boolean;
  result?: unknown;
  error_code?: number;
  description?: string;
  parameters?: { retry_after?: number };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function call<T = unknown>(method: string, body: Record<string, unknown>): Promise<T> {
  if (!TOKEN) throw new TelegramError(method, 0, "TELEGRAM_BOT_TOKEN o'rnatilmagan");
  for (let attempt = 1; ; attempt++) {
    let data: ApiResponse;
    try {
      const res = await fetch(`${API_ROOT}/bot${TOKEN}/${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      data = (await res.json().catch(() => ({ ok: false, error_code: res.status, description: res.statusText }))) as ApiResponse;
    } catch (e) {
      // Javob kelmadi: xabar yetgan bo'lishi ham mumkin, shuning uchun qayta yubormaymiz (ikki marta ketmasin)
      const timedOut = e instanceof Error && e.name === "TimeoutError";
      throw new TelegramError(method, 0, timedOut ? "javob bermadi (timeout)" : "tarmoq xatosi");
    }
    if (data.ok) return data.result as T;
    const wait = data.parameters?.retry_after;
    if (data.error_code === 429 && wait !== undefined && wait <= MAX_RETRY_AFTER_S && attempt < MAX_ATTEMPTS) {
      await sleep(wait * 1000 + 100);
      continue;
    }
    throw new TelegramError(method, data.error_code ?? 0, data.description ?? "noma'lum xato");
  }
}

// ── Tugmalar ────────────────────────────────────────────────────

/** Rang: primary - asosiy harakat, success - tasdiqlash, danger - bekor qilish. Eski ilovalar e'tiborsiz qoldiradi. */
export type ButtonStyle = "primary" | "success" | "danger";
export interface InlineButton {
  text: string;
  callback_data?: string;
  url?: string;
  copy_text?: { text: string };
  style?: ButtonStyle;
}
export interface InlineMarkup {
  inline_keyboard: InlineButton[][];
}
export interface ReplyMarkup {
  keyboard: { text: string; request_contact?: boolean; style?: ButtonStyle }[][];
  resize_keyboard?: boolean;
  one_time_keyboard?: boolean;
  is_persistent?: boolean;
  input_field_placeholder?: string;
}

export const NO_BUTTONS: InlineMarkup = { inline_keyboard: [] };

// ── Xabarlar ────────────────────────────────────────────────────

export interface SentMessage {
  message_id: number;
}

/**
 * Uzun HTML matnni xavfsiz qisqartiradi: faqat butun qatorlar qoladi. Bizning xabarlarda
 * teglar qator ichida ochilib-yopiladi, shuning uchun HTML buzilmaydi.
 */
export function clip(html: string): string {
  if (html.length <= MAX_TEXT) return html;
  const tail = "\n…";
  const cut = html.lastIndexOf("\n", MAX_TEXT - tail.length);
  if (cut > 0) return html.slice(0, cut) + tail;
  return escape(unescapeTags(html).slice(0, 3500)) + tail;
}
const unescapeTags = (s: string) =>
  s.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

export function sendMessage(chatId: number | string, text: string, extra?: Record<string, unknown>) {
  return call<SentMessage>("sendMessage", {
    chat_id: chatId,
    text: clip(text),
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    ...extra,
  });
}

export async function editMessageText(
  chatId: number | string,
  messageId: number,
  text: string,
  extra?: Record<string, unknown>
) {
  try {
    await call("editMessageText", {
      chat_id: chatId,
      message_id: messageId,
      text: clip(text),
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      ...extra,
    });
  } catch (e) {
    if (e instanceof TelegramError && /not modified/i.test(e.description)) return;
    throw e;
  }
}

/** Tahrirlaydi; bo'lmasa (xabar o'chirilgan, vidjet, juda eski) yangi xabar yuboradi. Xabar id'sini qaytaradi. */
export async function editOrSend(
  chatId: number | string,
  messageId: number | undefined,
  text: string,
  markup?: InlineMarkup
): Promise<number> {
  if (messageId) {
    try {
      await editMessageText(chatId, messageId, text, { reply_markup: markup ?? NO_BUTTONS });
      return messageId;
    } catch (e) {
      if (!(e instanceof TelegramError) || e.unreachable || e.code === 429) throw e;
    }
  }
  return (await sendMessage(chatId, text, markup ? { reply_markup: markup } : undefined)).message_id;
}

/** Tugma bosilganda javob. Muddati o'tgan bo'lsa (query is too old) jim o'tadi - asosiy ish to'xtamaydi. */
export async function answerCallbackQuery(callbackQueryId: string, text?: string, alert = false) {
  await call("answerCallbackQuery", {
    callback_query_id: callbackQueryId,
    ...(text ? { text: text.slice(0, 200), show_alert: alert } : {}),
  }).catch((e) => console.warn("[telegram]", e instanceof Error ? e.message : e));
}

/** "yozmoqda..." belgisi (5 soniya turadi). Xatosi muhim emas. */
export function sendTyping(chatId: number | string) {
  void call("sendChatAction", { chat_id: chatId, action: "typing" }).catch(() => {});
}

/**
 * Guruhga avtomatik xabar (buyurtma tayyor, yetkazildi, xomashyo yetmadi...).
 * Fonda ketadi: Telegram sekin bo'lsa ham ERPdagi xodim kutib qolmaydi.
 * Guruh sozlanmagan bo'lsa jim o'tadi.
 */
export function notifyGroup(text: string): void {
  if (!GROUP_CHAT_ID || !TOKEN) return;
  void sendMessage(GROUP_CHAT_ID, text).catch((e) => console.error("[telegram] guruhga yuborilmadi:", e instanceof Error ? e.message : e));
}

/** Telegram'ga yuklangan faylni (ovozli xabar) Buffer qilib qaytaradi. */
export async function downloadTelegramFile(fileId: string): Promise<Buffer> {
  const file = await call<{ file_path?: string }>("getFile", { file_id: fileId });
  if (!file.file_path) throw new TelegramError("getFile", 0, "fayl yo'li kelmadi");
  let res: Response;
  try {
    res = await fetch(`${API_ROOT}/file/bot${TOKEN}/${file.file_path}`, { signal: AbortSignal.timeout(FILE_TIMEOUT_MS) });
  } catch {
    throw new TelegramError("file", 0, "fayl yuklanmadi (tarmoq)");
  }
  if (!res.ok) throw new TelegramError("file", res.status, "fayl yuklanmadi");
  return Buffer.from(await res.arrayBuffer());
}

// ── Vidjetlar (Bot API 10.4) ────────────────────────────────────

export function sendWidget(
  chatId: number | string,
  w: { html: string; chatData: string; caption: string; allowQueries?: boolean; markup?: InlineMarkup }
) {
  return call<SentMessage>("sendWidget", {
    chat_id: chatId,
    html: w.html,
    chat_data: w.chatData,
    caption: w.caption,
    parse_mode: "HTML",
    allow_queries: !!w.allowQueries,
    ...(w.markup ? { reply_markup: w.markup } : {}),
  });
}

export async function editWidget(chatId: number | string, messageId: number, chatData: string, caption: string, markup?: InlineMarkup) {
  const ignore = (e: unknown) => {
    if (e instanceof TelegramError && /not modified/i.test(e.description)) return;
    throw e;
  };
  await call("editMessageWidgetData", { chat_id: chatId, message_id: messageId, chat_data: chatData }).catch(ignore);
  await call("editMessageCaption", {
    chat_id: chatId,
    message_id: messageId,
    caption,
    parse_mode: "HTML",
    reply_markup: markup ?? NO_BUTTONS,
  }).catch(ignore);
}

/** Vidjet so'roviga javob - 15 soniya ichida, ko'pi bilan 1024 bayt */
export async function answerWidgetQuery(id: string, data?: string) {
  await call("answerWidgetQuery", { widget_query_id: id, ...(data ? { data } : {}) }).catch((e) =>
    console.warn("[telegram]", e instanceof Error ? e.message : e)
  );
}

// ── Webhook va menyu ────────────────────────────────────────────

/** Bot qabul qiladigan update turlari. Yangi tur qo'shilsa webhook qayta o'rnatilishi kerak (ensureWebhook). */
export const ALLOWED_UPDATES = ["message", "callback_query", "widget_query", "my_chat_member"];

export interface WebhookInfo {
  url?: string;
  pending_update_count?: number;
  last_error_date?: number;
  last_error_message?: string;
  allowed_updates?: string[];
}

export function setWebhook(url: string, secretToken?: string) {
  return call("setWebhook", {
    url,
    ...(secretToken ? { secret_token: secretToken } : {}),
    allowed_updates: ALLOWED_UPDATES,
  });
}

export function getWebhookInfo() {
  return call<WebhookInfo>("getWebhookInfo", {});
}

/** "/" menyusi - shaxsiy chatda ko'rinadi */
export function setCommands() {
  return call("setMyCommands", {
    commands: [
      { command: "menyu", description: "Asosiy menyu" },
      { command: "yordam", description: "Nima qila olaman?" },
      { command: "start", description: "Qaytadan boshlash / raqamni ulash" },
    ],
    scope: { type: "all_private_chats" },
  });
}

/**
 * Server ishga tushganda: webhook o'rnatilgan, lekin yangi update turlari (masalan vidjet so'rovi)
 * ro'yxatda bo'lmasa - AYNAN O'SHA manzilga qayta o'rnatadi. Webhook umuman o'rnatilmagan bo'lsa
 * tegmaydi: buni rahbar Sozlamalardan qiladi.
 */
export async function ensureWebhook(): Promise<"ok" | "updated" | "none"> {
  const info = await getWebhookInfo();
  if (!info.url) return "none";
  const have = new Set(info.allowed_updates ?? []);
  if (ALLOWED_UPDATES.every((u) => have.has(u))) return "ok";
  await setWebhook(info.url, process.env.TELEGRAM_WEBHOOK_SECRET);
  await setCommands();
  return "updated";
}

/** Telegram HTML uchun ekranlash */
export function escape(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** ERP manzili (tugmadagi havolalar uchun). Aniqlanmasa - null, tugma chiqmaydi. */
export function appUrl(path: string): string | null {
  const base = process.env.APP_URL || (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : "");
  return /^https:\/\//.test(base) ? base.replace(/\/$/, "") + path : null;
}
