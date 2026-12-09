import { z } from "zod";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { buildSession, startSession, verifyPassword } from "@/lib/auth";
import { handleError, jsonOk } from "@/lib/api";
import { LINK_COOKIE, LOGIN_COOKIE, botUsername, consumeVerifiedChallenge, getOpenChallenge } from "@/lib/two-factor";
import { twoFactorEnabledFor } from "@/lib/security/settings";
import { isDeviceBlocked } from "@/lib/security/devices";
import { requestContext } from "@/lib/security/request";
import { isLocked, linkUrl, lockMessage, recordAuth, resendLogin, startLogin, verifyLoginCode } from "@/lib/security/service";
import type { LoginState } from "@/app/login/login-state";

/**
 * Kirish (bosqichma-bosqich). Javob har doim `{ ok: true, data: LoginState }`:
 *  - step "password": login + parol. Kod kerak bo'lmasa (Xavfsizlik
 *    sahifasidagi rejim, Rahbar/Bosh admin) - darhol kiradi. Aks holda
 *    Telegram ulanmagan bo'lsa "link", ulangan bo'lsa "code" bosqichi.
 *  - step "code": Telegramga kelgan 6 xonali kod.
 *  - step "resend" (30 s dan keyin), "cancel".
 * Bosqich bazadagi LoginChallenge + httpOnly cookie'da: sahifa qayta
 * yuklansa ham saqlanadi (app/login/page.tsx).
 */

const Body = z.object({
  step: z.enum(["password", "code", "resend", "cancel"]).default("password"),
  username: z.string().optional(),
  password: z.string().optional(),
  code: z.string().optional(),
});

const STEP_MAX_AGE = 15 * 60;
const BLOCKED_DEVICE = "Bu qurilmadan kirish yopilgan. Rahbarga murojaat qiling.";

async function setStepCookie(name: string, value: string) {
  (await cookies()).set(name, value, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: STEP_MAX_AGE,
  });
}

async function clearStepCookies() {
  const jar = await cookies();
  jar.delete(LOGIN_COOKIE);
  jar.delete(LINK_COOKIE);
}

const state = (s: LoginState) => jsonOk(s);

/** Sessiya, jurnal va eski "Log" yozuvi */
async function signIn(userId: string, username: string, req: Request) {
  const session = await buildSession(userId);
  if (!session) return state({ stage: "password", error: "Sessiya yaratib bo'lmadi" });
  await startSession(session, req);
  await recordAuth("login", userId, username, await requestContext());
  await prisma.log.create({
    data: { userId, screen: "/login", action: "LOGIN", description: `${username} tizimga kirdi` },
  });
  return state({ stage: "done" });
}

export async function POST(req: Request) {
  try {
    const body = Body.parse(await req.json());
    const jar = await cookies();
    const cid = jar.get(LOGIN_COOKIE)?.value;
    const ctx = await requestContext();

    if (body.step === "cancel") {
      await clearStepCookies();
      return state({ stage: "password" });
    }

    // ── Telegram kodi ────────────────────────────────────────────
    if (body.step === "code" || body.step === "resend") {
      const ch = await getOpenChallenge(cid);
      if (!ch || ch.purpose !== "login") {
        await clearStepCookies();
        return state({ stage: "password", error: "Kod muddati tugadi, qaytadan kiring" });
      }
      const name = ch.user.name;
      if (body.step === "resend") {
        const sent = await resendLogin(ch.id, ctx);
        if (!sent.ok) return state({ stage: "code", name, error: sent.error });
        return state({ stage: "code", name, info: "Yangi kod yuborildi" });
      }
      const result = await verifyLoginCode(ch.id, body.code ?? "", ctx);
      if (result.status === "bad") return state({ stage: "code", name, error: `Kod noto'g'ri. Urinish qoldi: ${result.attemptsLeft}` });
      if (result.status === "locked") {
        await clearStepCookies();
        return state({ stage: "password", error: lockMessage(result.until) });
      }
      if (result.status === "expired") return state({ stage: "code", name, error: "Kod muddati tugadi. Yangi kod oling." });
      // Kod to'g'ri: bosqich bir marta ishlatiladi, keyin sessiya
      const userId = await consumeVerifiedChallenge(ch.id);
      await clearStepCookies();
      if (!userId) return state({ stage: "password", error: "Kirish muddati tugadi, qaytadan kiring" });
      return signIn(userId, ch.user.username, req);
    }

    // ── Login + parol ────────────────────────────────────────────
    const username = body.username?.trim() ?? "";
    const password = body.password ?? "";
    if (!username || !password) return state({ stage: "password", error: "Login va parolni kiriting" });
    const user = await prisma.user.findUnique({ where: { username } });
    if (!user) {
      await recordAuth("login_failed", null, username, ctx, "unknown_user");
      return state({ stage: "password", error: "Login yoki parol noto'g'ri" });
    }
    if (!(await verifyPassword(password, user.password))) {
      await recordAuth("login_failed", user.id, username, ctx, "wrong_password");
      return state({ stage: "password", error: "Login yoki parol noto'g'ri" });
    }
    if (!user.isActive) {
      await recordAuth("login_failed", user.id, username, ctx, "inactive");
      return state({ stage: "password", error: "Foydalanuvchi faol emas" });
    }
    if (isLocked(user)) {
      await recordAuth("login_failed", user.id, username, ctx, "locked");
      return state({ stage: "password", error: lockMessage(user.lockedUntil!) });
    }
    if (await isDeviceBlocked(user.id, ctx.deviceKey)) {
      await recordAuth("login_failed", user.id, username, ctx, "device_blocked");
      return state({ stage: "password", error: BLOCKED_DEVICE });
    }

    // Kim kod bilan kiradi - faqat Xavfsizlik sahifasi hal qiladi
    if (!(await twoFactorEnabledFor(user))) {
      await clearStepCookies();
      return signIn(user.id, user.username, req);
    }

    const started = await startLogin(user, ctx);
    if (!started.ok) return state({ stage: "password", error: started.error, botLink: `https://t.me/${botUsername()}` });
    await setStepCookie(LOGIN_COOKIE, started.challengeId);
    if (started.stage === "link") {
      await setStepCookie(LINK_COOKIE, started.linkToken);
      return state({ stage: "link", name: user.name, linkUrl: linkUrl(started.linkToken) });
    }
    return state({ stage: "code", name: user.name });
  } catch (e) {
    return handleError(e);
  }
}
