import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { ensureOrderStages, normalizeOrderStageOrder } from "@/lib/order-stages";
import { ORDER_STAGE_COLORS } from "@/lib/order-stage-palette";

const Create = z.object({
  status: z.enum([
    "YANGI_SOROV", "MASLAHAT_BERILDI", "NARX_KELISHILDI", "BUYURTMA_OLINDI", "YETKAZILMOQDA", "YAKUNLANDI",
    "PROPOSAL", "NEW", "PROCESSING", "READY", "DELIVERED", "CANCELLED",
  ]),
  name: z.string().trim().min(1, "Bosqich nomini kiriting").max(60, "Nom 60 belgidan oshmasin"),
  color: z.enum(ORDER_STAGE_COLORS).default("blue"),
  description: z.string().trim().max(200, "Tavsif 200 belgidan oshmasin").optional(),
});

// Bosqichlar ro'yxati (arxivdagilari ham) + har bir bosqichdagi buyurtmalar soni
export async function GET() {
  try {
    await requireApiPermission("settings.read");
    const stages = await ensureOrderStages();
    const rows = await prisma.order.groupBy({ by: ["status", "stageId"], _count: { _all: true } });
    const counts = new Map<string, number>();
    for (const s of stages) {
      if (s.isSystem) {
        const n = rows.filter((r) => r.status === s.status && r.stageId === null).reduce((a, r) => a + r._count._all, 0);
        counts.set(s.id, n);
      } else {
        counts.set(s.id, rows.filter((r) => r.stageId === s.id).reduce((a, r) => a + r._count._all, 0));
      }
    }
    return jsonOk({
      stages: stages.map((s) => ({
        id: s.id,
        status: s.status,
        isSystem: s.isSystem,
        name: s.name,
        color: s.color,
        description: s.description,
        sortOrder: s.sortOrder,
        hidden: s.hidden,
        archivedAt: s.archivedAt?.toISOString() ?? null,
        orderCount: counts.get(s.id) ?? 0,
      })),
    });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("settings.write");
    const body = Create.parse(await req.json());
    const existing = await ensureOrderStages();
    if (existing.some((s) => s.status === body.status && !s.archivedAt && s.name.toLowerCase() === body.name.toLowerCase())) {
      return jsonErr("Bu holatda shu nomli bosqich allaqachon bor", 409, "DUPLICATE");
    }
    const sameStatus = existing.filter((s) => s.status === body.status);
    const sortOrder = sameStatus.reduce((m, s) => Math.max(m, s.sortOrder), 0) + 1;
    const stage = await prisma.$transaction(async (tx) => {
      const created = await tx.orderStage.create({
        data: { status: body.status, isSystem: false, name: body.name, color: body.color, description: body.description || null, sortOrder },
      });
      await normalizeOrderStageOrder(tx);
      await tx.log.create({
        data: { userId: session.id, screen: "/sozlamalar", action: "CREATE", description: `Buyurtma bosqichi yaratildi: ${created.name}` },
      });
      return created;
    });
    return jsonOk({ stage });
  } catch (e) {
    return handleError(e);
  }
}
