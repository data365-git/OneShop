import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
export { escapeHtml } from "@/lib/security/format";

/**
 * Ikki bosqichli kirish boti (@mardonbek_2fa_bot) va kirish bosqichi
 * yordamchilari. Qoidalar (kimdan kod so'raladi, urinishlar, blok,
 * ogohlantirishlar) - lib/security/service.ts.
 *
 * Buyurtma boti (TELEGRAM_BOT_TOKEN, lib/telegram.ts) bilan aloqasi yo'q:
 * bu alohida bot, alohida token.
 *
 * Kirish jarayoni - LoginChallenge qatori, uning id'si httpOnly cookie'da:
 * sahifa qayta yuklansa ham bosqich saqlanadi.
 *
 * Env:
 *   TWO_FA_BOT_TOKEN     - bot tokeni (faqat serverda)
 *   TWO_FA_GROUP_CHAT_ID - ixtiyoriy guruh: kod nusxasi va ogohlantirishlar
 *   TWO_FA_BOT_USERNAME  - ixtiyoriy, standart: mardonbek_2fa_bot
 */

export const LOGIN_COOKIE = "oneshop_login_step";
/** Ulash bosqichining bir martalik /start tokeni (bazada faqat heshi) */
export const LINK_COOKIE = "oneshop_login_link";

export function botUsername() {
  return process.env.TWO_FA_BOT_USERNAME?.trim() || "mardonbek_2fa_bot";
}

function botToken() {
  return process.env.TWO_FA_BOT_TOKEN?.trim() || "";
}

export function botConfigured() {
  return botToken() !== "";
}

export function groupChatId() {
  return process.env.TWO_FA_GROUP_CHAT_ID?.trim() || "";
}

/**
 * Where warnings go (foreign login, wrong password/code, lock, "Bu men emasman").
 * TWO_FA_ALERT_CHAT_ID defaults to the code group; TWO_FA_ALERT_THREAD_ID is the
 * forum topic id (empty = General). Codes themselves stay in the code group.
 */
export function alertTarget(): { chat: string; thread?: number } | null {
  const chat = process.env.TWO_FA_ALERT_CHAT_ID?.trim() || groupChatId();
  if (!chat) return null;
  const t = Number(process.env.TWO_FA_ALERT_THREAD_ID?.trim() || "");
  return Number.isInteger(t) && t > 1 ? { chat, thread: t } : { chat };
}

/** Telegram webhook sarlavhasida qaytaradigan maxfiy qiymat - tokendan olinadi */
export function webhookSecret() {
  const t = botToken();
  return t ? createHash("sha256").update("oneshop-2fa:" + t).digest("hex").slice(0, 48) : "";
}

type TgResult<T> = { ok: true; result: T } | { ok: false; error: string };

/** Bitta Bot API chaqiruvi. Hech qachon xato otmaydi; 10 s kutadi. */
export async function tgCall<T = unknown>(method: string, payload: Record<string, unknown>): Promise<TgResult<T>> {
  const token = botToken();
  if (!token) return { ok: false, error: "TWO_FA_BOT_TOKEN sozlanmagan" };
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => null)) as { ok?: boolean; description?: string; result?: T } | null;
    if (!res.ok || !body?.ok) {
      console.error(`2FA BOT: ${method} - ${res.status} ${body?.description ?? ""}`);
      return { ok: false, error: body?.description ?? `HTTP ${res.status}` };
    }
    return { ok: true, result: body.result as T };
  } catch (err) {
    console.error(`2FA BOT: ${method} - xato`, err);
    return { ok: false, error: err instanceof Error ? err.message : "network error" };
  }
}

export interface InlineButton {
  text: string;
  data: string;
}

/** HTML xabar, ixtiyoriy inline tugmalar (har biri alohida qatorda). true = yetkazildi. */
export async function tgSend(
  chatId: string | number,
  html: string,
  buttons?: InlineButton[],
  threadId?: number,
): Promise<boolean> {
  const r = await tgCall("sendMessage", {
    chat_id: chatId,
    ...(threadId ? { message_thread_id: threadId } : {}),
    text: html,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    ...(buttons?.length
      ? { reply_markup: { inline_keyboard: buttons.map((b) => [{ text: b.text, callback_data: b.data }]) } }
      : {}),
  });
  return r.ok;
}

export async function tgAnswerCallback(callbackId: string, text: string) {
  await tgCall("answerCallbackQuery", { callback_query_id: callbackId, text, show_alert: true });
}

/** Matnni almashtiradi, tugmalarni olib tashlaydi */
export async function tgEdit(chatId: string | number, messageId: number, html: string) {
  await tgCall("editMessageText", {
    chat_id: chatId,
    message_id: messageId,
    text: html,
    parse_mode: "HTML",
    disable_web_page_preview: true,
  });
}

// ── Kod va tokenlar (faqat heshlari saqlanadi) ───────────────────────

export function generateCode() {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/** base64url: Telegram /start payload A-Za-z0-9_- va 64 belgigacha */
export function generateToken() {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function hashCode(challengeId: string, code: string) {
  return createHash("sha256")
    .update(`${process.env.JWT_SECRET ?? ""}:${challengeId}:${code}`)
    .digest("hex");
}

export function sameHash(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

/** Ochiq (muddati o'tmagan, ishlatilmagan) bosqich foydalanuvchisi bilan yoki null */
export async function getOpenChallenge(challengeId: string | undefined | null) {
  if (!challengeId) return null;
  const ch = await prisma.loginChallenge.findUnique({
    where: { id: challengeId },
    include: {
      user: {
        select: { id: true, name: true, username: true, role: true, telegramChatId: true, isActive: true, lockedUntil: true },
      },
    },
  });
  if (!ch || ch.consumedAt || ch.expiresAt < new Date() || !ch.user.isActive) return null;
  return ch;
}

/** Tasdiqlangan bosqichni bir marta ishlatadi (parallel ikkinchi so'rov o'tmaydi) */
export async function consumeVerifiedChallenge(challengeId: string): Promise<string | null> {
  const ch = await getOpenChallenge(challengeId);
  if (!ch || ch.purpose !== "login" || !ch.verifiedAt) return null;
  const res = await prisma.loginChallenge.updateMany({
    where: { id: ch.id, consumedAt: null },
    data: { consumedAt: new Date() },
  });
  return res.count === 1 ? ch.userId : null;
}

/** Oxirgi 9 raqam: +998 90 123 45 67, 901234567, 998901234567 ... */
export function phoneKey(phone: string | null | undefined) {
  const d = (phone ?? "").replace(/\D/g, "");
  return d.length >= 9 ? d.slice(-9) : "";
}
