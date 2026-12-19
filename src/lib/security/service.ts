import type { Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  botConfigured,
  botUsername,
  generateCode,
  generateToken,
  alertTarget,
  groupChatId,
  hashCode,
  hashToken,
  sameHash,
  tgAnswerCallback,
  tgEdit,
  tgSend,
} from "@/lib/two-factor";
import { describeDevice, describePlace, escapeHtml, formatWhen } from "@/lib/security/format";
import { geo, isPrivateIp, type GeoPlace } from "@/lib/security/geo";
import {
  appliesTo,
  getSecuritySettings,
  invalidateSecuritySettings,
  isExempt,
  LIMITS,
  type SecuritySettingsView,
} from "@/lib/security/settings";

/**
 * Two-step login with the Telegram bot and the rest of the security module:
 *  - Who: per SecuritySettings.mode (all = everyone except Rahbar / Bosh admin,
 *    pilot = chosen users, off). Telegram is linked with a one-time
 *    /start link (or the old phone / @username match in the webhook).
 *  - The code message shows time, place, IP, device and a "Bu men emasman"
 *    button: all sessions are closed and the account is locked until the
 *    head (Rahbar) unlocks it. The group gets a copy without the button.
 *  - Wrong codes are counted per USER (not per challenge), `maxAttempts`
 *    in a row locks the account for `lockMinutes`.
 *  - `idleMinutes` without activity locks the screen until a new code.
 *  - Logins from abroad / a new place are reported; everything goes to the
 *    security_events journal (never a code or a password).
 */

const MINUTE = 60_000;
/** Faqat Telegram bot orqali ishlaydigan rollar - web'ga kirmaydi, ro'yxatda ko'rsatilmaydi */
// HAYDOVCHI web-kuryer sifatida ham kiradi (delivery.read) - xavfsizlik ro'yxatida ko'rinadi
const TELEGRAM_ONLY_ROLES: Role[] = ["TAMINOTCHI", "MIJOZ"];
const STEP_TTL_MS = 15 * MINUTE;
const LINK_TTL_MS = 10 * MINUTE;
const LINK_LIMIT = 6;
const LINK_WINDOW_MS = 10 * MINUTE;
const RESEND_AFTER_MS = 30_000;
const CODE_NOT_ME_TTL_MS = 24 * 60 * MINUTE;
const NOT_ME_TTL_MS = 7 * 24 * 60 * MINUTE;
const PLACE_HISTORY_MS = 180 * 24 * 60 * MINUTE;
/** "Until the head unlocks" */
export const PERMANENT_LOCK = new Date(Date.UTC(2999, 11, 31));

export const SECURITY_EVENT_TYPES = [
  "login",
  "login_failed",
  "code_sent",
  "code_send_failed",
  "code_ok",
  "code_failed",
  "locked",
  "unlocked",
  "not_me",
  "foreign_login",
  "new_location",
  "reauth_ok",
  "telegram_linked",
  "telegram_unlinked",
  "settings_changed",
  "device_blocked",
] as const;
export type SecurityEventType = (typeof SECURITY_EVENT_TYPES)[number];

export interface Ctx {
  ip: string | null;
  userAgent: string | null;
  deviceKey?: string | null;
}

const NO_CTX: Ctx = { ip: null, userAgent: null };

// ── Journal and group alerts ─────────────────────────────────────────

export async function record(
  type: SecurityEventType,
  userId: string | null,
  ctx: Ctx,
  place: GeoPlace | null = null,
  detail: Record<string, unknown> | null = null,
): Promise<string> {
  const row = await prisma.securityEvent.create({
    data: {
      type,
      userId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
      country: place?.country ?? null,
      city: place?.city ?? null,
      ...(detail ? { detail: detail as Prisma.InputJsonValue } : {}),
    },
    select: { id: true },
  });
  return row.id;
}

const alertSeen = new Map<string, number>();
/** Group "General" topic. Same key at most once a minute. Never throws. */
async function alertGeneral(key: string, lines: string[]) {
  const target = alertTarget();
  if (!target) return;
  const now = Date.now();
  const last = alertSeen.get(key);
  if (last !== undefined && now - last < 60_000) return;
  if (alertSeen.size > 500) alertSeen.clear();
  alertSeen.set(key, now);
  try {
    await tgSend(target.chat, lines.join("\n"), undefined, target.thread);
  } catch (e) {
    console.error("2FA: guruhga yuborilmadi", e);
  }
}

function contextLines(ctx: Ctx, place: GeoPlace | null, now: Date) {
  return [
    `🕒 ${formatWhen(now)}`,
    `📍 ${escapeHtml(describePlace(place?.country, place?.city))}`,
    `🌐 IP: ${escapeHtml(ctx.ip ?? "-")}`,
    `💻 ${escapeHtml(describeDevice(ctx.userAgent))}`,
  ];
}

/**
 * IP -> place. The GeoIP file loads lazily (and again after every restart), so
 * wait for it (max 8s) instead of answering "Noma'lum joy" for the first logins.
 */
export async function placeOf(ip: string | null): Promise<GeoPlace | null> {
  if (!ip || isPrivateIp(ip)) return null;
  if (!geo.ready()) await Promise.race([geo.ensure(), new Promise((r) => setTimeout(r, 8000))]);
  return geo.lookup(ip);
}

async function userName(id: string) {
  const u = await prisma.user.findUnique({ where: { id }, select: { name: true } });
  return u?.name ?? "Xodim";
}

// ── Codes ────────────────────────────────────────────────────────────

