import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { clientScope, isClientScoped } from "@/lib/client-scope";
import { authorizePartyWrite } from "./guard";
import { duplicatePhoneResponse, findPhoneDuplicate } from "./phone-check";

const Create = z.object({
  name: z.string().trim().min(1, "Ismi kiritilishi shart"),
  /** Mijoz kompaniyasi (ism alohida, ixtiyoriy) */
  companyName: z.string().trim().max(200).optional(),
  type: z.enum(["CLIENT", "SUPPLIER", "EMPLOYEE", "FOUNDER", "LENDER", "OTHER"]),
  phone: z.string().optional(),
  phone2: z.string().optional(),
  email: z.string().email().optional().or(z.literal("")),
  telegram: z.string().optional(),
  address: z.string().optional(),
  inn: z.string().optional(),
  customerKind: z.enum(["RETAIL", "RESELLER"]).optional(),
  position: z.string().optional(),
  carNumber: z.string().optional(),
});

export async function GET(req: Request) {
  try {
    const session = await requireApiPermission("counterparties.read");
    const url = new URL(req.url);
    const type = url.searchParams.get("type");
    const parties = await prisma.counterparty.findMany({
      where: {
        deletedAt: null,
        ...(type ? { type: type as never } : {}),
        // Sotuvchi/menejer: mijozlar faqat o'zinikilari
        ...(isClientScoped(session) ? { AND: [{ OR: [{ type: { not: "CLIENT" } }, clientScope(session)] }] } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return jsonOk({ parties });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  try {
    const body = Create.parse(await req.json());
    // Mijoz - clients.write, xodim - employees.write ham yetadi
    const session = await authorizePartyWrite(body.type);

    const dup = await findPhoneDuplicate(body.phone, body.type);
    if (dup) return duplicatePhoneResponse(dup, body.type);

    const party = await prisma.counterparty.create({
      data: {
        type: body.type,
        name: body.name,
        companyName: body.companyName || null,
        phone: body.phone || null,
        phone2: body.phone2 || null,
        email: body.email || null,
        telegram: body.telegram || null,
        address: body.address || null,
        inn: body.inn || null,
        // Yangi mijozni yaratgan sotuvchi/menejerga biriktiriladi (rahbar yaratsa - egasiz, keyin biriktiriladi)
        ...(body.type === "CLIENT" && isClientScoped(session) ? { ownerId: session.id } : {}),
        // Mijozda profil har doim bo'ladi (kredit limit, turi uchun)
        ...(body.type === "CLIENT"
          ? { clientProfile: { create: { customerKind: body.customerKind ?? "RETAIL" } } }
          : {}),
        ...(body.type === "SUPPLIER"
          ? { supplierProfile: { create: {} } }
          : {}),
        ...(body.type === "EMPLOYEE"
          ? {
              employee: {
                create: {
                  position: body.position || null,
                  carNumber: body.carNumber || null,
                },
              },
            }
          : {}),
      },
    });

    await prisma.log.create({
      data: {
        userId: session.id,
        screen: body.type === "CLIENT" ? "/mijozlar" : "/kontragentlar",
        action: "CREATE",
        description: `${body.type}: ${body.name}`,
      },
    });

    return jsonOk({ party });
  } catch (e) {
    return handleError(e);
  }
}
