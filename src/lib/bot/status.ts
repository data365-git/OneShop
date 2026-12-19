// OS-068: foydalanuvchining Telegram/ovoz holatini bazadan yig'ib, diagnose() ga beradi.
import { prisma } from "@/lib/prisma";
import { buildSession, hasPermission } from "@/lib/auth";
import { isTelegramConfigured } from "@/lib/telegram";
import { diagnose, type TelegramStatus } from "./status-core";

export interface UserTelegramStatus extends TelegramStatus {
  userId: string;
  name: string;
  role: string;
  linkedAt: string | null;
}

export async function userTelegramStatus(userId: string): Promise<UserTelegramStatus | null> {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, role: true, isActive: true, lockedUntil: true, telegramChatId: true, telegramLinkedAt: true },
  });
  if (!u) return null;
  const session = await buildSession(u.id);
  const status = diagnose({
    botConfigured: isTelegramConfigured(),
    webhookSecretSet: !!process.env.TELEGRAM_WEBHOOK_SECRET,
    openrouter: !!process.env.OPENROUTER_API_KEY,
    gemini: !!process.env.GEMINI_API_KEY,
    user: {
      isActive: u.isActive,
      locked: !!u.lockedUntil && u.lockedUntil > new Date(),
      telegramChatId: u.telegramChatId,
      canWriteFinance: hasPermission(session, "finance.write"),
    },
  });
  return { ...status, userId: u.id, name: u.name, role: u.role, linkedAt: u.telegramLinkedAt?.toISOString() ?? null };
}

/** Rahbar (SUPER_ADMIN) akkauntlari holati - sozlamalar sahifasida ko'rsatiladi */
export async function leadersTelegramStatus(): Promise<UserTelegramStatus[]> {
  const leaders = await prisma.user.findMany({ where: { role: "SUPER_ADMIN" }, select: { id: true }, orderBy: { name: "asc" } });
  const out: UserTelegramStatus[] = [];
  for (const l of leaders) {
    const s = await userTelegramStatus(l.id);
    if (s) out.push(s);
  }
  return out;
}
