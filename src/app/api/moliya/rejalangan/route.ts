import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { logFinance } from "@/lib/finance";
import { plannedBody, plannedList } from "@/lib/budget";

// Rejalangan to'lovlar: kelajakdagi aniq kirim yoki chiqim

export async function GET(req: Request) {
  try {
    await requireApiPermission("finance.read");
    const year = Number(new URL(req.url).searchParams.get("year")) || new Date().getFullYear();
    return jsonOk({ items: await plannedList(year) });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("finance.write");
    const body = plannedBody.parse(await req.json());
    if (body.categoryId) {
      const c = await prisma.transactionCategory.findUnique({ where: { id: body.categoryId } });
      if (!c) return jsonErr("Kategoriya topilmadi", 404);
      if (c.type !== body.type) return jsonErr("Kategoriya turi to'lov turiga mos emas", 422);
    }
    if (body.status === "PAID") {
      return jsonErr("Yangi reja \"to'langan\" holatida yaratilmaydi - avval reja qiling, keyin to'lovni kiriting", 422, "PLANNED_NEEDS_PAYMENT");
    }
    const item = await prisma.plannedPayment.create({
      data: {
        type: body.type,
        title: body.title,
        amount: body.amount,
        currency: body.currency,
        dueDate: new Date(`${body.dueDate}T00:00:00.000Z`),
        categoryId: body.categoryId || null,
        note: body.note || null,
        status: body.status ?? "PLANNED",
        paidAt: null,
        createdById: session.id,
      },
    });
    await logFinance(session.id, "CREATE", `Rejalangan to'lov: ${item.title}`);
    return jsonOk({ id: item.id });
  } catch (e) {
    return handleError(e);
  }
}
