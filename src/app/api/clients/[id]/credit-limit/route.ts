import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { assertClientVisible } from "@/lib/client-scope";

const Body = z.object({
  creditLimit: z.number().min(0),
  creditLimitCurrency: z.enum(["UZS", "USD", "EUR", "RUB"]),
  creditLimitEnabled: z.boolean(),
});

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiPermission("clients.write");
    const { id } = await params;
    const body = Body.parse(await req.json());
    await assertClientVisible(session, id);

    // Faqat mavjud, arxivda bo'lmagan MIJOZ uchun (boshqa tur yoki noma'lum id emas)
    const client = await prisma.counterparty.findUnique({ where: { id }, select: { type: true, deletedAt: true } });
    if (!client || client.deletedAt || client.type !== "CLIENT") return jsonErr("Mijoz topilmadi", 404);

    const profile = await prisma.clientProfile.upsert({
      where: { counterpartyId: id },
      update: body,
      create: { counterpartyId: id, customerKind: "RETAIL", ...body },
    });
    await prisma.log.create({
      data: {
        userId: session.id,
        screen: `/mijozlar/${id}`,
        action: "UPDATE",
        description: `Kredit limit: ${body.creditLimit} ${body.creditLimitCurrency}${
          body.creditLimitEnabled ? " (yoqilgan)" : " (o'chirilgan)"
        }`,
      },
    });
    return jsonOk({ profile });
  } catch (e) {
    return handleError(e);
  }
}
