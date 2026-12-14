import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ApiError, handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { logFinance } from "@/lib/finance";
import { CREDITOR_TYPES, hasAtMostTwoDecimals, round2 } from "@/lib/finance-core";

// "Qarz yozish": yetkazib beruvchi / qarz beruvchiga qarzimiz oshdi (masalan
// tovar nasiyaga olindi). To'lov (chiqim) qarzni kamaytiradi - Tranzaksiyalar
// orqali, shu yerda emas.
const Body = z.object({
  counterpartyId: z.string().min(1),
  amount: z.number().finite().positive("Summa noldan katta bo'lishi kerak").max(1_000_000_000_000).refine(hasAtMostTwoDecimals, "Ko'pi bilan ikki kasr"),
  currency: z.enum(["UZS", "USD", "EUR", "RUB"]),
  note: z.string().trim().max(300).optional(),
});

export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("finance.write");
    const body = Body.parse(await req.json());
    const party = await prisma.counterparty.findFirst({ where: { id: body.counterpartyId, deletedAt: null } });
    if (!party) throw new ApiError("Kontragent topilmadi", 404, "COUNTERPARTY_NOT_FOUND");
    if (!(CREDITOR_TYPES as readonly string[]).includes(party.type)) {
      throw new ApiError("Qarz faqat yetkazib beruvchi, qarz beruvchi yoki boshqa kontragentga yoziladi (mijoz qarzi buyurtmalardan hisoblanadi)", 422, "NOT_CREDITOR");
    }
    // Qarz bitta valyutada yuritiladi: qarz nolga teng bo'lsa valyutani almashtirish mumkin
    const sameCurrency = party.balanceCurrency === body.currency;
    if (!sameCurrency && Math.abs(party.balanceValue) > 0.009) {
      throw new ApiError(
        `${party.name} qarzi ${party.balanceCurrency}da yuritiladi (${party.balanceValue.toLocaleString("ru-RU")}). Avval uni yoping, keyin ${body.currency}da yozing`,
        409,
        "CURRENCY_MISMATCH"
      );
    }
    const updated = await prisma.counterparty.update({
      where: { id: party.id },
      data: {
        balanceCurrency: body.currency,
        balanceValue: sameCurrency ? { increment: body.amount } : round2(body.amount),
      },
      select: { balanceValue: true, balanceCurrency: true },
    });
    await logFinance(
      session.id,
      "UPDATE",
      `Qarz yozildi: ${party.name} - ${body.amount} ${body.currency}${body.note ? ` (${body.note})` : ""}`
    );
    return jsonOk({ balanceValue: updated.balanceValue, balanceCurrency: updated.balanceCurrency });
  } catch (e) {
    return handleError(e);
  }
}
