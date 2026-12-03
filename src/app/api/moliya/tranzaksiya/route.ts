import { prisma } from "@/lib/prisma";
import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { sendMessage, escape } from "@/lib/telegram";
import { createPaymentBody, createPayments, logFinance } from "@/lib/finance";
import { IN_TYPES, transactionNumber } from "@/lib/finance-core";

// "Yangi to'lov": kirim, chiqim yoki hisoblar orasida ko'chirish. Bo'lish
// (bir nechta kategoriya), komissiya, fayl, takroriy belgisi, kurs - hammasi
// shu yerda; balans `lib/finance.ts` dagi umumiy qoida bilan yangilanadi.

interface CounterpartyMeta {
  telegram_id?: number;
}

// Meeting: mijoz Telegram bot orqali pul o'tkazganda, qaysi shot-faktura
// (buyurtma) uchun ekanini yopib/aniqlashtirib berishni so'rab ogohlantirish
// yuboriladi — B2B mijozlar uchun.
async function notifyClientAboutPayment(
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
        `• ${escape(o.orderNumber)} — qolgan: ${((o.agreedAmount ?? 0) - o.paidAmount).toLocaleString("ru-RU")} ${o.orderCurrency}`
    )
    .join("\n");
  await sendMessage(
    telegramId,
    `✅ <b>To'lovingiz qabul qilindi</b>\n\n` +
      `Summa: <b>${amount.toLocaleString("ru-RU")} ${currency}</b>\n\n` +
      `Iltimos, ushbu to'lov qaysi shot-faktura (buyurtma) uchun ekanini bildiring, shuni yopib beramiz:\n${lines}`
  ).catch(() => {});
}

export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("finance.write");
    const body = createPaymentBody.parse(await req.json());
    const created = await createPayments(session.id, body);

    const main = created[0];
    // Komissiya (bo'lsa) oxirgi yozuv - umumiy summaga qo'shilmaydi
    const own = body.commission ? created.slice(0, -1) : created;
    const total = own.reduce((s, p) => s + p.amount, 0);
    const kindLabel = body.kind === "IN" ? "kirim" : body.kind === "OUT" ? "chiqim" : "ko'chirish";
    await logFinance(
      session.id,
      "CREATE",
      `Operatsiya qo'shildi: ${kindLabel} ${total} ${main.currency} (${created.map((p) => transactionNumber(p.seq)).join(", ")})`
    );

    if (body.kind === "IN" && body.counterpartyId && main.status === "CONFIRMED" && IN_TYPES.includes(main.type)) {
      notifyClientAboutPayment(body.counterpartyId, total, main.currency, main.orderId ?? undefined).catch(() => {});
    }

    return jsonOk({ payment: main, payments: created });
  } catch (e) {
    return handleError(e);
  }
}
