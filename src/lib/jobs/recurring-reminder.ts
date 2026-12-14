// Takroriy to'lovlar eslatmasi: muddatiga 3 kun (yoki kamroq) qolgan va
// muddati o'tgan faol to'lovlar uchun bildirishnoma va Telegram guruhiga xabar.
// Har muddat uchun bir marta (`remindedForDue`). Ichki rejalashtiruvchi har
// kuni 09:00 da chaqiradi.
import { prisma } from "@/lib/prisma";
import { fmtDate } from "@/lib/date-format";
import { sendGroupMessage, escape } from "@/lib/telegram";
import { daysUntil, shiftDay, tashkentToday } from "@/lib/finance-core";
import { formatMoney } from "@/lib/utils";
import { usersWithPermission } from "./notify";

export const RECURRING_REMIND_DAYS = 3;

export async function runRecurringReminderJob(): Promise<{ reminded: number }> {
  const today = tashkentToday();
  const limit = new Date(shiftDay(today, RECURRING_REMIND_DAYS));
  const due = await prisma.recurringPayment.findMany({
    where: { isActive: true, nextDueOn: { lte: limit } },
    orderBy: { nextDueOn: "asc" },
  });
  const pending = due.filter(
    (r) => !r.remindedForDue || r.remindedForDue.getTime() !== r.nextDueOn.getTime()
  );
  if (pending.length === 0) return { reminded: 0 };

  // Shaxsiy bildirishnoma: har bir moliyachiga o'zi o'qiydi/o'chiradi (umumiy
  // bildirishnomada bitta o'qish hammaga o'qilgan bo'lib ko'rinardi)
  const recipients = await usersWithPermission("finance.read");
  const lines: string[] = [];
  for (const r of pending) {
    const iso = r.nextDueOn.toISOString().slice(0, 10);
    const days = daysUntil(iso, today);
    const when = days < 0 ? `${-days} kun o'tdi` : days === 0 ? "bugun" : `${days} kundan keyin`;
    await prisma.notification.createMany({
      data: recipients.map((userId) => ({
        userId,
        type: days < 0 ? ("DANGER" as const) : ("WARNING" as const),
        title: `Takroriy to'lov: ${r.name}`,
        body: `${formatMoney(r.amount, r.currency)} - muddat ${fmtDate(iso)} (${when})`,
        link: "/moliya/takroriy",
      })),
    });
    await prisma.recurringPayment.update({ where: { id: r.id }, data: { remindedForDue: r.nextDueOn } });
    lines.push(`• ${escape(r.name)} - ${formatMoney(r.amount, r.currency)} (${fmtDate(iso)}, ${when})`);
  }
  await sendGroupMessage(`🔁 <b>Takroriy to'lovlar muddati yaqin</b>\n\n${lines.join("\n")}`).catch(() => {});
  return { reminded: pending.length };
}
