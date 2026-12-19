import { SignJWT, jwtVerify } from "jose";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { createHash, randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { prisma } from "./prisma";
import type { Role } from "@prisma/client";
import { canonicalRole, defaultPermissionsForRole, effectivePermissions } from "./permissions-core";
import { deviceSeen } from "./security/devices";
import { DEVICE_COOKIE, ipFromHeaders, validDeviceKey } from "./security/request";

export { defaultPermissionsForRole };

const SECRET = new TextEncoder().encode(
  process.env.JWT_SECRET ?? "dev-secret-change-me"
);
const COOKIE_NAME = "oneshop_token";
const EXPIRES = process.env.JWT_EXPIRES_IN ?? "7d";

export interface SessionUser {
  id: string;
  username: string;
  name: string;
  role: Role;
  customRoleKey?: string | null;
  permissions: string[];
  /** Vaqtinchalik parol bilan kirgan - avval parolni almashtiradi */
  mustChangePassword?: boolean;
  /** Sessiya (Session.id) - faolliksiz qulf va qayta tasdiqlash uchun. Tokenga yozilmaydi. */
  sid?: string | null;
}

export async function hashPassword(pw: string) {
  return bcrypt.hash(pw, 10);
}

export async function verifyPassword(pw: string, hash: string) {
  return bcrypt.compare(pw, hash);
}

export async function signToken(user: SessionUser & { sv?: number }) {
  return await new SignJWT({ ...user })
    .setProtectedHeader({ alg: "HS256" })
    // Bir soniyada ikki marta kirilsa ham tokenlar (va Session.jwtHash) har xil bo'lsin
    .setJti(randomUUID())
    .setIssuedAt()
    .setExpirationTime(EXPIRES)
    .sign(SECRET);
}

export async function verifyToken(token: string): Promise<(SessionUser & { iat?: number; sv?: number }) | null> {
  try {
    const { payload } = await jwtVerify(token, SECRET);
    return payload as unknown as SessionUser & { iat?: number; sv?: number };
  } catch {
    return null;
  }
}

/** Token bazada ochiq ko'rinmasin - faqat heshi saqlanadi */
export function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Token haqiqiymi: xodim faol, token bloklash/parol tiklashdan keyin
 * berilgan va sessiya yopilmagan. Ruxsatlar har safar bazadan olinadi -
 * rol o'zgarsa qayta kirmasdan kuchga kiradi.
 */
const USER_ACCESS_INCLUDE = {
  customRole: true,
  permissionOverrides: { select: { permission: true, granted: true } },
} as const;

/**
 * Yakuniy ruxsatlar: maxsus rol yoki rol shabloni (+ "Ruxsatlar"
 * sahifasidagi rol farqlari) va ustidan xodimning shaxsiy istisnolari.
 */
export async function resolvePermissions(u: {
  role: Role;
  customRole: { permissions: unknown } | null;
  permissionOverrides: { permission: string; granted: boolean }[];
}): Promise<string[]> {
  const custom = u.customRole && Array.isArray(u.customRole.permissions) ? (u.customRole.permissions as string[]) : null;
  const roleOverrides = custom
    ? []
    : await prisma.rolePermissionOverride.findMany({
        where: { role: canonicalRole(u.role) },
        select: { permission: true, granted: true },
      });
  return effectivePermissions({ role: u.role, customRolePermissions: custom, roleOverrides, userOverrides: u.permissionOverrides });
}

const loadSession = cache(async (token: string, deviceKey: string | null): Promise<SessionUser | null> => {
  const payload = await verifyToken(token);
  if (!payload?.id) return null;
  const [u, row] = await Promise.all([
    prisma.user.findUnique({ where: { id: payload.id }, include: USER_ACCESS_INCLUDE }),
    prisma.session.findUnique({ where: { jwtHash: tokenHash(token) }, select: { id: true, revokedAt: true } }),
  ]);
  if (!u || !u.isActive) return null;
  if (row?.revokedAt) return null;
  if (u.tokensValidAfter && (payload.iat ?? 0) < Math.floor(u.tokensValidAfter.getTime() / 1000)) return null;
  // Bloklash / "Bu men emasman" / Telegramni uzish: sessionVersion oshadi -
  // eski tokenlar darhol yaroqsiz (sv yo'q eski tokenlar = 0)
  if ((payload.sv ?? 0) !== u.sessionVersion) return null;
  if (u.lockedUntil && u.lockedUntil.getTime() > Date.now()) return null;
  // Qurilma: rahbar bloklagan brauzerdan hech narsa ochilmaydi
  if (deviceKey) {
    try {
      const h = await headers();
      const device = await deviceSeen({ userId: u.id, key: deviceKey, ip: ipFromHeaders(h), userAgent: h.get("user-agent")?.slice(0, 300) ?? null });
      if (device.status === "blocked") return null;
    } catch (e) {
      console.error("Qurilma yozilmadi", e);
    }
  }
  return {
    sid: row?.id ?? null,
    id: u.id,
    username: u.username,
    name: u.name,
    role: u.role,
    customRoleKey: u.customRole?.key ?? null,
    permissions: await resolvePermissions(u),
    mustChangePassword: u.mustChangePassword,
  };
});

export async function setSessionCookie(token: string) {
  const jar = await cookies();
  jar.set(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

export async function clearSessionCookie() {
  const jar = await cookies();
  jar.delete(COOKIE_NAME);
}

export async function getSession(): Promise<SessionUser | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE_NAME)?.value;
  if (!token) return null;
  const key = jar.get(DEVICE_COOKIE)?.value;
  return loadSession(token, validDeviceKey(key) ? key : null);
}

/** Kirish: token, cookie, sessiya yozuvi (qurilma va IP) va oxirgi kirish vaqti */
export async function startSession(user: SessionUser, req?: Request): Promise<string> {
  const { mustChangePassword: _m, sid: _s, ...claims } = user;
  void _m;
  void _s;
  const row = await prisma.user.findUnique({ where: { id: user.id }, select: { sessionVersion: true } });
  const token = await signToken({ ...claims, sv: row?.sessionVersion ?? 0 });
  const ip = req ? ipFromHeaders(req.headers) : null;
  const rawKey = (await cookies()).get(DEVICE_COOKIE)?.value;
  await prisma.$transaction([
    prisma.session.create({
      data: {
        userId: user.id,
        jwtHash: tokenHash(token),
        ip,
        userAgent: req?.headers.get("user-agent")?.slice(0, 300) ?? null,
        deviceKey: validDeviceKey(rawKey) ? rawKey : null,
      },
    }),
    prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } }),
  ]);
  // Cookie faqat sessiya yozuvi yaratilgandan keyin: bazada xato bo'lsa,
  // brauzerda «yarim kirgan» token qolmaydi
  await setSessionCookie(token);
  return token;
}

