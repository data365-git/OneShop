import { z } from "zod";
import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { buildPaymentWhere, logFinance, purgePayments } from "@/lib/finance";

const ClearBody = z
  .object({
    // Sahifadagi faol filtrlar: berilsa, faqat shularga mos operatsiyalar o'chadi
    filters: z
      .object({
        q: z.string().max(200).optional(),
        dir: z.string().max(20).optional(),
        from: z.string().max(10).optional(),
        to: z.string().max(10).optional(),
      })
      .optional(),
  })
  .optional();

// "Korzinani tozalash" - butunlay o'chadi (bazada iz qoladi). Filtr berilsa -
// faqat filtrga mos qatorlar, aks holda hammasi. Faqat finance.delete_permanent
export async function DELETE(req: Request) {
  try {
    const session = await requireApiPermission("finance.delete_permanent");
    const raw = await req.text();
    const body = ClearBody.parse(raw ? JSON.parse(raw) : undefined);
    const f = body?.filters;
    let count: number;
    if (f && (f.q?.trim() || f.dir || f.from || f.to)) {
      const found = await prisma.payment.findMany({
        where: buildPaymentWhere({ q: f.q, dir: f.dir, from: f.from, to: f.to }, { trash: true }),
        select: { id: true },
      });
      count = found.length ? await purgePayments(found.map((p) => p.id)) : 0;
    } else {
      count = await purgePayments();
    }
    await logFinance(session.id, "DELETE", `Korzina tozalandi: ${count} ta operatsiya`);
    return jsonOk({ count });
  } catch (e) {
    return handleError(e);
  }
}

const Body = z.object({ ids: z.array(z.string().min(1)).min(1).max(500) });

// Tanlangan operatsiyalarni korzinadan butunlay o'chirish (finance.delete_permanent)
export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("finance.delete_permanent");
    const { ids } = Body.parse(await req.json());
    const count = await purgePayments(ids);
    await logFinance(session.id, "DELETE", `Korzinadan butunlay o'chirildi: ${count} ta operatsiya`);
    return jsonOk({ count });
  } catch (e) {
    return handleError(e);
  }
}