async function isKnownPlace(userId: string, place: GeoPlace | null, now: Date) {
  if (!place?.country) return true;
  const history = await prisma.securityEvent.findMany({
    where: {
      userId,
      type: "code_ok",
      country: { not: null },
      createdAt: { gte: new Date(now.getTime() - PLACE_HISTORY_MS) },
    },
    take: 50,
    select: { country: true, city: true },
  });
  if (history.length === 0) return true;
  return history.some((r) => r.country === place.country && (!place.city || !r.city || r.city === place.city));
}

type Purpose = "login" | "reauth";
type IssueResult = { ok: true } | { ok: false; error: string };

/** New code: its hash goes to the challenge, the code itself only to Telegram. */
async function issueCode(
  challenge: { id: string; userId: string },
  chatId: string,
  purpose: Purpose,
  ctx: Ctx,
): Promise<IssueResult> {
  const now = new Date();
  const s = await getSecuritySettings();
  const code = generateCode();
  await prisma.loginChallenge.update({
    where: { id: challenge.id },
    data: {
      purpose,
      codeHash: hashCode(challenge.id, code),
      codeSentAt: now,
      expiresAt: new Date(now.getTime() + s.codeTtlMinutes * MINUTE),
    },
  });

  const place = purpose === "login" ? (await placeOf(ctx.ip)) : null;
  const flag: "foreign" | "new" | null =
    purpose !== "login" || !place?.country
      ? null
      : s.foreignAlert && !s.homeCountries.includes(place.country)
        ? "foreign"
        : (await isKnownPlace(challenge.userId, place, now))
          ? null
          : "new";
  const eventId = await record("code_sent", challenge.userId, ctx, place, { purpose });

  const header =
    flag === "foreign"
      ? "🌍 <b>Chet davlatdan kirishga urinish</b>"
      : flag === "new"
        ? "⚠️ <b>Yangi joydan kirishga urinish</b>"
        : "🔐 <b>OneShop ERP</b>";
  const lines = [header, purpose === "login" ? "Tizimga kirish kodi:" : "Davom etish kodi:", "", `<code>${code}</code>`, ""];
  if (purpose === "login") {
    lines.push(
      ...contextLines(ctx, place, now),
      "",
      flag === null
        ? "Siz kirayotgan bo'lsangiz - kodni kiriting. Siz emas bo'lsangiz - pastdagi tugmani bosing."
        : "Siz kirayotgan bo'lsangiz - kodni kiriting. Bu siz emas bo'lsangiz - pastdagi tugmani bosing: barcha sessiyalar yopiladi va akkaunt bloklanadi, uni faqat rahbar ochadi.",
    );
  }
  lines.push(`Kod ${s.codeTtlMinutes} daqiqa amal qiladi. Uni hech kimga bermang.`);

  const delivered = await tgSend(
    chatId,
    lines.join("\n"),
    purpose === "login" ? [{ text: "🚫 Bu men emasman", data: `nm:${eventId}` }] : undefined,
  );
  const name = await userName(challenge.userId);
  if (!delivered) {
    await prisma.securityEvent.update({ where: { id: eventId }, data: { type: "code_send_failed" } });
    await alertGeneral(`send:${challenge.userId}`, [
      "⛔️ <b>Kod yuborilmadi</b> (Telegram qabul qilmadi)",
      `👤 ${escapeHtml(name)}`,
      ...contextLines(ctx, place, now),
    ]);
    return { ok: false, error: "Kodni Telegramga yuborib bo'lmadi. Birozdan keyin qayta urinib ko'ring." };
  }

  // Group copy: WITHOUT the button (a stranger in the group must not lock the account).
  const group = groupChatId();
  if (group && group !== chatId) {
    const copy = [
      `🔐 <b>${escapeHtml(name)}</b> - ${purpose === "login" ? "tizimga kirish kodi" : "davom etish kodi"}:`,
      "",
      `<code>${code}</code>`,
      "",
    ];
    if (purpose === "login") {
      copy.push(
        `🕒 ${formatWhen(now)}`,
        `📍 ${escapeHtml(describePlace(place?.country, place?.city))}`,
        `🌐 IP: ${escapeHtml(ctx.ip ?? "-")}`,
        `💻 ${escapeHtml(describeDevice(ctx.userAgent))}`,
        "",
      );
    }
    copy.push(`Kod ${s.codeTtlMinutes} daqiqa amal qiladi.`);
    await tgSend(group, copy.join("\n")).catch(() => false);
  }
  if (flag === "new") await record("new_location", challenge.userId, ctx, place, { purpose, stage: "code" });
  return { ok: true };
}

export function isLocked(user: { lockedUntil: Date | null }, now = new Date()) {
  return !!user.lockedUntil && user.lockedUntil.getTime() > now.getTime();
}

export function lockMessage(until: Date) {
  return until.getTime() >= PERMANENT_LOCK.getTime()
    ? "Akkaunt bloklangan. Blokdan chiqarish uchun rahbarga murojaat qiling."
    : `Akkaunt vaqtincha bloklangan (${formatWhen(until)} gacha).`;
}

/** Lock + sign out everywhere (sessionVersion bump drops every JWT). */
async function lockUser(userId: string, until: Date, reason: "too_many_attempts" | "not_me", ctx: Ctx) {
  const now = new Date();
  await prisma.user.update({
    where: { id: userId },
    data: { lockedUntil: until, lockReason: reason, sessionVersion: { increment: 1 } },
  });
  await prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } });
  stateCache.clear();
  await record("locked", userId, ctx, null, { reason, until: until.toISOString() });
  await alertGeneral(`lock:${userId}`, [
    "⛔️ <b>Akkaunt bloklandi</b>",
    `👤 ${escapeHtml(await userName(userId))}`,
    reason === "not_me" ? "Sabab: «Bu men emasman» bosildi" : "Sabab: kod ko'p marta xato kiritildi",
    ...contextLines(ctx, (await placeOf(ctx.ip)), now),
  ]);
}

