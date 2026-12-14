import { prisma } from "@/lib/prisma";

/**
 * Retsept tarkibini tekshiradi: mahsulotning o'zi xomashyo bo'lmasin, xomashyo
 * mavjud bo'lsin, birligi ombordagi birlikka mos bo'lsin (aks holda iste'mol
 * noto'g'ri hisoblanadi). Xato matni qaytadi yoki null.
 */
export async function checkIngredients(
  productId: string,
  ingredients: { materialProductId: string; unit: string }[]
): Promise<string | null> {
  if (ingredients.some((i) => i.materialProductId === productId)) {
    return "Mahsulot o'zining xomashyosi bo'la olmaydi";
  }
  const ids = [...new Set(ingredients.map((i) => i.materialProductId))];
  const mats = await prisma.catalogProduct.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, unitType: true },
  });
  const byId = new Map(mats.map((m) => [m.id, m]));
  for (const ing of ingredients) {
    const m = byId.get(ing.materialProductId);
    if (!m) return "Tanlangan xomashyo topilmadi (o'chirilgan bo'lishi mumkin)";
    if (m.unitType !== ing.unit) {
      return `"${m.name}" omborda ${m.unitType} birligida yuritiladi, retseptda esa ${ing.unit} - birligi bir xil bo'lishi kerak`;
    }
  }
  return null;
}
