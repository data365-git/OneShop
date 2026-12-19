import { prisma } from "@/lib/prisma";
import { escape, isGroupConfigured, notifyGroup } from "@/lib/telegram";
import type { SessionUser } from "@/lib/auth";

export interface HelpQuestionInput {
  message: string;
  subject?: string;
  pageUrl?: string;
}

export interface HelpQuestionResult {
  /** Nechta rahbarga bildirishnoma ketdi */
  notified: number;
  /** Telegram guruhiga ham yuborildimi */
  telegram: boolean;
}

/** Bildirishnoma sarlavhasi va matni (sof funksiya, testlanadi) */
export function helpNotice(userName: string, input: HelpQuestionInput) {
  const short = input.message.length > 300 ? `${input.message.slice(0, 300)}...` : input.message;
  return {
    title: `Yordam so'rovi: ${userName}`,
    body: `${input.subject ? `${input.subject}. ` : ""}${short}${input.pageUrl ? ` (sahifa: ${input.pageUrl})` : ""}`,
    short,
  };
}

/**
 * Yordam savolini rahbarlarga bildirishnoma (Notification) va Telegram guruhiga
 * yuboradi. Alohida jadval yo'q (additiv yo'l): savol bildirishnomalar ro'yxatida turadi.
 */
export async function submitHelpQuestion(user: SessionUser, input: HelpQuestionInput): Promise<HelpQuestionResult> {
  const admins = await prisma.user.findMany({
    where: { isActive: true, role: { in: ["SUPER_ADMIN", "RAHBAR", "ADMIN"] } },
    select: { id: true },
  });
  const { title, body, short } = helpNotice(user.name, input);
  if (admins.length > 0) {
    await prisma.notification.createMany({
      data: admins.map((a) => ({ userId: a.id, type: "INFO" as const, title, body, link: input.pageUrl || null })),
    });
  }
  // Guruhga fonda ketadi; sozlanmagan bo'lsa jim o'tadi
  const telegram = isGroupConfigured();
  if (telegram) {
    notifyGroup(`❓ <b>Yordam so'rovi</b>\n${escape(user.name)}${input.pageUrl ? ` (${escape(input.pageUrl)})` : ""}\n${escape(short)}`);
  }
  return { notified: admins.length, telegram };
}
