import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ApiError, handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { ORDER_STAGE_COLORS } from "@/lib/order-stage-palette";

const Patch = z.object({
  name: z.string().trim().min(1, "Bosqich nomini kiriting").max(60, "Nom 60 belgidan oshmasin").optional(),
  color: z.enum(ORDER_STAGE_COLORS).optional(),
  hidden: z.boolean().optional(),
  /** true - arxivga (yashirin + arxiv sanasi), false - arxivdan qaytarish (ko'rinadigan) */
  archived: z.boolean().optional(),
});

async function load(id: string) {
  const s = await prisma.orderStage.findUnique({ where: { id } });
  if (!s) throw new ApiError("Bosqich topilmadi", 404, "NOT_FOUND");
  return s;
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("settings.write");
    const { id } = await params;
    const body = Patch.parse(await req.json());
    const stage = await load(id);

    if (body.name && body.name.toLowerCase() !== stage.name.toLowerCase()) {
      const dup = await prisma.orderStage.findFirst({
        where: { status: stage.status, archivedAt: null, name: { equals: body.name, mode: "insensitive" }, NOT: { id } },
        select: { id: true },
      });
      if (dup) return jsonErr("Bu holatda shu nomli bosqich allaqachon bor", 409, "DUPLICATE");
    }

    const data: Record<string, unknown> = {};
    if (body.name !== undefined) data.name = body.name;
    if (body.color !== undefined) data.color = body.color;
    if (body.hidden !== undefined) data.hidden = body.hidden;
    if (body.archived === true) {
      data.hidden = true;
      data.archivedAt = new Date();
    } else if (body.archived === false) {
      data.hidden = false;
      data.archivedAt = null;
    }

    await prisma.$transaction(async (tx) => {
      await tx.orderStage.update({ where: { id }, data });
      await tx.log.create({
        data: {
          userId: session.id,
          screen: "/sozlamalar",
          action: "UPDATE",
          description: `Buyurtma bosqichi yangilandi: ${body.name ?? stage.name}${body.archived === true ? " (arxivga)" : body.archived === false ? " (arxivdan qaytarildi)" : body.hidden !== undefined ? (body.hidden ? " (yashirildi)" : " (ko'rsatildi)") : ""}`,
        },
      });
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
    if (stage.isSystem) {
      return jsonErr("Tizim bosqichini o'chirib bo'lmaydi - uni yashiring yoki arxivlang", 409, "SYSTEM_STAGE");
    }
    await prisma.$transaction(async (tx) => {
      // Buyurtmalar o'chmaydi: FK SetNull - ular holatining tizim ustuniga qaytadi
      await tx.order.updateMany({ where: { stageId: id }, data: { stageId: null } });
      await tx.orderStage.delete({ where: { id } });
      await tx.log.create({
        data: { userId: session.id, screen: "/sozlamalar", action: "DELETE", description: `Buyurtma bosqichi o'chirildi: ${stage.name}` },
      });
    });
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
