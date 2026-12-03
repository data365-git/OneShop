import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { logFinance, recurringBody } from "@/lib/finance";

// Takroriy to'lovlar: obunalar va doimiy xizmatlar ro'yxati

export async function GET() {
  try {
    await requireApiPermission("finance.read");
    const items = await prisma.recurringPayment.findMany({
      orderBy: [{ isActive: "desc" }, { nextDueOn: "asc" }],
      include: { account: { select: { name: true } }, category: { select: { name: true } } },
    });
    return jsonOk({ items });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("finance.write");
    const body = recurringBody.parse(await req.json());
    if (body.accountId) {
      const acc = await prisma.account.findUnique({ where: { id: body.accountId } });
      if (!acc) return jsonErr("Hisob topilmadi", 404);
      if (acc.currency !== body.currency) return jsonErr("Hisob valyutasi to'lov valyutasiga mos emas", 422);
    }
    const item = await prisma.recurringPayment.create({
      data: {
        ...body,
        accountId: body.accountId || null,
        categoryId: body.categoryId || null,
        department: body.department || null,
        counterpartyName: body.counterpartyName || null,
        notes: body.notes || null,
        nextDueOn: new Date(body.nextDueOn),
      },
    });
    await logFinance(session.id, "CREATE", `Takroriy to'lov: ${item.name}`);
    return jsonOk({ item });
  } catch (e) {
    return handleError(e);
  }
}
