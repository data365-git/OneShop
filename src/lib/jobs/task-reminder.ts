// Vazifa muddati eslatmasi: muddati bugun yoki o'tgan, bajarilmagan va
// mas'uli bor vazifalar uchun mas'ulga bildirishnoma, Telegram guruhiga
// qisqa ro'yxat. Har muddat uchun bir marta (`remindedForDue`). Ichki
// rejalashtiruvchi har kuni 09:00 dan keyin chaqiradi.
import { prisma } from "@/lib/prisma";
import { fmtDate } from "@/lib/date-format";
import { sendGroupMessage, escape } from "@/lib/telegram";
import { tashkentToday } from "@/lib/finance-core";

export async function runTaskReminderJob(today = tashkentToday()): Promise<{ reminded: number }> {
  const date = new Date(`${today}T00:00:00.000Z`);
  const due = await prisma.task.findMany({
    where: {
      deletedAt: null,
      assigneeId: { not: null },
      dueDate: { lte: date },
      status: { isDone: false },
    },
    select: { id: true, number: true, title: true, dueDate: true, remindedForDue: true, assigneeId: true, assignee: { select: { name: true } } },
    orderBy: { dueDate: "asc" },
  });
  const pending = due.filter((t) => !t.remindedForDue || t.remindedForDue.getTime() !== t.dueDate!.getTime());
  if (pending.length === 0) return { reminded: 0 };

  const lines: string[] = [];
  for (const t of pending) {
    const iso = t.dueDate!.toISOString().slice(0, 10);
    const overdue = iso < today;
    await prisma.notification.create({
      data: {
        userId: t.assigneeId,
        type: overdue ? "DANGER" : "WARNING",
        title: `${overdue ? "Muddati o'tgan" : "Bugun muddat"}: #${t.number}`,
        body: `${t.title} (muddat ${fmtDate(iso)})`,
        link: `/vazifalar?task=${t.id}`,
      },
    });
    await prisma.task.update({ where: { id: t.id }, data: { remindedForDue: t.dueDate } });
    lines.push(`• #${t.number} ${escape(t.title)} - ${escape(t.assignee?.name ?? "")} (${overdue ? `muddat ${fmtDate(iso)}` : "bugun"})`);
  }
  await sendGroupMessage(`📋 <b>Vazifalar muddati</b>\n\n${lines.slice(0, 30).join("\n")}`).catch(() => {});
  return { reminded: pending.length };
}
