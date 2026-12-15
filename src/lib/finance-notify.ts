// To'lov yozilganda kontragentga Telegram xabari.
//  - Mijozdan kirim: "to'lovingiz qabul qilindi", qaysi buyurtma yopilgani / yopilmagani.
//  - Ta'minotchiga chiqim: "sizga to'ladik, qolgan hisob ..." (sverka nizolari bo'lmasin).
import { prisma } from "@/lib/prisma";
import { TelegramError, escape, sendMessage } from "@/lib/telegram";
import { orderDebt } from "@/lib/debts";
import { formatMoney } from "@/lib/utils";
import { chatOf } from "@/lib/bot/identity";
import { orderTouched } from "@/lib/bot/notify";

export async function notifyPayment(p: {
  counterpartyId: string;
  kind: "IN" | "OUT";
  amount: number;
  currency: string;
  orderId?: string | null;
}): Promise<void> {
  if (p.orderId) orderTouched(p.orderId);
  const party = await prisma.counterparty.findUnique({ where: { id: p.counterpartyId } });
  const chat = chatOf(party);
  if (!party || !chat) return;
  const sum = `<b>${formatMoney(p.amount, p.currency)}</b>`;

  if (party.type === "SUPPLIER" && p.kind === "OUT") {
    // Qolgan hisobni faqat aniq bo'lganda aytamiz: boshqa valyutadagi to'lov balansga qo'shilmaydi, manfiy
    // balans esa ko'pincha qabul hali yozilmaganini bildiradi - ta'minotchini chalg'itmaymiz
    const left = party.balanceCurrency === p.currency ? party.balanceValue : null;
    return send(
      chat,
      `💸 <b>Sizga to'lov qildik</b>\n\nSumma: ${sum}` +
        (left !== null && left > 0.009 ? `\nSizga qolgan qarzimiz: <b>${formatMoney(left, party.balanceCurrency)}</b>` : "") +
        "\n\nFarq bo'lsa, shu yerga yozing."
    );
  }
  if (party.type !== "CLIENT" || p.kind !== "IN") return;

  if (p.orderId) {
    const order = await prisma.order.findUnique({ where: { id: p.orderId } });
    if (!order) return;
    const left = orderDebt(order);
    return send(
      chat,
      `✅ <b>To'lovingiz qabul qilindi</b>\n\nSumma: ${sum}\nBuyurtma: <b>${escape(order.orderNumber)}</b>\n` +
        (left > 0
          ? `Shu buyurtma bo'yicha qolgan: <b>${formatMoney(left, order.orderCurrency)}</b>`
          : "Bu buyurtma to'liq to'landi. Rahmat!")
    );
  }

  const open = (
    await prisma.order.findMany({
      where: { clientId: party.id, status: { not: "CANCELLED" } },
      orderBy: { createdAt: "desc" },
      take: 200,
    })
  ).filter((o) => orderDebt(o) > 0);
  const lines = open.slice(0, 10).map((o) => `• ${escape(o.orderNumber)} - qolgan: ${formatMoney(orderDebt(o), o.orderCurrency)}`);
  return send(
    chat,
    `✅ <b>To'lovingiz qabul qilindi</b>\n\nSumma: ${sum}` +
      (lines.length
        ? `\n\nBu to'lov qaysi buyurtma uchun ekanini shu yerga yozing, o'shani yopamiz:\n${lines.join("\n")}` +
          (open.length > 10 ? `\n… yana ${open.length - 10} ta` : "")
        : "")
  );
}

async function send(chat: number, text: string) {
  try {
    await sendMessage(chat, text);
  } catch (e) {
    if (!(e instanceof TelegramError && e.unreachable)) console.error("[bot] to'lov xabari:", e instanceof Error ? e.message : e);
  }
}
