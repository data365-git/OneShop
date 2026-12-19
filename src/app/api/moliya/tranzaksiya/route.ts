import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { notifyPayment } from "@/lib/finance-notify";
import { createPaymentBody, createPaymentsDetailed, logFinance, paymentInclude, toPaymentRow } from "@/lib/finance";
import { prisma } from "@/lib/prisma";
import { IN_TYPES, transactionNumber } from "@/lib/finance-core";

// "Yangi to'lov": kirim, chiqim yoki hisoblar orasida ko'chirish. Bo'lish
// (bir nechta kategoriya), komissiya, fayl, takroriy belgisi, kurs - hammasi
// shu yerda; balans `lib/finance.ts` dagi umumiy qoida bilan yangilanadi.

export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("finance.write");
    const body = createPaymentBody.parse(await req.json());
    const { payments: created, warnings } = await createPaymentsDetailed(session.id, body);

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

    // Mijozga "qabul qilindi", ta'minotchiga "to'ladik" (fonda, Telegram sekin bo'lsa ham kutilmaydi)
    if (body.kind !== "TRANSFER" && body.counterpartyId && main.status === "CONFIRMED") {
      notifyPayment({
        counterpartyId: body.counterpartyId,
        kind: IN_TYPES.includes(main.type) ? "IN" : "OUT",
        amount: total,
        currency: main.currency,
        orderId: main.orderId,
      }).catch((e) => console.error("[bot] to'lov xabari:", e));
    }

    // Chek uchun tayyor qator (qarz to'lovidan keyin chop etiladi)
    const full = await prisma.payment.findUnique({ where: { id: main.id }, include: paymentInclude });
    return jsonOk({ payment: main, payments: created, warnings, receipt: full ? toPaymentRow(full) : null });
  } catch (e) {
    return handleError(e);
  }
}