/** Per-user serial queue: parallel requests can't race past the attempt limit. */
const chains = new Map<string, Promise<unknown>>();
function serial<T>(key: string, task: () => Promise<T>): Promise<T> {
  const run = (chains.get(key) ?? Promise.resolve()).then(task);
  const tail = run.then(
    () => undefined,
    () => undefined,
  );
  chains.set(key, tail);
  void tail.then(() => {
    if (chains.get(key) === tail) chains.delete(key);
  });
  return run;
}

export type VerifyResult =
  | { status: "ok" }
  | { status: "bad"; attemptsLeft: number }
  | { status: "expired" }
  | { status: "locked"; until: Date };

/**
 * Wrong code. Counted per user since the last code_ok / reauth_ok / locked /
 * unlocked (at most 1 hour) - restarting the login doesn't reset it.
 */
async function failCode(user: { id: string; name: string; telegramChatId: string | null }, challengeId: string, purpose: string, ctx: Ctx): Promise<VerifyResult> {
  const now = new Date();
  const s = await getSecuritySettings();
  const reset = await prisma.securityEvent.findFirst({
    where: { userId: user.id, type: { in: ["code_ok", "reauth_ok", "locked", "unlocked"] } },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  const hourAgo = new Date(now.getTime() - 60 * MINUTE);
  const since = reset && reset.createdAt > hourAgo ? reset.createdAt : hourAgo;
  const eventId = await record("code_failed", user.id, ctx, null, { purpose });
  const failures = await prisma.securityEvent.count({
    where: { userId: user.id, type: "code_failed", createdAt: { gt: since } },
  });
  const attemptsLeft = Math.max(0, s.maxAttempts - failures);
  await prisma.securityEvent.update({ where: { id: eventId }, data: { detail: { purpose, attemptsLeft } } });
  await prisma.loginChallenge.update({ where: { id: challengeId }, data: { attempts: { increment: 1 } } });
  await alertGeneral(`code:${user.id}`, [
    "⚠️ <b>Kirish kodi noto'g'ri kiritildi</b>",
    `👤 ${escapeHtml(user.name)}`,
    `Urinish qoldi: ${attemptsLeft}`,
    ...contextLines(ctx, (await placeOf(ctx.ip)), now),
  ]);
  if (attemptsLeft > 0) return { status: "bad", attemptsLeft };

  const until = new Date(now.getTime() + s.lockMinutes * MINUTE);
  await prisma.loginChallenge.update({ where: { id: challengeId }, data: { consumedAt: now } });
  await lockUser(user.id, until, "too_many_attempts", ctx);
  if (user.telegramChatId) {
    await tgSend(
      user.telegramChatId,
      [
        `⛔️ <b>Kod ${s.maxAttempts} marta noto'g'ri kiritildi</b>`,
        `Akkaunt ${s.lockMinutes} daqiqaga bloklandi.`,
        `🌐 IP: ${escapeHtml(ctx.ip ?? "-")}`,
        "",
        "Bu siz bo'lmasangiz - parolingiz boshqa odamda: blok ochilgach darhol almashtiring.",
      ].join("\n"),
    );
  }
  return { status: "locked", until };
}

const challengeUser = {
  id: true,
  name: true,
  isActive: true,
  lockedUntil: true,
  telegramChatId: true,
} as const;

/** Code step of the login. On success the challenge becomes verified (consumed later by authorize()). */
export function verifyLoginCode(challengeId: string, rawCode: string, ctx: Ctx): Promise<VerifyResult> {
  return prisma.loginChallenge
    .findUnique({ where: { id: challengeId }, select: { userId: true } })
    .then((first) => {
      if (!first) return { status: "expired" } as VerifyResult;
      return serial(first.userId, async (): Promise<VerifyResult> => {
        const now = new Date();
        const ch = await prisma.loginChallenge.findUnique({
          where: { id: challengeId },
          include: { user: { select: challengeUser } },
        });
        if (!ch || ch.purpose !== "login" || ch.consumedAt || ch.expiresAt <= now) return { status: "expired" };
        if (!ch.user.isActive) return { status: "expired" };
        if (ch.verifiedAt) return { status: "ok" };
        if (isLocked(ch.user, now)) return { status: "locked", until: ch.user.lockedUntil! };
        const code = rawCode.replace(/\D/g, "");
        if (code.length !== 6 || !sameHash(hashCode(ch.id, code), ch.codeHash)) {
          return failCode(ch.user, ch.id, "login", ctx);
        }
        // Consume-once: a parallel second request fails here.
        const res = await prisma.loginChallenge.updateMany({
          where: { id: ch.id, verifiedAt: null, consumedAt: null },
          data: { verifiedAt: now, expiresAt: new Date(now.getTime() + STEP_TTL_MS) },
        });
        if (res.count !== 1) return { status: "expired" };
        await record("code_ok", ch.userId, ctx, (await placeOf(ctx.ip)), { purpose: "login" });
        return { status: "ok" };
      });
    });
}

// ── Login flow ───────────────────────────────────────────────────────

export type StartResult =
  | { ok: true; stage: "code"; challengeId: string }
  | { ok: true; stage: "link"; challengeId: string; linkToken: string }
  | { ok: false; error: string };

async function assertLinkQuota(userId: string): Promise<string | null> {
  const recent = await prisma.loginChallenge.count({
    where: { userId, purpose: "link", createdAt: { gt: new Date(Date.now() - LINK_WINDOW_MS) } },
  });
  return recent >= LINK_LIMIT ? "Telegramni ulash uchun juda ko'p urinish. Birozdan keyin qayta urinib ko'ring." : null;
}

export function linkUrl(token: string) {
  return `https://t.me/${botUsername()}?start=${token}`;
}

/** Password was right and a code is required: link step or code step. */
export async function startLogin(
  user: { id: string; name: string; telegramChatId: string | null },
  ctx: Ctx,
): Promise<StartResult> {
  await checkForeign(user.id, user.name, ctx, (await placeOf(ctx.ip)), "second_factor");
  const now = new Date();
  if (!user.telegramChatId) {
    const quota = await assertLinkQuota(user.id);
    if (quota) return { ok: false, error: quota };
    const linkToken = generateToken();
    const ch = await prisma.loginChallenge.create({
      data: {
        userId: user.id,
        purpose: "link",
        loginFlow: true,
        codeHash: "-",
        linkHash: hashToken(linkToken),
        expiresAt: new Date(now.getTime() + LINK_TTL_MS),
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
    });
    return { ok: true, stage: "link", challengeId: ch.id, linkToken };
  }
  const ch = await prisma.loginChallenge.create({
    data: {
      userId: user.id,
      purpose: "login",
      codeHash: "pending",
      expiresAt: new Date(now.getTime() + STEP_TTL_MS),
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    },
  });
  const sent = await issueCode(ch, user.telegramChatId, "login", ctx);
  if (!sent.ok) {
    await prisma.loginChallenge.update({ where: { id: ch.id }, data: { consumedAt: now } });
    return sent;
  }
  return { ok: true, stage: "code", challengeId: ch.id };
}

/** "Kodni qayta yuborish": same challenge, not faster than every 30 s. */
export async function resendLogin(challengeId: string, ctx: Ctx): Promise<IssueResult> {
  const ch = await prisma.loginChallenge.findUnique({ where: { id: challengeId }, include: { user: { select: challengeUser } } });
  const now = new Date();
  if (!ch || ch.consumedAt || ch.purpose !== "login" || ch.verifiedAt || !ch.user.telegramChatId) {
    return { ok: false, error: "Kirish muddati tugadi, qaytadan kiring" };
  }
  if (isLocked(ch.user, now)) return { ok: false, error: lockMessage(ch.user.lockedUntil!) };
  if (ch.codeSentAt && now.getTime() - ch.codeSentAt.getTime() < RESEND_AFTER_MS) {
    return { ok: false, error: "Yangi kodni 30 soniyadan keyin so'rash mumkin." };
  }
  return issueCode(ch, ch.user.telegramChatId, "login", ctx);
}

/** Polled by the link step of the login page. */
export async function loginStepStatus(challengeId: string | undefined): Promise<"link" | "code" | "expired"> {
  if (!challengeId) return "expired";
  const ch = await prisma.loginChallenge.findUnique({ where: { id: challengeId } });
  if (!ch || ch.consumedAt || ch.expiresAt <= new Date()) return "expired";
  return ch.purpose === "link" ? "link" : "code";
}

// ── Telegram linking ─────────────────────────────────────────────────

export type LinkOutcome = "ok" | "same" | "taken" | "already" | "gone";

/**
 * Binds a chat to a user. One Telegram = one staff member, and a linked
 * Telegram is never overwritten (only the head unlinks).
 */
export async function linkChat(userId: string, chatId: string, ctx: Ctx = NO_CTX): Promise<LinkOutcome> {
  const user = await prisma.user.findFirst({ where: { id: userId }, select: { telegramChatId: true } });
  if (!user) return "gone";
  if (user.telegramChatId === chatId) return "same";
  if (user.telegramChatId) return "already";
  const taken = await prisma.user.findFirst({ where: { telegramChatId: chatId, NOT: { id: userId } }, select: { id: true } });
  if (taken) return "taken";
  const bound = await prisma.user.updateMany({
    where: { id: userId, telegramChatId: null },
    data: { telegramChatId: chatId, telegramLinkedAt: new Date() },
  });
  if (bound.count !== 1) return "already";
  stateCache.clear();
  await record("telegram_linked", userId, ctx);
  return "ok";
}

export const LINK_REPLY: Record<Exclude<LinkOutcome, "ok">, string> = {
  same: "✅ Bu Telegram allaqachon sizning hisobingizga ulangan.",
  already: "⛔️ Bu xodimga boshqa Telegram ulangan. Almashtirish uchun rahbar avval uni uzishi kerak.",
  taken: "⛔️ Bu Telegram akkaunti boshqa xodimga ulangan. Bitta Telegram - bitta xodim. Rahbarga murojaat qiling.",
  gone: "⌛️ Havola eskirgan. Tizimdan yangi havola oling.",
};

/** A login was waiting on the link step: turn it into the code step and send the code. */
export async function continueLoginAfterLink(userId: string, chatId: string) {
  const pending = await prisma.loginChallenge.findMany({
    where: { userId, purpose: "link", loginFlow: true, consumedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
    take: 1,
  });
  for (const ch of pending) {
    await prisma.loginChallenge.update({ where: { id: ch.id }, data: { linkHash: null } });
    const sent = await issueCode(ch, chatId, "login", { ip: ch.ip, userAgent: ch.userAgent });
    if (!sent.ok) console.error("2FA: ulashdan keyin kod yuborilmadi");
  }
}

/** /start <token>. Returns false when the payload isn't one of our tokens. */
export async function handleStartToken(chatId: string, payload: string): Promise<boolean> {
  if (!/^[A-Za-z0-9_-]{30,64}$/.test(payload)) return false;
  const now = new Date();
  const ch = await prisma.loginChallenge.findUnique({ where: { linkHash: hashToken(payload) } });
  if (!ch || ch.purpose !== "link" || ch.consumedAt || ch.expiresAt <= now) {
    await tgSend(chatId, "⌛️ Havola eskirgan. Tizimdan yangi havola oling.");
    return true;
  }
  // One-time: of two parallel /start only one passes.
  const claimed = await prisma.loginChallenge.updateMany({
    where: { id: ch.id, linkHash: ch.linkHash, consumedAt: null },
    data: ch.loginFlow ? { linkHash: null } : { linkHash: null, consumedAt: now },
  });
  if (claimed.count !== 1) {
    await tgSend(chatId, "⌛️ Havola eskirgan. Tizimdan yangi havola oling.");
    return true;
  }
  const outcome = await linkChat(ch.userId, chatId, { ip: ch.ip, userAgent: ch.userAgent });
  if (outcome !== "ok") {
    await prisma.loginChallenge.update({ where: { id: ch.id }, data: { consumedAt: now } });
    await tgSend(chatId, LINK_REPLY[outcome]);
    return true;
  }
  if (!ch.loginFlow) {
    await tgSend(chatId, "✅ Telegram ulandi. Endi OneShop ERP tizimiga kirish kodlari shu yerga keladi.");
    return true;
  }
  await tgSend(chatId, "✅ Telegram ulandi.");
  const sent = await issueCode(ch, chatId, "login", { ip: ch.ip, userAgent: ch.userAgent });
  if (!sent.ok) console.error("2FA: ulashdan keyin kod yuborilmadi");
  return true;
}

// ── "Bu men emasman" ─────────────────────────────────────────────────

export interface TgCallback {
  id: string;
  data?: string;
  from: { id: number };
  message?: { message_id: number; chat: { id: number }; text?: string };
}

export async function handleNotMe(cb: TgCallback, eventId: string) {
  const chatId = String(cb.from.id);
  const now = new Date();
  const alert = /^[a-z0-9]{10,40}$/.test(eventId)
    ? await prisma.securityEvent.findUnique({
        where: { id: eventId },
        select: { type: true, createdAt: true, userId: true, ip: true, country: true, city: true },
      })
    : null;
  const user = alert?.userId
    ? await prisma.user.findFirst({ where: { id: alert.userId }, select: { id: true, name: true, telegramChatId: true, lockedUntil: true } })
    : null;
  const isCode = alert?.type === "code_sent";
  if (
    !alert ||
    !user ||
    (!isCode && alert.type !== "foreign_login" && alert.type !== "new_location") ||
    user.telegramChatId !== chatId ||
    now.getTime() - alert.createdAt.getTime() > (isCode ? CODE_NOT_ME_TTL_MS : NOT_ME_TTL_MS)
  ) {
    await tgAnswerCallback(cb.id, "Bu tugma eskirgan.");
    return;
  }
  if (user.lockedUntil && user.lockedUntil.getTime() >= PERMANENT_LOCK.getTime()) {
    await tgAnswerCallback(cb.id, "Akkaunt allaqachon bloklangan.");
    return;
  }
  const ctx: Ctx = { ip: alert.ip, userAgent: null };
  await lockUser(user.id, PERMANENT_LOCK, "not_me", ctx);
  // Pending login challenges die too.
  await prisma.loginChallenge.updateMany({ where: { userId: user.id, consumedAt: null }, data: { consumedAt: now } });
  await record("not_me", user.id, ctx, { country: alert.country, city: alert.city }, { alertId: eventId });
  await tgAnswerCallback(cb.id, "Barcha sessiyalar yopildi, akkaunt bloklandi.");
  if (cb.message) {
    await tgEdit(
      chatId,
      cb.message.message_id,
      [
        escapeHtml((cb.message.text ?? "⚠️ Akkauntingizga kirishga urinildi").replace(/\b\d{6}\b/g, "••••••")),
        "",
        "✅ <b>Barcha sessiyalar yopildi va akkaunt bloklandi.</b>",
        "Blokdan chiqarish uchun rahbarga murojaat qiling va parolingizni almashtiring.",
      ].join("\n"),
    );
  }
  const notMeTo = alertTarget();
  if (notMeTo) {
    await tgSend(
      notMeTo.chat,
      [
        "🚨 <b>«Bu men emasman» bosildi</b>",
        "",
        `👤 ${escapeHtml(user.name)}`,
        `📍 ${escapeHtml(describePlace(alert.country, alert.city))} · IP ${escapeHtml(alert.ip ?? "-")}`,
        "",
        "Barcha sessiyalari yopildi, akkaunt bloklandi. Blokdan chiqarish: Xodimlar > xodim profili > Xavfsizlik.",
      ].join("\n"),
      undefined,
      notMeTo.thread,
    );
  }
}

// ── Foreign login / journal of sign-ins ──────────────────────────────

export async function checkForeign(
  userId: string | null,
  who: string,
  ctx: Ctx,
  place: GeoPlace | null,
  stage: "login" | "failed" | "second_factor",
) {
  const s = await getSecuritySettings();
  if (!s.foreignAlert || !place?.country || s.homeCountries.includes(place.country)) return;
  const now = new Date();
  const recent = await prisma.securityEvent.findFirst({
    where: { type: "foreign_login", ip: ctx.ip, userId, createdAt: { gt: new Date(now.getTime() - 60 * MINUTE) } },
    select: { id: true },
  });
  if (recent) return;
  const alertId = await record("foreign_login", userId, ctx, place, { stage, ...(userId ? {} : { username: who }) });
  const user = userId ? await prisma.user.findUnique({ where: { id: userId }, select: { name: true, telegramChatId: true } }) : null;
  const what =
    stage === "login"
      ? "Tizimga kirdi."
      : stage === "second_factor"
        ? "Parolni to'g'ri kiritdi, Telegram kodi kutilmoqda."
        : "Kirishga urindi - login yoki parol xato.";
  const body = [
    `📍 ${escapeHtml(describePlace(place.country, place.city))}`,
    `🌐 IP: ${escapeHtml(ctx.ip ?? "-")}`,
    `💻 ${escapeHtml(describeDevice(ctx.userAgent))}`,
    `🕒 ${formatWhen(now)}`,
    "",
    what,
  ];
  if (user?.telegramChatId && stage === "login") {
    await tgSend(
      user.telegramChatId,
      [
        "🌍 <b>Akkauntingizga chet davlatdan kirildi</b>",
        "",
        ...body,
        "",
        "Bu siz bo'lmasangiz, pastdagi tugmani bosing: barcha sessiyalar yopiladi va akkaunt bloklanadi.",
      ].join("\n"),
      [{ text: "🚫 Bu men emasman", data: `nm:${alertId}` }],
    );
  }
  const foreignTo = alertTarget();
  if (foreignTo) {
    await tgSend(
      foreignTo.chat,
      [
        "🌍 <b>Chet davlatdan kirish</b>",
        "",
        user ? `👤 ${escapeHtml(user.name)}` : `👤 Login: ${escapeHtml(who)} (bunday xodim yo'q)`,
        ...body,
      ].join("\n"),
      undefined,
      foreignTo.thread,
    );
  }
}

export type FailReason = "unknown_user" | "wrong_password" | "inactive" | "locked" | "device_blocked";

/** Sign-in / failed attempt into the journal (+ group alert on failures). Never throws. */
export async function recordAuth(
  action: "login" | "login_failed",
  userId: string | null,
  username: string,
  ctx: Ctx,
  reason?: FailReason,
) {
  try {
    const place = (await placeOf(ctx.ip));
    const detail = { ...(userId ? {} : { username }), ...(reason ? { reason } : {}) };
    await record(action, userId, ctx, place, Object.keys(detail).length ? detail : null);
    if (action === "login_failed") {
      const why =
        reason === "unknown_user"
          ? "bunday login yo'q"
          : reason === "wrong_password"
            ? "parol noto'g'ri"
            : reason === "inactive"
              ? "akkaunt faol emas"
              : reason === "locked"
                ? "akkaunt bloklangan"
                : reason === "device_blocked"
                  ? "qurilma bloklangan"
                  : "sabab noma'lum";
      const name = userId ? await userName(userId) : null;
      await alertGeneral(`fail:${username}:${ctx.ip ?? ""}`, [
        "⚠️ <b>Kirishda xatolik</b>",
        name ? `👤 ${escapeHtml(name)} (login: ${escapeHtml(username)})` : `👤 Login: ${escapeHtml(username)} (bunday xodim yo'q)`,
        `❗️ ${why}`,
        ...contextLines(ctx, place, new Date()),
      ]);
    }
    await checkForeign(userId, username, ctx, place, action === "login" ? "login" : "failed");
  } catch (e) {
    console.error("KIRISH JURNALIGA YOZILMADI", e);
  }
}

// ── Sessions, idle lock, activity ────────────────────────────────────

export interface SecurityState {
  twoFactor: boolean;
  idleMinutes: number;
  reauthRequired: boolean;
  telegramLinked: boolean;
}

const gs = globalThis as unknown as { oneshopSecState?: Map<string, { at: number; state: SecurityState }> };
const stateCache: Map<string, { at: number; state: SecurityState }> = (gs.oneshopSecState ??= new Map());

/** Is this session locked by inactivity? Tokens without a session id are never locked. */
export async function securityState(sid: string | null | undefined, userId: string, fresh = false): Promise<SecurityState> {
  const key = `${userId}|${sid ?? ""}`;
  const hit = stateCache.get(key);
  if (!fresh && hit && Date.now() - hit.at < 10_000) return hit.state;
  const s = await getSecuritySettings();
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true, telegramChatId: true } });
  const twoFactor = !!user && appliesTo(s, user) && botConfigured();
  let reauthRequired = false;
  if (twoFactor && sid) {
    const session = await prisma.session.findUnique({ where: { id: sid }, select: { activeAt: true } });
    if (session) {
      reauthRequired = !user!.telegramChatId || Date.now() - session.activeAt.getTime() > s.idleMinutes * MINUTE;
    }
  }
  const state = { twoFactor, idleMinutes: s.idleMinutes, reauthRequired, telegramLinked: !!user?.telegramChatId };
  if (stateCache.size > 2000) stateCache.clear();
  stateCache.set(key, { at: Date.now(), state });
  return state;
}

function forgetState(userId: string, sid: string | null | undefined) {
  stateCache.delete(`${userId}|${sid ?? ""}`);
}

/** Browser ping: "someone is working". Doesn't unlock a locked session. */
export async function touchActivity(sid: string | null | undefined, userId: string): Promise<SecurityState> {
  const state = await securityState(sid, userId, true);
  if (state.reauthRequired) return state;
  const now = new Date();
  if (sid) await prisma.session.updateMany({ where: { id: sid }, data: { activeAt: now } });
  return state;
}

export async function sendReauth(sid: string, userId: string, ctx: Ctx): Promise<IssueResult> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { telegramChatId: true, lockedUntil: true } });
  if (!user?.telegramChatId) return { ok: false, error: "Telegram ulanmagan. Avval Telegramni ulang." };
  if (isLocked(user)) return { ok: false, error: lockMessage(user.lockedUntil!) };
  const now = new Date();
  const existing = await prisma.loginChallenge.findFirst({
    where: { purpose: "reauth", sessionId: sid, consumedAt: null, expiresAt: { gt: now } },
    orderBy: { createdAt: "desc" },
  });
  // Two locked tabs at once still get one code.
  if (existing?.codeSentAt && now.getTime() - existing.codeSentAt.getTime() < RESEND_AFTER_MS) return { ok: true };
  const ch = await prisma.loginChallenge.create({
    data: {
      userId,
      purpose: "reauth",
      sessionId: sid,
      codeHash: "pending",
      expiresAt: new Date(now.getTime() + STEP_TTL_MS),
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    },
  });
  return issueCode(ch, user.telegramChatId, "reauth", ctx);
}

