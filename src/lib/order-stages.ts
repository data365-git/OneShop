import { prisma } from "@/lib/prisma";
import { orderStatusLabel } from "@/lib/labels";
import { SYSTEM_STAGE_DEFAULTS } from "@/lib/order-stage-palette";
import { LEGACY_HIDDEN_STATUSES } from "@/lib/state-machine";

/** Bosqichlarni 10, 20, 30... qilib qayta raqamlaydi (tartib: sortOrder, keyin yaratilgan vaqti) */
export async function normalizeOrderStageOrder(tx: Pick<typeof prisma, "orderStage"> = prisma) {
  const all = await tx.orderStage.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, sortOrder: true } });
  for (let i = 0; i < all.length; i++) {
    const want = (i + 1) * 10;
    if (all[i].sortOrder !== want) await tx.orderStage.update({ where: { id: all[i].id }, data: { sortOrder: want } });
  }
}

/** Har bir holat uchun tizim ustuni bor bo'lishini ta'minlaydi (yo'qlari bir marta yaratiladi) va hammasini qaytaradi */
export async function ensureOrderStages() {
  const have = await prisma.orderStage.findMany({ where: { isSystem: true }, select: { status: true } });
  const haveSet = new Set(have.map((s) => s.status));
  const missing = SYSTEM_STAGE_DEFAULTS.map((d, i) => ({ d, i })).filter(({ d }) => !haveSet.has(d.status));
  if (missing.length > 0) {
    await prisma.orderStage.createMany({
      data: missing.map(({ d, i }) => ({
        status: d.status,
        isSystem: true,
        name: orderStatusLabel[d.status],
        color: d.color,
        // OS-162: CRM bosqichlari va "Taklif" sukut bo'yicha yashirin
        hidden: LEGACY_HIDDEN_STATUSES.includes(d.status),
        sortOrder: (i + 1) * 10,
      })),
    });
    await normalizeOrderStageOrder();
  }
  return prisma.orderStage.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
}
