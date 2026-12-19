import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import PageHeader from "@/components/page-header";
import { BreadcrumbLabel } from "@/components/breadcrumbs";
import { getSession, hasPermission } from "@/lib/auth";
import { unitTypeLabel } from "@/lib/labels";
import RecipeEditor from "./editor";

export const dynamic = "force-dynamic";

export default async function ProductRecipePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await getSession();
  const [product, recipes, materials, rateSetting] = await Promise.all([
    prisma.catalogProduct.findUnique({ where: { id } }),
    prisma.recipe.findMany({
      where: { catalogProductId: id },
      include: {
        ingredients: {
          include: { materialProduct: true },
        },
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.catalogProduct.findMany({
      where: {
        status: "active",
        // Xomashyo: narx 0 (sotilmaydigan) yoki alohida kategoriya
        id: { not: id },
      },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        sku: true,
        unitType: true,
        baseCost: true,
        baseCostCurrency: true,
        isSellable: true,
      },
    }),
    prisma.setting.findUnique({ where: { key: "exchange_rate_usd" } }),
  ]);
  if (!product) notFound();

  return (
    <div>
      <BreadcrumbLabel label={product.name} />
      <PageHeader
        back={`/katalog/${product.id}`}
        title={`Retsept - ${product.name}`}
        subtitle={`SKU: ${product.sku} - bitta ${unitTypeLabel[product.unitType]} uchun xomashyo sarfi`}
      />

      <RecipeEditor
        productId={product.id}
        productName={product.name}
        canWrite={hasPermission(session, "warehouse.write")}
        usdRate={(rateSetting?.value as { rate?: number } | null)?.rate ?? null}
        recipes={recipes.map((r) => ({
          id: r.id,
          variantName: r.variantName,
          outputQty: r.outputQty,
          outputUnit: r.outputUnit,
          laborCost: r.laborCost,
          note: r.note,
          isActive: r.isActive,
          ingredients: r.ingredients.map((it) => ({
            id: it.id,
            materialProductId: it.materialProductId,
            materialName: it.materialProduct.name,
            materialSku: it.materialProduct.sku,
            quantity: it.quantity,
            unit: it.unit,
            wastePercent: it.wastePercent,
            cost: it.materialProduct.baseCost ?? 0,
            costCurrency: it.materialProduct.baseCostCurrency,
          })),
        }))}
        materials={materials.map((m) => ({
          id: m.id,
          name: m.name,
          sku: m.sku,
          unit: m.unitType,
          cost: m.baseCost ?? 0,
          costCurrency: m.baseCostCurrency,
          isSellable: m.isSellable,
        }))}
      />
    </div>
  );
}