/** Chiqish: joriy sessiya yopiladi (token boshqa joyda ham ishlamaydi) */
export async function endSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE_NAME)?.value;
  if (token) {
    await prisma.session.updateMany({ where: { jwtHash: tokenHash(token), revokedAt: null }, data: { revokedAt: new Date() } });
  }
  jar.delete(COOKIE_NAME);
}

/**
 * Xodimning barcha sessiyalarini yopish (bloklash, parolni tiklash):
 * ochiq tokenlari darhol ishlamay qoladi.
 */
export async function revokeUserSessions(userId: string, now = new Date()) {
  await prisma.$transaction([
    prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } }),
    prisma.user.update({ where: { id: userId }, data: { tokensValidAfter: now } }),
  ]);
}

export async function requireSession(): Promise<SessionUser> {
  const s = await getSession();
  if (!s) throw new Error("UNAUTHORIZED");
  return s;
}

export const COOKIE_KEY = COOKIE_NAME;

// Build a SessionUser from a DB row (login flow)
export async function buildSession(userId: string): Promise<SessionUser | null> {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    include: USER_ACCESS_INCLUDE,
  });
  if (!u || !u.isActive) return null;
  const perms = await resolvePermissions(u);
  return {
    id: u.id,
    username: u.username,
    name: u.name,
    role: u.role,
    customRoleKey: u.customRole?.key ?? null,
    permissions: perms,
    mustChangePassword: u.mustChangePassword,
  };
}

export function hasPermission(user: SessionUser | null, perm: string): boolean {
  if (!user) return false;
  if (user.permissions.includes("*")) return true;
  if (user.permissions.includes(perm)) return true;
  const [group] = perm.split(".");
  if (user.permissions.includes(`${group}.*`)) return true;
  return false;
}