export function verifyReauth(sid: string, userId: string, rawCode: string, ctx: Ctx): Promise<VerifyResult> {
  return serial(userId, async (): Promise<VerifyResult> => {
    const now = new Date();
    const ch = await prisma.loginChallenge.findFirst({
      where: { purpose: "reauth", sessionId: sid, userId, consumedAt: null, expiresAt: { gt: now } },
      orderBy: { createdAt: "desc" },
      include: { user: { select: challengeUser } },
    });
    if (!ch || !ch.codeSentAt) return { status: "expired" };
    if (isLocked(ch.user, now)) return { status: "locked", until: ch.user.lockedUntil! };
    const code = rawCode.replace(/\D/g, "");
    if (code.length !== 6 || !sameHash(hashCode(ch.id, code), ch.codeHash)) {
      return failCode(ch.user, ch.id, "reauth", ctx);
    }
    const res = await prisma.loginChallenge.updateMany({ where: { id: ch.id, consumedAt: null }, data: { consumedAt: now } });
    if (res.count !== 1) return { status: "expired" };
    await prisma.session.updateMany({ where: { id: sid }, data: { activeAt: now } });
    forgetState(userId, sid);
    await record("reauth_ok", userId, ctx, (await placeOf(ctx.ip)));
    return { status: "ok" };
  });
}

