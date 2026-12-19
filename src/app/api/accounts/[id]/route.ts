import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { hasPermission } from "@/lib/auth";

const optText = (max: number) => z.string().trim().max(max).nullable().optional();

// Balans bu yerda o'zgarmaydi: u operatsiyalardan yig'iladi. Haqiqiy pulga
// moslash - "Balansni to'g'rilash" (`/adjust`) orqali, iz qoldirib.
const Patch = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  type: z.enum(["CASH", "BANK"]).optional(),
  currency: z.enum(["UZS", "USD", "EUR", "RUB"]).optional(),
  isActive: z.boolean().optional(),
  accountNumber: optText(60),
  color: optText(30),
  groupName: optText(60),
  notes: optText(500),
  sortOrder: z.number().int().optional(),
  /** Faqat hali operatsiyasi bo'lmagan hisobda o'zgaradi */
  openingBalance: z.number().finite().optional(),
});

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const session = await requireApiPermission("finance.write");
    const { id } = await params;
    const body = Patch.parse(await req.json());
    const current = await prisma.account.findUnique({ where: { id } });
    if (!current) return jsonErr("Hisob topilmadi", 404);
    const typeChanged = !!body.type && body.type !== current.type;
    const currencyChanged = !!body.currency && body.currency !== current.currency;
    const openingChanged = body.openingBalance !== undefined && body.openingBalance !== current.openingBalance;
    if (typeChanged || currencyChanged || openingChanged) {
      const used = await prisma.payment.count({
        where: { OR: [{ accountId: id }, { targetAccountId: id }] },
      });
      if (used > 0) {
        if (currencyChanged) return jsonErr("Operatsiyasi bor hisobning valyutasi o'zgarmaydi", 409, "CURRENCY_LOCKED");
        if (typeChanged) {
          return jsonErr("Operatsiyasi bor hisobning turi (naqd / bank) o'zgarmaydi - eski yozuvlar aralashib ketadi", 409, "TYPE_LOCKED");
        }
        return jsonErr(
          "Operatsiyasi bor hisobning boshlang'ich qoldig'i o'zgarmaydi - \"Balansni to'g'rilash\" dan foydalaning",
          409,
          "OPENING_LOCKED"
        );
      }
    }
    if (body.isActive === false && current.isActive) {
      const active = await prisma.account.count({ where: { isActive: true } });
      if (active <= 1) return jsonErr("Kamida 1 ta faol hisob qolishi shart", 409, "ACCOUNT_LAST");
    }
    const account = await prisma.account.update({
      where: { id },
      data: {
        ...body,
        // Operatsiyasiz hisobda boshlang'ich qoldiq = joriy balans
        ...(openingChanged ? { balanceCache: body.openingBalance } : {}),
        accountNumber: body.accountNumber === undefined ? undefined : body.accountNumber || null,
        color: body.color === undefined ? undefined : body.color || null,
        groupName: body.groupName === undefined ? undefined : body.groupName || null,
        notes: body.notes === undefined ? undefined : body.notes || null,
      },
    });
    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/moliya/hisoblar",
        action: "UPDATE",
        description: `Hisob o'zgartirildi: ${account.name}`,
      },
    });
    return jsonOk({ account });
  } catch (e) {
    return handleError(e);
  }
}

// O'chirish. Ishlatilmagan - darhol. Ishlatilgan - faqat operatsiyalarini shu
// valyutadagi boshqa hisobga ko'chirib (`?reassignTo=`), boshlang'ich qoldiq
// ham o'tadi - umumiy pul o'zgarmaydi. Operatsiyalarni o'chiradigan yo'l YO'Q.
export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const session = await requireApiPermission("finance.write");
    const { id } = await params;
    const reassignTo = new URL(req.url).searchParams.get("reassignTo") || null;
    const account = await prisma.account.findUnique({ where: { id } });
    if (!account) return jsonErr("Hisob topilmadi", 404);
    const total = await prisma.account.count();
    if (total <= 1) return jsonErr("Kamida 1 ta hisob qolishi shart", 409, "ACCOUNT_LAST");

    const used = await prisma.payment.count({
      where: { OR: [{ accountId: id }, { targetAccountId: id }] },
    });
    if (used > 0 && !reassignTo) {
      return jsonErr(
        `Bu hisobda ${used} ta operatsiya bor. Arxivlang yoki operatsiyalarini shu valyutadagi boshqa hisobga ko'chirib o'chiring.`,
        409,
        "IN_USE",
        { count: used }
      );
    }

    // Operatsiyalarni boshqa hisobga ko'chirish - jiddiy amal, faqat finance.manage
    if (used > 0 && !hasPermission(session, "finance.manage")) {
      return jsonErr("Operatsiyalarni ko'chirish uchun moliyani boshqarish ruxsati kerak", 403, "FORBIDDEN");
    }

    let targetName: string | null = null;
    await prisma.$transaction(async (tx) => {
      if (used > 0 && reassignTo) {
        const target = await tx.account.findUnique({ where: { id: reassignTo } });
        if (!target || target.id === id || target.currency !== account.currency || !target.isActive) {
          throw Object.assign(new Error("Shu valyutadagi, faol boshqa hisobni tanlang"), { status: 422 });
        }
        const between = await tx.payment.count({
          where: {
            type: "TRANSFER",
            OR: [
              { accountId: id, targetAccountId: target.id },
              { accountId: target.id, targetAccountId: id },
            ],
          },
        });
        if (between > 0) {
          throw Object.assign(
            new Error("Bu hisoblar o'rtasida ko'chirishlar bor - o'zidan o'ziga bo'lib qoladi. Boshqa hisobni tanlang yoki arxivlang."),
            { status: 409 }
          );
        }
        targetName = target.name;
        await tx.payment.updateMany({ where: { accountId: id }, data: { accountId: target.id } });
        await tx.payment.updateMany({ where: { targetAccountId: id }, data: { targetAccountId: target.id } });
        await tx.account.update({
          where: { id: target.id },
          data: {
            balanceCache: { increment: account.balanceCache },
            openingBalance: { increment: account.openingBalance },
          },
        });
      }
      await tx.recurringPayment.updateMany({ where: { accountId: id }, data: { accountId: reassignTo } });
      await tx.account.delete({ where: { id } });
    });

    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/moliya/hisoblar",
        action: "DELETE",
        description: targetName
          ? `Hisob o'chirildi: ${account.name} (operatsiyalari "${targetName}" ga ko'chirildi)`
          : `Hisob o'chirildi: ${account.name}`,
      },
    });
    return jsonOk({ ok: true });
  } catch (e) {
    if (e instanceof Error && "status" in e) {
      return jsonErr(e.message, (e as Error & { status: number }).status);
    }
    return handleError(e);
  }
}
