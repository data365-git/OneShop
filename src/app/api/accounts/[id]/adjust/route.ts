import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { applyPaymentChange, latestUsdRate, logFinance } from "@/lib/finance";
import { round2, txTypeFor, usdAmountFor } from "@/lib/finance-core";

// "Balansni to'g'rilash (korrektirovka)": hisobdagi haqiqiy pul kiritiladi,
// farq alohida ADJUSTMENT operatsiyasi bo'lib yoziladi - iz qoladi.
const Body = z.object({
  actualBalance: z.number().finite(),
  note: z.string().trim().max(300).optional(),
});

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("finance.manage");
    const { id } = await params;
    const body = Body.parse(await req.json());
    const account = await prisma.account.findUnique({ where: { id } });
    if (!account) return jsonErr("Hisob topilmadi", 404);
    const delta = round2(body.actualBalance - account.balanceCache);
    if (delta === 0) return jsonErr("Balans allaqachon shu summaga teng", 422, "NO_CHANGE");
    const rate = await latestUsdRate(account.currency);
    const payment = await prisma.$transaction(async (tx) => {
      const p = await tx.payment.create({
        data: {
          type: txTypeFor(account.type, delta > 0 ? "IN" : "OUT"),
          accountId: account.id,
          amount: Math.abs(delta),
          currency: account.currency,
          sourceType: "ADJUSTMENT",
          paymentMethod: account.type === "CASH" ? "CASH" : "BANK",
          description: `Balansni to'g'rilash: ${round2(account.balanceCache)} -> ${round2(body.actualBalance)}${body.note ? ` (${body.note})` : ""}`,
          exchangeRateSnapshot: account.currency === "USD" ? null : rate,
          usdAmount: usdAmountFor(Math.abs(delta), account.currency, rate),
          createdById: session.id,
        },
      });
      await applyPaymentChange(tx, null, p, { allowNegative: true });
      return p;
    });
    await logFinance(session.id, "UPDATE", `Balans to'g'rilandi: ${account.name} (${delta > 0 ? "+" : ""}${delta} ${account.currency})`);
    return jsonOk({ payment });
  } catch (e) {
    return handleError(e);
  }
}