// ── Own Telegram (profile / lock screen) ─────────────────────────────

export async function myTelegram(userId: string) {
  const [s, row] = await Promise.all([
    getSecuritySettings(),
    prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true, telegramChatId: true, telegramLinkedAt: true } }),
  ]);
  return {
    required: !!row && appliesTo(s, row),
    linked: !!row?.telegramChatId,
    linkedAt: row?.telegramLinkedAt?.toISOString() ?? null,
    botConfigured: botConfigured(),
  };
}

export async function createProfileLink(userId: string, ctx: Ctx): Promise<{ ok: true; linkUrl: string; expiresAt: string } | { ok: false; error: string }> {
  if (!botConfigured()) return { ok: false, error: "Bot sozlanmagan (serverda TWO_FA_BOT_TOKEN yo'q)." };
  const row = await prisma.user.findUnique({ where: { id: userId }, select: { telegramChatId: true } });
  if (row?.telegramChatId) return { ok: false, error: "Telegram ulangan. Almashtirish uchun avval rahbar uni uzishi kerak." };
  const quota = await assertLinkQuota(userId);
  if (quota) return { ok: false, error: quota };
  const token = generateToken();
  const expiresAt = new Date(Date.now() + LINK_TTL_MS);
  await prisma.loginChallenge.create({
    data: { userId, purpose: "link", codeHash: "-", linkHash: hashToken(token), expiresAt, ip: ctx.ip, userAgent: ctx.userAgent },
  });
  return { ok: true, linkUrl: linkUrl(token), expiresAt: expiresAt.toISOString() };
}

