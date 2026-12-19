import { clientScope } from "@/lib/client-scope";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { unlinkIfPhoneChanged } from "@/lib/bot/identity";
import { ApiError, handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { duplicatePhoneResponse, findPhoneDuplicate } from "../../../counterparties/phone-check";
import { ensureStages } from "../../stages";

const Patch = z.object({
  name: z.string().trim().min(1, "Ismi kiritilishi shart").optional(),
  phone: z.string().trim().nullable().optional(),
  source: z.string().trim().max(100).nullable().optional(),
  note: z.string().trim().max(1000).nullable().optional(),
  stage: z.string().optional(),
  reason: z.string().trim().max(300).optional(),
});

async function loadLead(id: string, session: { id: string; role?: string | null; permissions?: readonly string[] }) {
  const lead = await prisma.counterparty.findFirst({
    where: { id, type: "CLIENT", deletedAt: null, ...clientScope(session), clientProfile: { is: { funnel: "LEAD" } } },
    include: { clientProfile: true },
  });
  if (!lead) throw new ApiError("Lid topilmadi (mijozga aylantirilgan yoki o'chirilgan bo'lishi mumkin)", 404, "NOT_FOUND");
  return lead;
}

// Tahrirlash va bosqichga o'tkazish
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("clients.write");
    const { id } = await params;
    const body = Patch.parse(await req.json());
    const lead = await loadLead(id, session);

    if (body.phone !== undefined && body.phone && body.phone !== lead.phone) {
      const dup = await findPhoneDuplicate(body.phone, "CLIENT", id);
      if (dup) return duplicatePhoneResponse(dup, "CLIENT");
    }

    let stageCfg: Awaited<ReturnType<typeof ensureStages>>[number] | undefined;
    if (body.stage !== undefined && body.stage !== lead.clientProfile?.stage) {
      const stages = await ensureStages("LEAD");
      stageCfg = stages.find((s) => s.stageKey === body.stage);
      if (!stageCfg) return jsonErr("Bunday bosqich yo'q", 422);
      if (stageCfg.requiresReason && !body.reason) {
        return jsonErr(`"${stageCfg.label}" bosqichiga o'tkazish uchun sababni yozing`, 422, "REASON_REQUIRED");
      }
    }

    await prisma.$transaction(async (tx) => {
      await tx.counterparty.update({
        where: { id },
        data: {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.phone !== undefined ? { phone: body.phone || null } : {}),
          ...(body.note !== undefined ? { notes: body.note || null } : {}),
        },
      });
      await tx.clientProfile.update({
        where: { counterpartyId: id },
        data: {
          ...(body.source !== undefined ? { source: body.source || null } : {}),
          ...(stageCfg ? { stage: stageCfg.stageKey } : {}),
        },
      });
      if (stageCfg) {
        await tx.crmStageHistory.create({
          data: {
            clientId: id,
            funnel: "LEAD",
            fromStage: lead.clientProfile?.stage ?? null,
            toStage: stageCfg.stageKey,
            stageConfigId: stageCfg.id,
            reason: body.reason || null,
            changedBy: session.id,
          },
        });
      }
      await tx.log.create({
        data: {
          userId: session.id,
          screen: "/crm",
          action: "UPDATE",
          description: stageCfg ? `Lid "${lead.name}": ${lead.clientProfile?.stage} -> ${stageCfg.stageKey}` : `Lid yangilandi: ${lead.name}`,
        },
      });
    });
    if (body.phone !== undefined) await unlinkIfPhoneChanged(lead, { phone: body.phone, phone2: lead.phone2 });
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}

// O'chirish: buyurtmasi yo'q lid arxivlanadi (deletedAt)
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("clients.write");
    const { id } = await params;
    const lead = await loadLead(id, session);
    const orders = await prisma.order.count({ where: { clientId: id } });
    if (orders > 0) {
      return jsonErr(
        "Bu lidning buyurtmalari bor - o'chirib bo'lmaydi. Uni \"Mijozga aylantirish\" orqali mijozlar ro'yxatiga o'tkazing.",
        409,
        "HAS_ORDERS"
      );
    }
    await prisma.$transaction(async (tx) => {
      await tx.counterparty.update({ where: { id }, data: { deletedAt: new Date() } });
      await tx.log.create({
        data: { userId: session.id, screen: "/crm", action: "DELETE", description: `Lid o'chirildi: ${lead.name}` },
      });
    });
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
