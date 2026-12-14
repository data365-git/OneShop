import { prisma } from "@/lib/prisma";
import type { CrmFunnel } from "@prisma/client";

// Standart bosqichlar - sozlamada hech narsa bo'lmasa, bir marta yaratiladi.
const DEFAULTS: Record<CrmFunnel, {
  stageKey: string; label: string; color: string; isTerminal?: boolean; requiresReason?: boolean;
  triggersOrderCreation?: boolean; requiresResaleDate?: boolean;
}[]> = {
  LEAD: [
    { stageKey: "new", label: "Yangi lid", color: "#94a3b8" },
    { stageKey: "contacted", label: "Bog'lanildi", color: "#3b82f6" },
    { stageKey: "negotiation", label: "Muzokara", color: "#f59e0b" },
    { stageKey: "offer", label: "Taklif yuborildi", color: "#8b5cf6" },
    { stageKey: "won", label: "Xaridor bo'ldi", color: "#10b981", isTerminal: true, triggersOrderCreation: true },
    { stageKey: "lost", label: "Yo'qotildi", color: "#ef4444", isTerminal: true, requiresReason: true },
  ],
  BUYER: [
    { stageKey: "active", label: "Faol xaridor", color: "#10b981" },
    { stageKey: "vip", label: "VIP mijoz", color: "#f59e0b" },
    { stageKey: "resale_needed", label: "Qayta sotuvni kutmoqda", color: "#8b5cf6", requiresResaleDate: true },
    { stageKey: "inactive", label: "Faol emas", color: "#94a3b8" },
  ],
};

/** Voronka bosqichlari; bo'sh bo'lsa standartlari yaratiladi (bir marta) */
export async function ensureStages(funnel: CrmFunnel) {
  const have = await prisma.crmStageConfig.count({ where: { funnel } });
  if (have === 0) {
    await prisma.crmStageConfig.createMany({
      data: DEFAULTS[funnel].map((s, i) => ({ funnel, order: i + 1, ...s })),
      skipDuplicates: true,
    });
  }
  return prisma.crmStageConfig.findMany({
    where: { funnel },
    orderBy: { order: "asc" },
    include: { reasons: { select: { reasonLabel: true } } },
  });
}
