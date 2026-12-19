import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ApiError, handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { applyPaymentChange, ensureSystemCategory } from "@/lib/finance";
import { txTypeFor } from "@/lib/finance-core";
import { canBookExpense, kindLabel } from "@/lib/order-expense";
import { sellerScope } from "../../../../helpers";

const Body = z.object({
  /** Pul chiqadigan hisob (kassa/karta) - buyurtma valyutasida bo'lishi kerak */
  accountId: z.string().min(1, "Hisobni tanlang"),
});

const EXPENSE_CATEGORY = "Buyurtma xarajati";

/**
 * Kompaniya hisobiga qilingan buyurtma xarajatini Moliyaga chiqim sifatida yozadi (bir bosishli tasdiq).
 * Bitta tranzaksiyada: Moliya chiqimi + hisob balansi + kontragent xarajati + buyurtma qatori belgisi + audit.
 * Qayta bosilsa ikkinchi chiqim yaratilmaydi (qator allaqachon yozilgan bo'lsa 409).
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string; itemId: string }> }
) {
  try {
    const session = await requireApiPermission("orders.write");
    await requireApiPermission("finance.write");
    const { id, itemId } = await params;
    const { accountId } = Body.parse(await req.json());

    const order = await prisma.order.findFirst({ where: { id, ...sellerScope(session) } });
    if (!order) return jsonErr("Buyurtma topilmadi", 404, "NOT_FOUND");

    const result = await prisma.$transaction(async (tx) => {
      // Qatorni band qilamiz: faqat hali yozilmagan bo'lsa (ikki marta bosishdan himoya)
      const item = await tx.orderAdditionalItem.findFirst({ where: { id: itemId, orderId: id } });
      if (!item) throw new ApiError("Xarajat qatori topilmadi", 404, "NOT_FOUND");
      if (item.paidBy !== "COMPANY") {
        throw new ApiError("Bu xarajat mijoz zimmasida - Moliyaga chiqim sifatida yozilmaydi", 422, "NOT_COMPANY");
      }
      if (!canBookExpense(item)) throw new ApiError("Bu xarajat allaqachon Moliyaga yozilgan", 409, "ALREADY_BOOKED");
      if (!(item.totalPrice > 0)) throw new ApiError("Xarajat summasi noldan katta bo'lishi kerak", 422, "AMOUNT_REQUIRED");

      const account = await tx.account.findUnique({ where: { id: accountId } });
      if (!account) throw new ApiError("Hisob topilmadi", 404, "ACCOUNT_NOT_FOUND");
      if (!account.isActive) throw new ApiError("Arxivdagi hisobdan to'lab bo'lmaydi", 409, "ACCOUNT_ARCHIVED");
      if (account.currency !== item.currency) {
        throw new ApiError(
          `Xarajat ${item.currency}da, hisob ${account.currency}da. ${item.currency} hisobini tanlang`,
          422,
          "CURRENCY_MISMATCH"
        );
      }

      const label = kindLabel(item.kind, item.name);
      const paidTo = item.paidToName?.trim() || null;
      // Kimga to'langan: avval aniq id, bo'lmasa ism bo'yicha mavjud xodim/yetkazib beruvchi
      const party = item.paidToId
        ? await tx.counterparty.findFirst({ where: { id: item.paidToId, deletedAt: null }, select: { id: true, name: true } })
        : paidTo
          ? await tx.counterparty.findFirst({
              where: { deletedAt: null, name: { equals: paidTo, mode: "insensitive" }, type: { in: ["EMPLOYEE", "SUPPLIER", "OTHER"] } },
              select: { id: true, name: true },
            })
          : null;
      const category = await ensureSystemCategory(tx, EXPENSE_CATEGORY, "expense");

      const payment = await tx.payment.create({
        data: {
          type: txTypeFor(account.type, "OUT"),
          accountId: account.id,
          amount: item.totalPrice,
          currency: account.currency,
          paymentMethod: account.type === "CASH" ? "CASH" : "BANK",
          sourceType: "EXPENSE",
          sourceId: item.id,
          sourceLabel: order.orderNumber,
          orderId: id,
          categoryId: category.id,
          // Kontragent balansiga tegmaslik uchun counterpartyId qo'yilmaydi: ism saqlanadi
          counterpartyNameSnapshot: paidTo,
          description: `${order.orderNumber}: ${label}${paidTo ? ` - ${paidTo}` : ""}`,
          createdById: session.id,
        },
      });
      // Hisob yetmasa INSUFFICIENT_FUNDS (naqd kassada yo'q bo'lsa, olmadi)
      await applyPaymentChange(tx, null, payment);

      const marked = await tx.orderAdditionalItem.updateMany({
        where: { id: item.id, expensePaymentId: null },
        data: { expensePaymentId: payment.id, expenseBookedAt: new Date(), ...(party ? { paidToId: party.id } : {}) },
      });
      if (marked.count !== 1) throw new ApiError("Bu xarajat allaqachon Moliyaga yozilgan", 409, "ALREADY_BOOKED");

      if (party) {
        await tx.counterpartyExpense.create({
          data: {
            counterpartyId: party.id,
            orderId: id,
            expenseType: label,
            amount: item.totalPrice,
            currency: item.currency,
          },
        });
      }
      await tx.orderEditLog.create({
        data: {
          orderId: id,
          userId: session.id,
          userName: session.name,
          summary: `Xarajat Moliyaga yozildi: ${label}`,
          changes: [{ field: "expense", label: `Xarajat Moliyaga yozildi: ${label}`, from: "-", to: `${item.totalPrice} ${item.currency}${paidTo ? ` (${paidTo})` : ""}` }],
        },
      });
      await tx.log.create({
        data: {
          userId: session.id,
          screen: `/buyurtmalar/${id}`,
          action: "UPDATE",
          description: `${order.orderNumber}: ${label} ${item.totalPrice} ${item.currency} Moliyaga chiqim (${account.name})${paidTo ? `, kimga: ${paidTo}` : ""}`,
        },
      });
      return { paymentId: payment.id, seq: payment.seq, linkedParty: !!party };
    });

    return jsonOk(result);
  } catch (e) {
    return handleError(e);
  }
}