// ── Admin ────────────────────────────────────────────────────────────

export async function settingsView() {
  invalidateSecuritySettings();
  const [s, staff] = await Promise.all([
    getSecuritySettings(),
    prisma.user.findMany({
      where: { role: { notIn: TELEGRAM_ONLY_ROLES } },
      select: { id: true, name: true, username: true, role: true, isActive: true, telegramChatId: true },
      orderBy: { name: "asc" },
    }),
  ]);
  // The GeoIP file loads lazily on the first public-IP login; start it here so the page
  // shows "Tayyor" after a refresh instead of "Yuklanmagan" right after a restart.
  if (s.mode !== "off" || s.foreignAlert) void geo.ensure();
  const unlinkedStaff = staff.filter((u) => u.isActive && !u.telegramChatId && !isExempt(u.role)).length;
  return {
    settings: s,
    bot: { configured: botConfigured(), username: botUsername() },
    group: { configured: !!groupChatId() },
    geo: { ready: geo.ready(), edition: process.env.GEOIP_EDITION === "city" ? "city" : "country" },
    unlinkedStaff,
    staff: staff.map((u) => ({ id: u.id, name: u.name, username: u.username, role: u.role, isActive: u.isActive, linked: !!u.telegramChatId, exempt: isExempt(u.role) })),
  };
}

