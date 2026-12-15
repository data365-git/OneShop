// Qarzdor mijozlarga eslatma — meeting: "Har juma 10:00 → Qarzdor mijoz →
// Qarz eslatmasi". Bu funksiya ikki joydan chaqiriladi: ichki
// rejalashtiruvchi (src/lib/jobs/scheduler.ts, har juma 10:00'da o'zi) va
// /api/cron/debt-reminder (qo'lda yoki tashqi tekshirish uchun, ixtiyoriy).
import { prisma } from "@/lib/prisma";
import { sendMessage, notifyGroup, escape } from "@/lib/telegram";
import { clientDebts, formatDebt, type DebtByCurrency } from "@/lib/debts";
import type { Currency } from "@prisma/client";
import { chatOf } from "@/lib/bot/identity";

export interface DebtReminderResult {
  notified: number;
  totalDebtors: number;
  /** So'mdagi qismi (boshqa valyutalar totalDebtText'da) */
  totalDebt: number;
  totalDebtText: string;
}

export async function runDebtReminderJob(): Promise<DebtReminderResult> {
  // Mijoz qarzi - yagona hisob (lib/debts.ts): har valyuta alohida
  const debts = await clientDebts(prisma);
  if (debts.size === 0) {
    return { notified: 0, totalDebtors: 0, totalDebt: 0, totalDebtText: "-" };
  }

  const clients = await prisma.counterparty.findMany({
    where: { id: { in: [...debts.keys()] }, deletedAt: null },
  });
  const clientMap = new Map(clients.map((c) => [c.id, c]));

  let notified = 0;
  const total: DebtByCurrency = {};
  for (const [clientId, d] of debts) {
    for (const [c, v] of Object.entries(d.byCurrency) as [Currency, number][]) total[c] = (total[c] ?? 0) + v;
    const client = clientMap.get(clientId);
    const telegramId = chatOf(client);
    if (!client || !telegramId) continue;
    const sent = await sendMessage(
      telegramId,
      `🔔 <b>Qarz eslatmasi</b>\n\n` +
        `Hurmatli ${escape(client.name)}, joriy qarzingiz:\n` +
        `<b>${formatDebt(d.byCurrency)}</b>\n\n` +
        `To'lagan bo'lsangiz yoki savolingiz bo'lsa, shu yerga yozing.`
    ).catch((e) => {
      console.warn("[debt-reminder] yuborilmadi:", e instanceof Error ? e.message : e);
      return null;
    });
    // Botni bloklagan mijoz "xabar ketdi" deb sanalmaydi
    if (sent) notified += 1;
  }

  notifyGroup(
    `🔔 <b>Haftalik qarz eslatmasi yuborildi</b>\n` +
      `${notified} ta mijozga xabar ketdi (jami qarzdorlar: ${debts.size} ta)\n` +
      `Jami qarz: ${formatDebt(total)}`
  );

  return { notified, totalDebtors: debts.size, totalDebt: total.UZS ?? 0, totalDebtText: formatDebt(total) };
}
