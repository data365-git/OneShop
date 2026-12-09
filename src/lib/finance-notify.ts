import { prisma } from "@/lib/prisma";
import { sendMessage, escape } from "@/lib/telegram";

interface CounterpartyMeta {
  telegram_id?: number;
}

// Meeting: mijoz Telegram bot orqali pul o'tkazganda, qaysi shot-faktura
// (buyurtma) uchun ekanini yopib/aniqlashtirib berishni so'rab ogohlantirish
// yuboriladi — B2B mijozlar uchun.
export async function notifyClientAboutPayment(
  counterpartyId: string,
  amount: number,
  currency: string,
  linkedOrderId: string | undefined
) {
  const client = await prisma.counterparty.findUnique({
    where: { id: counterpartyId },
  });
  if (!client || client.type !== "CLIENT") return;
  const telegramId = (client.metadata as CounterpartyMeta | null)?.telegram_id;
  if (!telegramId) return;

  if (linkedOrderId) {
    const order = await prisma.order.findUnique({ where: { id: linkedOrderId } });
    if (!order) return;
    const remaining = (order.agreedAmount ?? 0) - order.paidAmount;
    await sendMessage(
      telegramId,
      `✅ <b>To'lovingiz qabul qilindi</b>\n\n` +
        `Summa: <b>${amount.toLocaleString("ru-RU")} ${currency}</b>\n` +
        `Buyurtma: <b>${escape(order.orderNumber)}</b>\n\n` +
        (remaining > 0.01
          ? `Iltimos, shu buyurtma (shot-faktura) bo'yicha qolgan hisobingizni yopib bering: ` +
            `<b>${remaining.toLocaleString("ru-RU")} ${order.orderCurrency}</b>`
          : `Ushbu buyurtma bo'yicha hisobingiz to'liq yopildi. Rahmat!`)
    ).catch(() => {});
    return;
  }

  const openOrders = await prisma.order.findMany({
    where: { clientId: counterpartyId, status: { not: "CANCELLED" } },
    orderBy: { createdAt: "desc" },
    take: 10,
  });
  const open = openOrders.filter((o) => (o.agreedAmount ?? 0) - o.paidAmount > 0.01);
  if (open.length === 0) return;

  const lines = open
    .map(
      (o) =>
        `• ${escape(o.orderNumber)} - qolgan: ${((o.agreedAmount ?? 0) - o.paidAmount).toLocaleString("ru-RU")} ${o.orderCurrency}`
    )
    .join("\n");
  await sendMessage(
    telegramId,
    `✅ <b>To'lovingiz qabul qilindi</b>\n\n` +
      `Summa: <b>${amount.toLocaleString("ru-RU")} ${currency}</b>\n\n` +
      `Iltimos, ushbu to'lov qaysi shot-faktura (buyurtma) uchun ekanini bildiring, shuni yopib beramiz:\n${lines}`
  ).catch(() => {});
}
