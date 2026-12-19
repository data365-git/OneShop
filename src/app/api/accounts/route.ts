import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonOk, requireApiPermission } from "@/lib/api";

const optText = (max: number) => z.string().trim().max(max).nullable().optional();

const Create = z.object({
  name: z.string().trim().min(1).max(100),
  type: z.enum(["CASH", "BANK"]),
  currency: z.enum(["UZS", "USD", "EUR", "RUB"]),
  /** Boshlang'ich qoldiq - hisob tizimga kiritilgan paytdagi haqiqiy pul */
  openingBalance: z.number().finite().optional(),
  /** Eski forma bilan moslik: balanceCache = boshlang'ich qoldiq */
  balanceCache: z.number().finite().optional(),
  isActive: z.boolean().default(true),
  accountNumber: optText(60),
  color: optText(30),
  groupName: optText(60),
  notes: optText(500),
  sortOrder: z.number().int().optional(),
});

export async function GET() {
  try {
    await requireApiPermission("finance.read");
    const accounts = await prisma.account.findMany({
      orderBy: [{ isActive: "desc" }, { sortOrder: "asc" }, { name: "asc" }],
    });
    return jsonOk({ accounts });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("finance.write");
    const body = Create.parse(await req.json());
    const opening = body.openingBalance ?? body.balanceCache ?? 0;
    const maxOrder = await prisma.account.aggregate({ _max: { sortOrder: true } });
    const account = await prisma.account.create({
      data: {
        name: body.name,
        type: body.type,
        currency: body.currency,
        isActive: body.isActive,
        openingBalance: opening,
        balanceCache: opening,
        accountNumber: body.accountNumber || null,
        color: body.color || null,
        groupName: body.groupName || null,
        notes: body.notes || null,
        sortOrder: body.sortOrder ?? (maxOrder._max.sortOrder ?? 0) + 1,
      },
    });
    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/moliya/hisoblar",
        action: "CREATE",
        description: `Hisob yaratildi: ${account.name}`,
      },
    });
    return jsonOk({ account });
  } catch (e) {
    return handleError(e);
  }
}
