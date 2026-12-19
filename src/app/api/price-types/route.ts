import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { canEditPrices, currentPriceMap, loadPriceTypes, requirePriceEdit } from "@/lib/product-prices";

/** ?productId=... bo'lsa shu mahsulot narxlari ham ({KEY: price}); canEdit - narx o'zgartirish ruxsati bor-yo'qligi */
export async function GET(req: Request) {
  try {
    const session = await requireApiPermission("catalog.read");
    const productId = new URL(req.url).searchParams.get("productId");
    return jsonOk({
      types: await loadPriceTypes(prisma, { all: true }),
      prices: productId ? await currentPriceMap(prisma, productId) : {},
      canEdit: canEditPrices(session),
    });
  } catch (e) {
    return handleError(e);
  }
}

const Create = z.object({ name: z.string().trim().min(1, "Nomini yozing").max(40, "Nomi 40 belgidan oshmasin") });

/** Yangi narx turi (masalan: "VIP"). Kalit nomdan yasaladi */
export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("catalog.read");
    requirePriceEdit(session);
    const { name } = Create.parse(await req.json());
    const key =
      name
        .normalize("NFKD")
        .replace(/[^\x00-\x7F]/g, "")
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 24) || `T${Date.now().toString(36).toUpperCase()}`;
    if (await prisma.priceType.findFirst({ where: { OR: [{ key }, { name: { equals: name, mode: "insensitive" } }] } })) {
      return jsonErr(`"${name}" narx turi allaqachon bor`, 409, "DUPLICATE");
    }
    const max = await prisma.priceType.aggregate({ _max: { sortOrder: true } });
    const type = await prisma.priceType.create({ data: { key, name, sortOrder: (max._max.sortOrder ?? 0) + 1 } });
    await prisma.log.create({
      data: { userId: session.id, screen: "/katalog", action: "CREATE", description: `Narx turi qo'shildi: ${name}` },
    });
    return jsonOk({ type });
  } catch (e) {
    return handleError(e);
  }
}
