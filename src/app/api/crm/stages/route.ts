import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { ensureStages } from "../stages";
import { STAGE_COLORS } from "./palette";

const Funnel = z.enum(["LEAD", "BUYER"]);

const Create = z.object({
  funnel: Funnel,
  label: z.string().trim().min(1, "Bosqich nomini kiriting").max(60, "Nom 60 belgidan oshmasin"),
  color: z.enum(STAGE_COLORS).default("#3b82f6"),
  isTerminal: z.boolean().default(false),
  requiresReason: z.boolean().default(false),
  requiresResaleDate: z.boolean().default(false),
  reasons: z.array(z.string().trim().min(1).max(120)).max(30).default([]),
});

function slugify(label: string) {
  const s = label
    .toLowerCase()
    .replace(/['`‘’ʻʼ]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  return s || "bosqich";
}

// Bosqichlar ro'yxati + har bir bosqichdagi lidlar soni
export async function GET(req: Request) {
  try {
    await requireApiPermission("settings.read");
    const f = Funnel.safeParse(new URL(req.url).searchParams.get("funnel"));
    if (!f.success) return jsonErr("funnel LEAD yoki BUYER bo'lishi kerak", 422);
    const stages = await ensureStages(f.data);
    const rows = await prisma.clientProfile.groupBy({
      by: ["stage"],
      where: { funnel: f.data, counterparty: { deletedAt: null } },
      _count: { _all: true },
    });
    const counts = new Map(rows.map((r) => [r.stage, r._count._all]));
    return jsonOk({
      stages: stages.map((s) => ({ ...s, reasons: s.reasons.map((r) => r.reasonLabel), leadCount: counts.get(s.stageKey) ?? 0 })),
    });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("settings.write");
    const body = Create.parse(await req.json());
    const existing = await ensureStages(body.funnel);
    if (existing.some((s) => s.label.toLowerCase() === body.label.toLowerCase())) {
      return jsonErr("Bu nomli bosqich allaqachon bor", 409, "DUPLICATE");
    }
    const keys = new Set(existing.map((s) => s.stageKey));
    const base = slugify(body.label);
    let stageKey = base;
    for (let i = 2; keys.has(stageKey); i++) stageKey = `${base}_${i}`;
    const order = existing.reduce((m, s) => Math.max(m, s.order), 0) + 1;

    const stage = await prisma.$transaction(async (tx) => {
      const created = await tx.crmStageConfig.create({
        data: {
          funnel: body.funnel,
          stageKey,
          label: body.label,
          order,
          color: body.color,
          isTerminal: body.isTerminal,
          requiresReason: body.requiresReason,
          requiresResaleDate: body.funnel === "BUYER" ? body.requiresResaleDate : false,
          reasons: { create: body.reasons.map((reasonLabel) => ({ reasonLabel })) },
        },
      });
      await tx.log.create({
        data: { userId: session.id, screen: "/sozlamalar", action: "CREATE", description: `CRM bosqichi yaratildi: ${created.label} (${body.funnel})` },
      });
      return created;
    });
    return jsonOk({ stage });
  } catch (e) {
    return handleError(e);
  }
}
