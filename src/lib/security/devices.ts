import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { describeDevice, describePlace } from "@/lib/security/format";
import { geo, isPrivateIp } from "@/lib/security/geo";

/**
 * Staff devices: every browser gets a `oneshop_device` cookie (2 years).
 * User + cookie = device. A new one is "pending" (sign-in isn't stopped,
 * the head (Rahbar) gets a header reminder); they name and approve it or
 * block it - then every request from it is rejected (lib/auth.ts loadSession).
 */

export type DeviceStatus = "pending" | "approved" | "blocked";

const TOUCH_EVERY_MS = 5 * 60_000;
const CACHE_MS = 60_000;

export function newDeviceKey() {
  return randomBytes(24).toString("base64url");
}

/** A pending row seen only once (< 30 s) and gone for 10+ minutes: noise, hidden. */
function abandoned(row: { status: string; firstSeenAt: Date; lastSeenAt: Date }, now: Date) {
  return (
    row.status === "pending" &&
    row.lastSeenAt.getTime() - row.firstSeenAt.getTime() < 30_000 &&
    now.getTime() - row.lastSeenAt.getTime() > 10 * 60_000
  );
}

interface Cached {
  id: string;
  status: string;
  at: number;
  touchedAt: number;
}
const g = globalThis as unknown as { oneshopDeviceCache?: Map<string, Cached> };
const cache: Map<string, Cached> = (g.oneshopDeviceCache ??= new Map());

/** Called on every signed-in request (lib/auth.ts). Mostly served from memory. */
export async function deviceSeen(input: { userId: string; key: string; ip: string | null; userAgent: string | null }) {
  const cacheKey = `${input.userId}|${input.key}`;
  const now = new Date();
  const t = now.getTime();
  const hit = cache.get(cacheKey);
  if (hit && t - hit.at < CACHE_MS) {
    if (t - hit.touchedAt >= TOUCH_EVERY_MS) {
      hit.touchedAt = t;
      await prisma.userDevice
        .update({ where: { id: hit.id }, data: { lastSeenAt: now, lastIp: input.ip, userAgent: input.userAgent } })
        .catch(() => {});
    }
    return hit;
  }
  const row = await prisma.userDevice.upsert({
    where: { userId_key: { userId: input.userId, key: input.key } },
    create: { userId: input.userId, key: input.key, userAgent: input.userAgent, lastIp: input.ip, firstSeenAt: now, lastSeenAt: now },
    update: { lastSeenAt: now, lastIp: input.ip, userAgent: input.userAgent },
    select: { id: true, status: true },
  });
  const entry = { id: row.id, status: row.status, at: t, touchedAt: t };
  if (cache.size > 5000) cache.clear();
  cache.set(cacheKey, entry);
  return entry;
}

/** For the login step: is this browser blocked for this user? */
export async function isDeviceBlocked(userId: string, key: string | null | undefined) {
  if (!key) return false;
  const row = await prisma.userDevice.findUnique({ where: { userId_key: { userId, key } }, select: { status: true } });
  return row?.status === "blocked";
}

/**
 * Qurilma joyi - IP bo'yicha TAXMINIY (sukutda faqat davlat; shahar uchun
 * GEOIP_EDITION=city). Ichki/mahalliy IP "Mahalliy tarmoq" deyiladi.
 */
export function placeOfIp(ip: string | null | undefined): string {
  if (!ip) return "Noma'lum joy";
  if (isPrivateIp(ip)) return "Mahalliy tarmoq";
  const p = geo.lookup(ip);
  return describePlace(p?.country, p?.city);
}

export async function listDevices() {
  const now = new Date();
  const all = await prisma.userDevice.findMany({
    
    select: {
      id: true,
      key: true,
      name: true,
      status: true,
      userAgent: true,
      lastIp: true,
      firstSeenAt: true,
      lastSeenAt: true,
      reviewedAt: true,
      user: { select: { id: true, name: true } },
      reviewedBy: { select: { id: true, name: true } },
    },
    orderBy: { lastSeenAt: "desc" },
  });
  const rows = all.filter((r) => !abandoned(r, now));
  const byKey = new Map<string, { id: string; name: string }[]>();
  for (const r of rows) byKey.set(r.key, [...(byKey.get(r.key) ?? []), r.user]);
  const devices = rows.map((r) => ({
    id: r.id,
    user: r.user,
    name: r.name,
    status: r.status as DeviceStatus,
    device: describeDevice(r.userAgent),
    lastIp: r.lastIp,
    place: placeOfIp(r.lastIp),
    firstSeenAt: r.firstSeenAt.toISOString(),
    lastSeenAt: r.lastSeenAt.toISOString(),
    reviewedBy: r.reviewedBy,
    reviewedAt: r.reviewedAt?.toISOString() ?? null,
    sharedWith: (byKey.get(r.key) ?? []).filter((u) => u.id !== r.user.id).map((u) => u.name),
  }));
  return { devices, pending: devices.filter((d) => d.status === "pending").length };
}

export async function pendingDeviceCount() {
  const now = new Date();
  const rows = await prisma.userDevice.findMany({
    where: { status: "pending" },
    select: { status: true, firstSeenAt: true, lastSeenAt: true },
  });
  return rows.filter((r) => !abandoned(r, now)).length;
}

export async function updateDevice(
  id: string,
  body: { name?: unknown; status?: unknown },
  actorId: string,
): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const row = await prisma.userDevice.findUnique({ where: { id }, select: { id: true, name: true, userId: true, key: true } });
  if (!row) return { ok: false, error: "Qurilma topilmadi", status: 404 };
  const name =
    body.name === undefined ? row.name : typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 80) : null;
  const status =
    body.status === "approved" || body.status === "blocked" || body.status === "pending" ? (body.status as DeviceStatus) : undefined;
  if (body.status !== undefined && !status) return { ok: false, error: "Holat noto'g'ri", status: 400 };
  if (status === "approved" && !name) {
    return { ok: false, error: "Tasdiqlashdan oldin qurilmaga nom bering (masalan, MacBook).", status: 400 };
  }
  await prisma.userDevice.update({
    where: { id },
    data: {
      name,
      ...(status ? { status, reviewedById: actorId, reviewedAt: new Date() } : {}),
    },
  });
  // Blocking works at once.
  cache.delete(`${row.userId}|${row.key}`);
  return { ok: true };
}
