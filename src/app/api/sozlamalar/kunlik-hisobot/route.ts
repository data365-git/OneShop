// Kunlik hisobot sozlamasi: soat, yoqilgan/o'chirilgan, hisobot topshiradigan xodimlar. Ruxsat: settings.*
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { loadConfig, saveConfig } from "@/lib/daily-report";

const body = z.object({
  enabled: z.boolean(),
  hour: z.number().int().min(0).max(23),
  reporterIds: z.array(z.string().min(1)).max(200),
});

async function payload() {
  const [config, users] = await Promise.all([
    loadConfig(),
    prisma.user.findMany({
      where: { isActive: true, role: { notIn: ["MIJOZ", "TAMINOTCHI", "HAYDOVCHI"] } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, telegramChatId: true },
    }),
  ]);
  return { config, users: users.map((u) => ({ id: u.id, name: u.name, telegramLinked: !!u.telegramChatId })) };
}

export async function GET() {
  try {
    await requireApiPermission("settings.read");
    return jsonOk(await payload());
  } catch (e) {
    return handleError(e);
  }
}

export async function PUT(req: Request) {
  try {
    const me = await requireApiPermission("settings.write");
    const parsed = body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonErr("Soat 0 dan 23 gacha bo'lishi kerak", 422, "VALIDATION");
    const valid = new Set((await prisma.user.findMany({ where: { id: { in: parsed.data.reporterIds } }, select: { id: true } })).map((u) => u.id));
    const saved = await saveConfig({ ...parsed.data, reporterIds: parsed.data.reporterIds.filter((id) => valid.has(id)) });
    await prisma.log
      .create({
        data: {
          userId: me.id,
          screen: "/sozlamalar",
          action: "UPDATE",
          description: `Kunlik hisobot sozlamasi: ${saved.enabled ? `soat ${saved.hour}:00` : "o'chirilgan"}, xodimlar: ${saved.reporterIds.length} ta`,
        },
      })
      .catch(() => {});
    return jsonOk(await payload());
  } catch (e) {
    return handleError(e);
  }
}
