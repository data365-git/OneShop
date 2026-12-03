import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { logFinance } from "@/lib/finance";

// Moliya bo'limlari (xarajat/daromad markazlari)

export async function GET() {
  try {
    await requireApiPermission("finance.read");
    const departments = await prisma.financeDepartment.findMany({
      orderBy: [{ isActive: "desc" }, { sortOrder: "asc" }, { name: "asc" }],
    });
    return jsonOk({ departments });
  } catch (e) {
    return handleError(e);
  }
}

const Body = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(300).nullable().optional(),
  color: z.string().trim().max(30).nullable().optional(),
});

export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("finance.write");
    const body = Body.parse(await req.json());
    const exists = await prisma.financeDepartment.findUnique({ where: { name: body.name } });
    if (exists) return jsonErr(`"${body.name}" bo'limi allaqachon bor`, 409, "TAKEN");
    const max = await prisma.financeDepartment.aggregate({ _max: { sortOrder: true } });
    const department = await prisma.financeDepartment.create({
      data: {
        name: body.name,
        description: body.description || null,
        color: body.color || null,
        sortOrder: (max._max.sortOrder ?? 0) + 1,
      },
    });
    await logFinance(session.id, "CREATE", `Bo'lim: ${department.name}`);
    return jsonOk({ department });
  } catch (e) {
    return handleError(e);
  }
}
