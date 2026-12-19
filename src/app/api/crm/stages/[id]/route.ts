import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ApiError, handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { STAGE_COLORS } from "../palette";

const Patch = z.object({
  label: z.string().trim().min(1, "Bosqich nomini kiriting").max(60, "Nom 60 belgidan oshmasin").optional(),
  color: z.enum(STAGE_COLORS).optional(),
  order: z.number().int().min(0).optional(),
  /** Qo'shni bosqich bilan o'rin almashtirish */
  move: z.enum(["up", "down"]).optional(),
  isTerminal: z.boolean().optional(),
  requiresReason: z.boolean().optional(),
  requiresResaleDate: z.boolean().optional(),
  reasons: z.array(z.string().trim().min(1).max(120)).max(30).optional(),
});

async function load(id: string) {
  const s = await prisma.crmStageConfig.findUnique({ where: { id } });
  if (!s) throw new ApiError("Bosqich topilmadi", 404, "NOT_FOUND");
  return s;
}

function leadsInStage(funnel: "LEAD" | "BUYER", stageKey: string) {
  return prisma.clientProfile.count({ where: { funnel, stage: stageKey, counterparty: { deletedAt: null } } });
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("settings.write");
    const { id } = await params;
    const body = Patch.parse(await req.json());
    const stage = await load(id);

    if (body.label && body.label.toLowerCase() !== stage.label.toLowerCase()) {
      const dup = await prisma.crmStageConfig.findFirst({
        where: { funnel: stage.funnel, label: { equals: body.label, mode: "insensitive" }, NOT: { id } },
        select: { id: true },
      });
      if (dup) return jsonErr("Bu nomli bosqich allaqachon bor", 409, "DUPLICATE");
    }

    await prisma.$transaction(async (tx) => {
      if (body.move) {
        const all = await tx.crmStageConfig.findMany({ where: { funnel: stage.funnel }, orderBy: [{ order: "asc" }, { createdAt: "asc" }] });
        const i = all.findIndex((s) => s.id === id);
        const j = body.move === "up" ? i - 1 : i + 1;
        if (j >= 0 && j < all.length) {
          [all[i], all[j]] = [all[j], all[i]];
          for (let k = 0; k < all.length; k++) {
            if (all[k].order !== k + 1) await tx.crmStageConfig.update({ where: { id: all[k].id }, data: { order: k + 1 } });
          }
        }
      }
      await tx.crmStageConfig.update({
        where: { id },
        data: {
          ...(body.label !== undefined ? { label: body.label } : {}),
          ...(body.color !== undefined ? { color: body.color } : {}),
          ...(body.order !== undefined ? { order: body.order } : {}),
          ...(body.isTerminal !== undefined ? { isTerminal: body.isTerminal } : {}),
          ...(body.requiresReason !== undefined ? { requiresReason: body.requiresReason } : {}),
          ...(body.requiresResaleDate !== undefined && stage.funnel === "BUYER" ? { requiresResaleDate: body.requiresResaleDate } : {}),
        },
      });
      if (body.reasons) {
        const uniq = [...new Set(body.reasons)];
        await tx.crmStageReason.deleteMany({ where: { stageConfigId: id } });
        if (uniq.length) await tx.crmStageReason.createMany({ data: uniq.map((reasonLabel) => ({ stageConfigId: id, reasonLabel })) });
      }
      if (!body.move || Object.keys(body).length > 1) {
        await tx.log.create({
          data: { userId: session.id, screen: "/sozlamalar", action: "UPDATE", description: `CRM bosqichi yangilandi: ${body.label ?? stage.label} (${stage.funnel})` },
        });
      }
    });
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("settings.write");
    const { id } = await params;
    const stage = await load(id);

    const count = await leadsInStage(stage.funnel, stage.stageKey);
    if (count > 0) {
      const who = stage.funnel === "LEAD" ? "lid" : "xaridor";
      return jsonErr(
        `"${stage.label}" bosqichida ${count} ta ${who} bor. Avval ularni boshqa bosqichga o'tkazing, keyin bosqichni o'chiring.`,
        409,
        "HAS_LEADS",
        { count }
      );
    }
    if (!stage.isTerminal) {
      const others = await prisma.crmStageConfig.count({ where: { funnel: stage.funnel, isTerminal: false, NOT: { id } } });
      if (others === 0) {
        return jsonErr("Bu oxirgi oddiy (yakuniy bo'lmagan) bosqich - uni o'chirib bo'lmaydi. Avval boshqa bosqich qo'shing.", 409, "LAST_STAGE");
      }
    }

    await prisma.$transaction(async (tx) => {
      // Tarix yozuvlari saqlanadi (toStage matn sifatida qoladi), faqat bog'lanish uziladi
      await tx.crmStageHistory.updateMany({ where: { stageConfigId: id }, data: { stageConfigId: null } });
      await tx.crmStageConfig.delete({ where: { id } });
      await tx.log.create({
        data: { userId: session.id, screen: "/sozlamalar", action: "DELETE", description: `CRM bosqichi o'chirildi: ${stage.label} (${stage.funnel})` },
      });
    });
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
