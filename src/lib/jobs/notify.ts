// Bildirishnomalar uchun umumiy yordamchilar: kimga yuboriladi (ruxsat bo'yicha),
// kuniga bir marta (takrorlanmasin) va "o'qilmagan" sonini ro'yxat bilan bir xil sanash.
import type { NotificationType, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { hasPermission, resolvePermissions, type SessionUser } from "@/lib/auth";
import { shiftDay, tashkentDayStart, tashkentToday } from "@/lib/finance-core";

/** Berilgan ruxsati bor faol foydalanuvchilar id'lari */
export async function usersWithPermission(perm: string): Promise<string[]> {
  const users = await prisma.user.findMany({
    where: { isActive: true },
    include: { customRole: true, permissionOverrides: { select: { permission: true, granted: true } } },
  });
  const out: string[] = [];
  for (const u of users) {
    const permissions = await resolvePermissions(u);
    if (hasPermission({ permissions } as SessionUser, perm)) out.push(u.id);
  }
  return out;
}

export interface NotifyInput {
  type: NotificationType;
  title: string;
  body?: string | null;
  link?: string | null;
}

/**
 * Har bir foydalanuvchiga bir xil (sarlavha + havola) bildirishnoma bugun
 * allaqachon yuborilgan bo'lsa - qayta yubormaydi (Toshkent kuni bo'yicha).
 */
export async function notifyUsersOncePerDay(userIds: string[], n: NotifyInput): Promise<number> {
  if (userIds.length === 0) return 0;
  const since = tashkentDayStart(tashkentToday());
  const existing = await prisma.notification.findMany({
    where: { userId: { in: userIds }, title: n.title, link: n.link ?? null, createdAt: { gte: since } },
    select: { userId: true },
  });
  const done = new Set(existing.map((e) => e.userId));
  const fresh = userIds.filter((id) => !done.has(id));
  if (fresh.length === 0) return 0;
  await prisma.notification.createMany({
    data: fresh.map((userId) => ({ userId, type: n.type, title: n.title, body: n.body ?? null, link: n.link ?? null })),
  });
  return fresh.length;
}

/** Foydalanuvchiga ko'rinadigan bildirishnomalar sharti (shaxsiy + umumiy) */
// Shaxsiy bildirishnoma (userId bor) holatini o'zidagi readAt saqlaydi.
// Umumiy bildirishnoma (userId = null) hamma uchun bitta yozuv - har bir
// xodimning "o'qigan" / "yashirgan" holati NotificationState jadvalida.

/** Menga ko'rinadiganlar: shaxsiylarim + men yashirmagan umumiylar */
export function visibleTo(userId: string): Prisma.NotificationWhereInput {
  return {
    OR: [{ userId }, { userId: null, states: { none: { userId, hiddenAt: { not: null } } } }],
  };
}

/** Men uchun o'qilmaganlar */
export function unreadFor(userId: string): Prisma.NotificationWhereInput {
  return {
    OR: [
      { userId, readAt: null },
      { userId: null, states: { none: { userId, OR: [{ readAt: { not: null } }, { hiddenAt: { not: null } }] } } },
    ],
  };
}

/** Men uchun o'qilganlar (yashirilganlarsiz) */
export function readFor(userId: string): Prisma.NotificationWhereInput {
  return {
    OR: [
      { userId, readAt: { not: null } },
      { userId: null, states: { some: { userId, readAt: { not: null }, hiddenAt: null } } },
    ],
  };
}

/** Ro'yxat uchun: shu foydalanuvchining holatini ham olib keladi */
export function stateInclude(userId: string) {
  return { states: { where: { userId }, select: { readAt: true } } } satisfies Prisma.NotificationInclude;
}

export function isReadBy(n: { userId: string | null; readAt: Date | null; states?: { readAt: Date | null }[] }): boolean {
  return n.userId ? !!n.readAt : !!n.states?.[0]?.readAt;
}

/** O'qilgan / o'qilmagan belgilash - shaxsiy va umumiy uchun to'g'ri joyga yozadi */
export async function setRead(n: { id: string; userId: string | null }, userId: string, read: boolean) {
  const readAt = read ? new Date() : null;
  if (n.userId) {
    await prisma.notification.update({ where: { id: n.id }, data: { readAt } });
    return;
  }
  await prisma.notificationState.upsert({
    where: { notificationId_userId: { notificationId: n.id, userId } },
    create: { notificationId: n.id, userId, readAt },
    update: { readAt },
  });
}

/** Umumiy bildirishnomani faqat o'zimda yashirish */
export async function hideFor(notificationId: string, userId: string) {
  const now = new Date();
  await prisma.notificationState.upsert({
    where: { notificationId_userId: { notificationId, userId } },
    create: { notificationId, userId, readAt: now, hiddenAt: now },
    update: { hiddenAt: now },
  });
}

/** Bir xil (sarlavha + matn + havola) takror yozuvlar ro'yxatda bitta bo'lib ko'rinadi */
export function notificationKey(n: { title: string; body: string | null; link: string | null }) {
  return `${n.title}|${n.body ?? ""}|${n.link ?? ""}`;
}

/** O'qilmaganlar soni - ro'yxatdagi (takrorlari yashirilgan) hisob bilan bir xil */
export async function unreadNotificationCount(userId: string): Promise<number> {
  const rows = await prisma.notification.findMany({
    where: unreadFor(userId),
    select: { title: true, body: true, link: true },
    take: 1000,
  });
  return new Set(rows.map(notificationKey)).size;
}

export { shiftDay };
