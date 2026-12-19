import { clientScope } from "@/lib/client-scope";
import { prisma } from "@/lib/prisma";
import { ApiError, handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { ensureStages } from "../../../stages";

// Lidni mijozga aylantirish: voronka LEAD -> BUYER, birinchi xaridor bosqichi
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("clients.write");
    const { id } = await params;
    const lead = await prisma.counterparty.findFirst({
      where: { id, type: "CLIENT", deletedAt: null, ...clientScope(session), clientProfile: { is: { funnel: "LEAD" } } },
      include: { clientProfile: true },
    });
    if (!lead) throw new ApiError("Lid topilmadi (allaqachon mijozga aylantirilgan bo'lishi mumkin)", 404, "NOT_FOUND");

    const buyer = (await ensureStages("BUYER"))[0];
    await prisma.$transaction(async (tx) => {
      await tx.clientProfile.update({
        where: { counterpartyId: id },
        data: { funnel: "BUYER", stage: buyer.stageKey },
      });
      await tx.crmStageHistory.create({
        data: {
          clientId: id,
          funnel: "BUYER",
          fromStage: lead.clientProfile?.stage ?? null,
          toStage: buyer.stageKey,
          stageConfigId: buyer.id,
          reason: "Lid mijozga aylantirildi",
          changedBy: session.id,
        },
      });
      await tx.log.create({
        data: { userId: session.id, screen: "/crm", action: "UPDATE", description: `Lid mijozga aylantirildi: ${lead.name}` },
      });
    });
    return jsonOk({ ok: true, clientId: id });
  } catch (e) {
    return handleError(e);
  }
}