function clampInt(v: unknown, [min, max]: readonly [number, number]): number | null {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

export async function updateSettings(body: Record<string, unknown>, actorId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const before = await getSecuritySettings();
  const mode = body.mode;
  if (mode !== "off" && mode !== "pilot" && mode !== "all") return { ok: false, error: "Rejim noto'g'ri" };
  const input: SecuritySettingsView = { ...before, mode };
  for (const k of ["codeTtlMinutes", "maxAttempts", "lockMinutes", "idleMinutes"] as const) {
    const n = clampInt(body[k], LIMITS[k]);
    if (n === null) return { ok: false, error: `Qiymat ${LIMITS[k][0]} - ${LIMITS[k][1]} oralig'ida bo'lsin` };
    input[k] = n;
  }
  input.foreignAlert = body.foreignAlert === true;
  const countries = Array.isArray(body.homeCountries) ? body.homeCountries : [];
  input.homeCountries = [...new Set(countries.map((c) => String(c).trim().toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c)))];
  if (input.foreignAlert && input.homeCountries.length === 0) return { ok: false, error: "Kamida bitta davlat kodini yozing (masalan, UZ)" };
  const pilot = Array.isArray(body.pilotUserIds) ? body.pilotUserIds.map(String) : [];
  input.pilotUserIds = pilot.length
    ? (await prisma.user.findMany({ where: { id: { in: pilot } }, select: { id: true } })).map((u) => u.id)
    : [];

  if (mode !== "off" && !botConfigured()) return { ok: false, error: "Bot sozlanmagan: serverda TWO_FA_BOT_TOKEN qo'yilmagan." };
  if (mode === "pilot" && input.pilotUserIds.length === 0) return { ok: false, error: "Sinov rejimida kamida bitta xodimni tanlang." };
  // The admin must not lock themself out: link your own Telegram first.
  const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { id: true, role: true, telegramChatId: true } });
  if (actor && appliesTo(input, actor) && !actor.telegramChatId) {
    return { ok: false, error: "Avval o'zingizning Telegramingizni ulang (Sozlamalar > profilingiz), aks holda o'zingiz ham kira olmaysiz." };
  }
  await prisma.securitySettings.upsert({
    where: { id: 1 },
    create: { id: 1, ...input, updatedById: actorId },
    update: { ...input, updatedById: actorId },
  });
  invalidateSecuritySettings();
  stateCache.clear();
  await record("settings_changed", actorId, NO_CTX, null, { before: { ...before }, after: { ...input } });
  if (input.foreignAlert || mode !== "off") void geo.ensure();
  return { ok: true };
}

