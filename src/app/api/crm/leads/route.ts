import { isClientScoped } from "@/lib/client-scope";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { duplicatePhoneResponse, findPhoneDuplicate } from "../../counterparties/phone-check";
import { ensureStages } from "../stages";

const Create = z.object({
  name: z.string().trim().min(1, "Ismi kiritilishi shart"),
  phone: z.string().trim().optional(),
  source: z.string().trim().max(100).optional(),
  note: z.string().trim().max(1000).optional(),
  stage: z.string().optional(),
});

// Yangi lid: mijoz (CLIENT) yozuvi + LEAD voronkasidagi profil
export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("clients.write");
    const body = Create.parse(await req.json());

    const dup = await findPhoneDuplicate(body.phone, "CLIENT");
    if (dup) return duplicatePhoneResponse(dup, "CLIENT");

    const stages = await ensureStages("LEAD");
    const stage = stages.find((s) => s.stageKey === body.stage) ?? stages[0];

    const lead = await prisma.$transaction(async (tx) => {
      const party = await tx.counterparty.create({
        data: {
          type: "CLIENT",
          ...(isClientScoped(session) ? { ownerId: session.id } : {}),
          name: body.name,
          phone: body.phone || null,
          notes: body.note || null,
          clientProfile: {
            create: { customerKind: "RETAIL", funnel: "LEAD", stage: stage.stageKey, source: body.source || null },
          },
        },
      });
      await tx.crmStageHistory.create({
        data: {
          clientId: party.id,
          funnel: "LEAD",
          toStage: stage.stageKey,
          stageConfigId: stage.id,
          reason: "Lid yaratildi",
          changedBy: session.id,
        },
      });
      await tx.log.create({
        data: { userId: session.id, screen: "/crm", action: "CREATE", description: `Lid yaratildi: ${party.name}` },
      });
      return party;
    });
    return jsonOk({ lead });
  } catch (e) {
    return handleError(e);
  }
}
