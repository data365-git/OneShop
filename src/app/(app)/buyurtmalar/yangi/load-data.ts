import { withClientScope } from "@/lib/client-scope";
import { prisma } from "@/lib/prisma";
import { stockByProduct } from "@/lib/stock";

async function loadExchangeRate(): Promise<number> {
  const s = await prisma.setting.findUnique({ where: { key: "exchange_rate_usd" } });
  const v = s?.value as { rate?: number } | null;
  return v?.rate ?? Number(process.env.DEFAULT_EXCHANGE_RATE ?? 12200);
}

/** Yangi buyurtma va tahrirlash formasi uchun umumiy ma'lumotlar */
export async function loadOrderFormData(
  userId: string | undefined,
  extraClientIds: (string | undefined | null)[] = [],
  /** Sotuvchi/menejer bo'lsa mijozlar faqat o'zinikilar (+ Mehmon) */
  scopeSession?: { id: string; role?: string | null; permissions?: readonly string[] } | null
) {
  const [clients, catalog, categories, recipes, rate, accounts, driverEmployees, sellerRows, myEmployee] =
    await Promise.all([
      prisma.counterparty.findMany({
        where: withClientScope({ type: "CLIENT", deletedAt: null }, scopeSession ?? null, { withWalkIn: true }),
        orderBy: { name: "asc" },
        select: { id: true, name: true, phone: true, companyName: true },
        take: 500,
      }),
      prisma.catalogProduct.findMany({
        // Faqat mijozga sotiladigan mahsulotlar - xomashyo bu yerda ko'rinmasligi
        // kerak, ular faqat Retsept (BOM) ingredienti sifatida ishlatiladi.
        where: { status: "active", isSellable: true },
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          sku: true,
          basePrice: true,
          basePriceCurrency: true,
          unitType: true,
          categoryId: true,
          // Sotuvchi narx turlarini ko'radi: Ulgurji / Dona / Minimal
          prices: { select: { price: true, currency: true, priceType: { select: { key: true, name: true } } } },
        },
        take: 1000,
      }),
      prisma.productCategory.findMany({
        orderBy: { sortOrder: "asc" },
        select: { id: true, name: true },
      }),
      // Bir mahsulotda bir nechta faol retsept bo'lsa - buyurtma qatorida tanlanadi
      prisma.recipe.findMany({
        where: { isActive: true },
        orderBy: { createdAt: "asc" },
        select: { id: true, catalogProductId: true, variantName: true },
      }),
      loadExchangeRate(),
      prisma.account.findMany({
        where: { isActive: true },
        orderBy: { name: "asc" },
        select: { id: true, name: true, currency: true },
      }),
      prisma.employee.findMany({
        where: { position: "Haydovchi" },
        include: { counterparty: { select: { name: true, phone: true } } },
        orderBy: { counterparty: { name: "asc" } },
      }),
      prisma.employee.findMany({
        where: { counterparty: { deletedAt: null } },
        select: { counterpartyId: true, counterparty: { select: { name: true } } },
        orderBy: { counterparty: { name: "asc" } },
      }),
      userId
        ? prisma.employee.findUnique({ where: { userId }, select: { counterpartyId: true } })
        : Promise.resolve(null),
    ]);

  // Ro'yxatda (500 ta cheklov) bo'lmagan, lekin so'ralgan/buyurtmadagi mijozlar
  for (const cid of extraClientIds) {
    if (!cid || clients.some((c) => c.id === cid)) continue;
    const c = await prisma.counterparty.findFirst({
      where: { id: cid, deletedAt: null },
      select: { id: true, name: true, phone: true, companyName: true },
    });
    if (c) clients.unshift(c);
  }

  // Tahrirlashda buyurtmadagi mahsulot sotuvga yopilgan bo'lsa ham ko'rinsin
  const stock = Object.fromEntries(await stockByProduct(prisma, catalog.map((c) => c.id)));

  const drivers = driverEmployees.map((e) => ({
    id: e.counterpartyId,
    name: e.counterparty.name,
    phone: e.counterparty.phone,
    carNumber: e.carNumber,
  }));

  const recipesByProduct: Record<string, { id: string; variantName: string }[]> = {};
  for (const r of recipes) {
    (recipesByProduct[r.catalogProductId] ??= []).push({ id: r.id, variantName: r.variantName });
  }

  return {
    clients,
    catalog: catalog.map(({ prices, ...c }) => ({
      ...c,
      priceLines: prices.map((r) => ({ key: r.priceType.key, name: r.priceType.name, price: r.price, currency: r.currency as string })),
    })),
    categories,
    recipesByProduct,
    defaultExchangeRate: rate,
    accounts,
    drivers,
    stock,
    sellers: sellerRows.map((e) => ({ id: e.counterpartyId, name: e.counterparty.name })),
    defaultSellerId: myEmployee?.counterpartyId ?? "",
  };
}