export async function listEvents(q: { userId?: string; type?: string; from?: string; to?: string; before?: string; limit: number }) {
  const createdAt: Prisma.DateTimeFilter = {};
  // Day bounds in Tashkent (UTC+5).
  if (q.from && /^\d{4}-\d{2}-\d{2}$/.test(q.from)) createdAt.gte = new Date(`${q.from}T00:00:00+05:00`);
  if (q.to && /^\d{4}-\d{2}-\d{2}$/.test(q.to)) createdAt.lt = new Date(new Date(`${q.to}T00:00:00+05:00`).getTime() + 24 * 60 * MINUTE);
  if (q.before) {
    const b = new Date(q.before);
    if (!Number.isNaN(b.getTime()) && (!createdAt.lt || b < (createdAt.lt as Date))) createdAt.lt = b;
  }
  const rows = await prisma.securityEvent.findMany({
    where: {
      ...(q.userId ? { userId: q.userId } : {}),
      ...(q.type ? { type: q.type } : {}),
      ...(Object.keys(createdAt).length ? { createdAt } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: q.limit + 1,
    include: { user: { select: { id: true, name: true, username: true } } },
  });
  const page = rows.slice(0, q.limit);
  return {
    events: page.map((r) => ({
      id: r.id,
      type: r.type,
      user: r.user,
      ip: r.ip,
      place: r.country ? describePlace(r.country, r.city) : null,
      device: r.userAgent ? describeDevice(r.userAgent) : null,
      detail: r.detail && typeof r.detail === "object" && !Array.isArray(r.detail) ? (r.detail as Record<string, unknown>) : null,
      createdAt: r.createdAt.toISOString(),
    })),
    nextCursor: rows.length > q.limit ? (page[page.length - 1]?.createdAt.toISOString() ?? null) : null,
  };
}

export async function userSecurity(userId: string) {
  const s = await getSecuritySettings();
  const row = await prisma.user.findFirst({
    where: { id: userId },
    select: { id: true, role: true, telegramChatId: true, telegramLinkedAt: true, lockedUntil: true, lockReason: true },
  });
  if (!row) return null;
  const locked = isLocked(row);
  const [lastLogin, activeSessions] = await Promise.all([
    prisma.securityEvent.findFirst({ where: { userId, type: "login" }, orderBy: { createdAt: "desc" }, select: { createdAt: true, ip: true, country: true, city: true } }),
    prisma.session.count({ where: { userId, revokedAt: null } }),
  ]);
  return {
    required: appliesTo(s, row),
    exempt: isExempt(row.role),
    mode: s.mode,
    linked: !!row.telegramChatId,
    linkedAt: row.telegramLinkedAt?.toISOString() ?? null,
    lockedUntil: locked ? row.lockedUntil!.toISOString() : null,
    permanent: locked && row.lockedUntil!.getTime() >= PERMANENT_LOCK.getTime(),
    lockReason: locked ? row.lockReason : null,
    lastLogin: lastLogin
      ? { at: lastLogin.createdAt.toISOString(), ip: lastLogin.ip, place: lastLogin.country ? describePlace(lastLogin.country, lastLogin.city) : null }
      : null,
    activeSessions,
  };
}

/** Phone lost / changed: the user links again at the next login. Signs them out. */
export async function unlinkTelegram(userId: string, actorId: string) {
  await prisma.user.update({
    where: { id: userId },
    data: { telegramChatId: null, telegramLinkedAt: null, sessionVersion: { increment: 1 } },
  });
  await prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  stateCache.clear();
  await record("telegram_unlinked", userId, NO_CTX, null, { by: actorId });
}

export async function unlockUser(userId: string, actorId: string) {
  await prisma.user.update({ where: { id: userId }, data: { lockedUntil: null, lockReason: null } });
  stateCache.clear();
  await record("unlocked", userId, NO_CTX, null, { by: actorId });
}

export type { Role };
