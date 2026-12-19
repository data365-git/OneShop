import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getSession, hasPermission } from "@/lib/auth";
import PageHeader from "@/components/page-header";
import { BreadcrumbLabel } from "@/components/breadcrumbs";
import { formatDate, formatDateTime, formatMoney, formatNumber, formatQty } from "@/lib/utils";
import { orderStatusColor, orderStatusLabel, rollStatusLabel, unitTypeLabel } from "@/lib/labels";
import { consumptionEvents, dailySeries, daysLeftText, loadForecast, runoutChip, runoutLabel, stockLevel } from "@/lib/forecast";
import type { Currency } from "@prisma/client";
import { OpenLot, OpenRoll, StockHost, type LotData, type RollData } from "../../omborxona/stock-modals";
import { STOCK_CHIP, moveLabel, moveSign, qtyText, rollRemaining, rollValueOf, valueText } from "../../omborxona/helpers";
import ProductDetailActions from "./detail-actions";
import RemnantsSection from "./remnants-section";
import { sortPriceLines } from "@/components/price-lines";
import { historyFieldLabel } from "@/lib/product-prices-core";

export const dynamic = "force-dynamic";

const MOVE_CHIP: Record<string, string> = {
  IN: "bg-emerald-50 text-emerald-700 border border-emerald-200",
  OUT: "bg-rose-50 text-rose-700 border border-rose-200",
  WASTE: "bg-rose-50 text-rose-700 border border-rose-200",
  ADJUST: "bg-slate-100 text-slate-700 border border-slate-200",
};

function Spark({ data }: { data: { date: string; qty: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.qty));
  const w = 4;
  const gap = 1;
  const h = 32;
  return (
    <svg width={data.length * (w + gap)} height={h} role="img" aria-label="Kunlik iste'mol" className="block">
      {data.map((d, i) => {
        const bh = d.qty > 0 ? Math.max(2, (d.qty / max) * h) : 1;
        return (
          <rect key={d.date} x={i * (w + gap)} y={h - bh} width={w} height={bh} rx={1} className={d.qty > 0 ? "fill-primary" : "fill-slate-200"}>
            <title>{`${d.date}: ${formatQty(d.qty, 2)}`}</title>
          </rect>
        );
      })}
    </svg>
  );
}

function RollWrap({ canWrite, roll, children }: { canWrite: boolean; roll: RollData; children: React.ReactNode }) {
  const cls = "w-full text-left flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border border-border";
  return canWrite ? (
    <OpenRoll roll={roll} className={`${cls} hover:bg-panel-2`}>
      {children}
    </OpenRoll>
  ) : (
    <div className={cls}>{children}</div>
  );
}

export default async function ProductDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ harakat?: string }>;
}) {
  const { id } = await params;
  const moveAll = (await searchParams).harakat === "hammasi";
  const session = await getSession();
  const canWrite = hasPermission(session, "warehouse.write");
  // Narx tarixi - "Tarixni ko'rish" ruxsati bilan (rahbar va u ishongan odam)
  const canHistory = hasPermission(session, "history.view");

  const product = await prisma.catalogProduct.findUnique({
    where: { id },
    include: { category: { select: { id: true, name: true } } },
  });
  if (!product) notFound();

  // Narx turlari: shu mahsulot narxlari (Dona, Ulgurji, Ko'cha, Tanish, Minimal...)
  const priceRows = await prisma.productPrice.findMany({
    where: { catalogProductId: id },
    include: { priceType: { select: { key: true, name: true, sortOrder: true } } },
  });
  const allTypes = await prisma.priceType.findMany({ select: { key: true, name: true } });
  const typeNames = Object.fromEntries(allTypes.map((t) => [t.key, t.name]));
  const priceLines = sortPriceLines(
    priceRows.map((r) => ({ key: r.priceType.key, name: r.priceType.name, price: r.price, currency: r.currency as string }))
  );

  const [lots, rolls, remnants, movements, priceHistory, orderItems, recipes, usedIn, warehouses, suppliers, categories, allProducts, fc] =
    await Promise.all([
      prisma.inventoryLot.findMany({
        where: { catalogProductId: id },
        orderBy: { createdAt: "desc" },
        take: 300,
        include: { warehouse: { select: { name: true } } },
      }),
      prisma.inventoryRoll.findMany({
        where: { catalogProductId: id },
        orderBy: { createdAt: "desc" },
        take: 200,
        include: { warehouse: { select: { name: true } } },
      }),
      prisma.remnant.findMany({
        where: { catalogProductId: id },
        orderBy: { createdAt: "desc" },
        take: 100,
        include: { usedInOrder: { select: { orderNumber: true } } },
      }),
      prisma.stockMovement.findMany({
        where: { catalogProductId: id },
        orderBy: { createdAt: "desc" },
        take: moveAll ? 500 : 50,
        include: {
          warehouse: { select: { id: true, name: true } },
          createdBy: { select: { name: true } },
          order: { select: { id: true, orderNumber: true } },
        },
      }),
      canHistory
        ? prisma.productPriceHistory.findMany({ where: { catalogProductId: id }, orderBy: { changedAt: "desc" }, take: 50 })
        : Promise.resolve([] as Awaited<ReturnType<typeof prisma.productPriceHistory.findMany>>),
      prisma.orderItem.findMany({
        where: { catalogProductId: id },
        orderBy: { createdAt: "desc" },
        take: 20,
        include: {
          order: {
            select: { id: true, orderNumber: true, status: true, createdAt: true, clientId: true, clientNameSnapshot: true, client: { select: { name: true } } },
          },
        },
      }),
      prisma.recipe.findMany({ where: { catalogProductId: id }, select: { id: true, variantName: true, isActive: true } }),
      prisma.recipeIngredient.findMany({
        where: { materialProductId: id },
        select: { recipe: { select: { catalogProduct: { select: { id: true, name: true } } } } },
        take: 50,
      }),
      prisma.warehouse.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true } }),
      prisma.counterparty.findMany({
        where: { type: "SUPPLIER", deletedAt: null },
        orderBy: { name: "asc" },
        select: { id: true, name: true },
        take: 500,
      }),
      prisma.productCategory.findMany({ orderBy: { sortOrder: "asc" }, select: { id: true, name: true } }),
      canWrite
        ? prisma.catalogProduct.findMany({
            where: { status: "active" },
            select: { id: true, name: true, sku: true, unitType: true, baseCost: true, baseCostCurrency: true },
            orderBy: { name: "asc" },
          })
        : Promise.resolve([]),
      loadForecast(prisma, { windowDays: 30, productIds: [id] }),
    ]);

  const lotIds = lots.map((l) => l.id);
  const [lotMoves, historyUsers] = await Promise.all([
    lotIds.length
      ? prisma.stockMovement.findMany({
          where: { inventoryLotId: { in: lotIds } },
          orderBy: { createdAt: "desc" },
          take: 600,
          select: { inventoryLotId: true, type: true, qty: true, reason: true, createdAt: true },
        })
      : Promise.resolve([]),
    prisma.user.findMany({
      where: { id: { in: [...new Set(priceHistory.map((h) => h.changedBy).filter((x): x is string => !!x))] } },
      select: { id: true, name: true },
    }),
  ]);
  const userName = new Map(historyUsers.map((u) => [u.id, u.name]));
  const supplierName = new Map(suppliers.map((s) => [s.id, s.name]));
  const movesByLot = new Map<string, typeof lotMoves>();
  for (const m of lotMoves) {
    if (!m.inventoryLotId) continue;
    const a = movesByLot.get(m.inventoryLotId) ?? [];
    if (a.length < 8) a.push(m);
    movesByLot.set(m.inventoryLotId, a);
  }

  const activeLots = lots.filter((l) => l.status === "active");
  // Rulonlar partiyalardan alohida: qoldiqqa ularning qolgan yuzasi ham qo'shiladi (Omborxona bilan bir xil)
  const liveRollList = rolls.filter((r) => r.status !== "DEPLETED" && r.remainingLengthMm > 0);
  const rollQty = liveRollList.reduce((s, r) => s + rollRemaining(product.unitType, r), 0);
  const stock = activeLots.reduce((s, l) => s + l.qty, 0) + rollQty;
  const level = stockLevel(stock, product.lowStockThreshold);
  const value: Partial<Record<Currency, number>> = {};
  const perWh = new Map<string, { name: string; qty: number; value: Partial<Record<Currency, number>>; lots: number }>();
  const perWhLots = new Map<string, number>();
  for (const l of activeLots) {
    if (l.qty <= 0) continue;
    perWhLots.set(l.warehouseId, (perWhLots.get(l.warehouseId) ?? 0) + l.qty);
    const w = perWh.get(l.warehouseId) ?? { name: l.warehouse.name, qty: 0, value: {}, lots: 0 };
    w.qty += l.qty;
    w.lots += 1;
    if (l.cost != null) {
      value[l.costCurrency] = (value[l.costCurrency] ?? 0) + l.qty * l.cost;
      w.value[l.costCurrency] = (w.value[l.costCurrency] ?? 0) + l.qty * l.cost;
    }
    perWh.set(l.warehouseId, w);
  }
  for (const r of liveRollList) {
    const q = rollRemaining(product.unitType, r);
    const v = rollValueOf(r);
    if (v != null && v > 0) value[r.costCurrency] = (value[r.costCurrency] ?? 0) + v;
    if (!r.warehouseId || !(q > 0)) continue;
    const w = perWh.get(r.warehouseId) ?? { name: r.warehouse?.name ?? "?", qty: 0, value: {}, lots: 0 };
    w.qty += q;
    if (v != null && v > 0) w.value[r.costCurrency] = (w.value[r.costCurrency] ?? 0) + v;
    perWh.set(r.warehouseId, w);
  }

  // Ko'chirish oynasi uchun: shu mahsulotning faol partiyalardagi ombor bo'yicha qoldig'i (Filiallar bilan bir xil manba)
  const transferStock = [...perWhLots.entries()].map(([warehouseId, qty]) => ({
    warehouseId,
    productId: product.id,
    productName: product.name,
    sku: product.sku,
    unitType: product.unitType,
    qty,
  }));
  const transferFromId = [...transferStock].sort((a, b) => b.qty - a.qty)[0]?.warehouseId;

  const row = fc.result.rows[0];
  const reorder = fc.result.reorder[0];
  const dead = fc.result.dead[0];
  const spark = dailySeries(consumptionEvents(fc.input).events.filter((e) => e.productId === id), fc.input.now, 30);

  const lotData = (l: (typeof lots)[number]): LotData => ({
    id: l.id,
    productId: product.id,
    productName: product.name,
    warehouseId: l.warehouseId,
    warehouseName: l.warehouse.name,
    qty: l.qty,
    unitType: l.unitType,
    cost: l.cost,
    costCurrency: l.costCurrency,
    price: l.price,
    priceCurrency: l.priceCurrency,
    supplierId: l.supplierId,
    invoiceNo: l.invoiceNo,
    purchaseDate: l.purchaseDate?.toISOString() ?? null,
    createdAt: l.createdAt.toISOString(),
    movements: (movesByLot.get(l.id) ?? []).map((m) => ({ type: m.type, qty: m.qty, reason: m.reason, at: m.createdAt.toISOString() })),
  });
  const rollData = (r: (typeof rolls)[number]): RollData => ({
    id: r.id,
    productId: product.id,
    productName: product.name,
    warehouseName: r.warehouse?.name ?? null,
    totalWidthMm: r.totalWidthMm,
    totalLengthMm: r.totalLengthMm,
    remainingLengthMm: r.remainingLengthMm,
    status: r.status,
    batchNumber: r.batchNumber,
    rollNumber: r.rollNumber,
    cost: r.cost,
    costCurrency: r.costCurrency,
  });

  const nonEmptyLots = activeLots.filter((l) => l.qty > 0);
  const emptyLots = lots.filter((l) => !(l.status === "active" && l.qty > 0));
  const liveRolls = rolls.filter((r) => r.status !== "DEPLETED");
  const doneRolls = rolls.filter((r) => r.status === "DEPLETED");
  const archived = product.status !== "active";
  const unit = unitTypeLabel[product.unitType];

  const LotBtn = ({ l }: { l: (typeof lots)[number] }) => {
    const inner = (
      <>
        <span className="min-w-0">
          <span className="block font-semibold text-[13px] truncate">
            {l.warehouse.name}
            {l.invoiceNo ? <span className="text-ink-soft font-normal"> - {l.invoiceNo}</span> : null}
          </span>
          <span className="block text-xs text-ink-soft truncate">
            {formatDate(l.purchaseDate ?? l.createdAt)}
            {l.supplierId && supplierName.get(l.supplierId) ? ` - ${supplierName.get(l.supplierId)}` : ""}
            {l.cost != null ? ` - tannarx ${formatMoney(l.cost, l.costCurrency)}` : ""}
          </span>
        </span>
        <span className="font-bold text-[13px] tabular-nums whitespace-nowrap">{qtyText(l.qty, l.unitType)}</span>
      </>
    );
    const cls = "w-full text-left flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border border-border";
    // Faqat o'qish huquqi bo'lsa - bosiladigan emas (tahrirlash oynasi ochilmaydi)
    return canWrite ? (
      <OpenLot lot={lotData(l)} className={`${cls} hover:bg-panel-2 transition-colors`}>
        {inner}
      </OpenLot>
    ) : (
      <div className={cls}>{inner}</div>
    );
  };

  return (
    <div>
      <BreadcrumbLabel label={product.name} />
      <PageHeader
        back="/katalog"
        title={product.name}
        subtitle={`SKU: ${product.sku}${product.category ? ` - ${product.category.name}` : ""} - ${product.isSellable ? "Sotiladi" : "Xomashyo"}${archived ? " - ARXIVDA" : ""}`}
        actions={
          <ProductDetailActions
            transfer={{ warehouses: warehouses.filter((w) => w.isActive).map((w) => ({ id: w.id, name: w.name })), stock: transferStock, fromId: transferFromId }}
            canWrite={canWrite}
            archived={archived}
            stock={stock}
            product={{
              id: product.id,
              sku: product.sku,
              name: product.name,
              categoryId: product.categoryId,
              unitType: product.unitType,
              baseCost: product.baseCost,
              basePrice: product.basePrice,
              basePriceCurrency: product.basePriceCurrency,
              color: product.color,
              lowStockThreshold: product.lowStockThreshold,
              isSellable: product.isSellable,
            }}
          />
        }
      />

      {archived && (
        <div className="alert-strip mb-4">
          <b>Bu mahsulot arxivda</b>
          <span>- Kassa va yangi buyurtma ro&apos;yxatlarida ko&apos;rinmaydi. Tarix saqlangan, &quot;Tiklash&quot; tugmasi bilan qaytarish mumkin.</span>
        </div>
      )}

      {/* Sotuv narxlari: sotuvchi optom/dona/minimal narxni shu yerdan ko'radi */}
      <div className="panel px-4 py-3 mb-4" data-testid="product-prices">
        <p className="text-xs text-ink-soft mb-2">Sotuv narxlari</p>
        {priceLines.length === 0 ? (
          <p className="text-sm text-ink-soft">Narx belgilanmagan</p>
        ) : (
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {priceLines.map((l) => (
              <div key={l.key}>
                <p className={`text-[11px] ${l.key === "MINIMAL" ? "text-danger font-semibold" : "text-ink-soft"}`}>
                  {l.name}
                  {l.key === "MINIMAL" ? " (eng past)" : ""}
                </p>
                <p className="font-extrabold text-lg tabular-nums">{formatMoney(l.price, l.currency)}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Ko'rsatkichlar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 mb-4">
        <div className="panel px-4 py-3">
          <p className="text-xs text-ink-soft">Jami qoldiq</p>
          <p className="font-extrabold text-2xl tabular-nums">{qtyText(stock, product.unitType)}</p>
          <p className="text-xs text-ink-soft mt-0.5">
            {perWh.size} ta omborda, {nonEmptyLots.length} ta partiya{liveRolls.length ? `, ${liveRolls.length} ta rulon` : ""}
          </p>
        </div>
        <div className="panel px-4 py-3">
          <p className="text-xs text-ink-soft">Qoldiq qiymati (tannarx)</p>
          <p className="font-extrabold text-xl tabular-nums">{valueText(value)}</p>
          <p className="text-xs text-ink-soft mt-0.5">
            Tannarx: {product.baseCost != null ? formatMoney(product.baseCost, product.baseCostCurrency) : "-"}
          </p>
        </div>
        <div className="panel px-4 py-3">
          <p className="text-xs text-ink-soft">Holat</p>
          <p className="mt-1">
            <span className={`chip ${STOCK_CHIP[level].cls}`}>{STOCK_CHIP[level].label}</span>
          </p>
          <p className="text-xs text-ink-soft mt-1.5">
            Kam qoldiq chegarasi: {product.lowStockThreshold > 0 ? `${formatNumber(product.lowStockThreshold)} ${unit}` : "belgilanmagan"}
          </p>
        </div>
        <div className="panel px-4 py-3">
          <p className="text-xs text-ink-soft">Tugash prognozi</p>
          {row && row.status !== "skip" && row.status !== "idle" ? (
            <>
              <p className="mt-1 flex items-center gap-2 flex-wrap">
                <span className={`chip ${runoutChip[row.status]}`}>{row.status === "no_data" ? runoutLabel.no_data : daysLeftText(row)}</span>
                {row.lowConfidence && <span className="chip bg-slate-100 text-slate-700 border border-slate-200">Taxminiy</span>}
              </p>
              <p className="text-xs text-ink-soft mt-1.5">
                {row.dailyRate > 0
                  ? `Kuniga ~${formatQty(row.dailyRate, 2)} ${unit}${row.runOutDate && row.status !== "out" ? ` - ${formatDate(row.runOutDate)} atrofida tugaydi` : ""}`
                  : "Oxirgi 30 kunda iste'mol yozilmagan"}
              </p>
              {row.mixedUnits && <p className="text-[11px] text-warning mt-1">Boshqa birlikdagi buyurtmalar hisobga olinmadi</p>}
              {row.dailyRate > 0 && (
                <div className="mt-2">
                  <Spark data={spark} />
                  <p className="text-[10px] text-ink-soft mt-0.5">oxirgi 30 kun iste&apos;moli</p>
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-ink-soft mt-1">
              {row?.status === "skip" ? "Buyurtma bo'yicha ishlab chiqariladi - ombor qoldig'i yuritilmaydi" : "Qoldiq ham, iste'mol ham yo'q"}
            </p>
          )}
        </div>
      </div>

      {(reorder || dead) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-4">
          {reorder && (
            <div className="alert-strip">
              <b>Buyurtma tavsiyasi:</b>
              <span>
                {formatNumber(reorder.suggestedQty)} {unit} ({reorder.basis === "forecast" ? "prognoz bo'yicha" : "chegara bo'yicha"})
                {reorder.estCost != null ? ` - taxminan ${formatMoney(reorder.estCost, reorder.costCurrency)}` : ""}
              </span>
            </div>
          )}
          {dead && (
            <div className="alert-strip is-info">
              <b>{dead.tier === "dead" ? "Qotib qolgan:" : "Sekin sotilmoqda:"}</b>
              <span>
                {dead.daysIdle} kundan beri harakat yo&apos;q, qoldiq qiymati {valueText(dead.frozenValue)}
              </span>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 mb-4 items-start">
        {/* Omborlar bo'yicha */}
        <div className="panel p-5">
          <h3 className="font-bold text-[15px] mb-3">Omborlar bo&apos;yicha qoldiq</h3>
          {perWh.size === 0 ? (
            <p className="text-[13px] text-ink-soft py-2">
              Hech bir omborda qoldiq yo&apos;q.{canWrite && !archived ? " \"Kirim\" tugmasi bilan qabul qiling." : ""}
            </p>
          ) : (
            <ul className="space-y-2">
              {[...perWh.entries()].map(([wid, w]) => (
                <li key={wid} className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border border-border">
                  <Link href={`/filiallar/${wid}`} className="min-w-0 hover:text-primary">
                    <span className="block font-semibold text-[13px] truncate">{w.name}</span>
                    <span className="block text-xs text-ink-soft">{w.lots > 0 ? `${w.lots} ta partiya - ` : ""}{valueText(w.value)}</span>
                  </Link>
                  <span className="font-bold text-[13px] tabular-nums whitespace-nowrap">{qtyText(w.qty, product.unitType)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Partiyalar */}
        <div className="panel p-5 xl:col-span-2">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-bold text-[15px]">Partiyalar ({nonEmptyLots.length})</h3>
            <span className="text-xs text-ink-soft hidden sm:inline">Bosib tahrirlang yoki hisobdan chiqaring</span>
          </div>
          {nonEmptyLots.length === 0 ? (
            <p className="text-[13px] text-ink-soft py-2">Qoldiqli partiya yo&apos;q</p>
          ) : (
            <ul className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {nonEmptyLots.map((l) => (
                <li key={l.id}>
                  <LotBtn l={l} />
                </li>
              ))}
            </ul>
          )}
          {emptyLots.length > 0 && (
            <details className="mt-3">
              <summary className="text-xs font-semibold text-primary cursor-pointer">Qoldiqsiz partiyalar ({emptyLots.length})</summary>
              <ul className="grid grid-cols-1 md:grid-cols-2 gap-2 mt-2">
                {emptyLots.map((l) => (
                  <li key={l.id}>
                    <LotBtn l={l} />
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </div>

      {rolls.length > 0 && (
        <div className="panel p-5 mb-4">
          <h3 className="font-bold text-[15px] mb-3">Rulonlar ({liveRolls.length})</h3>
          <ul className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
            {[...liveRolls, ...doneRolls].map((r) => (
              <li key={r.id}>
                <RollWrap canWrite={canWrite} roll={rollData(r)}>
                  <span className="min-w-0">
                    <span className="block font-semibold text-[13px] truncate">
                      {r.rollNumber ? `Rulon ${r.rollNumber}` : "Rulon"} - {r.totalWidthMm} mm
                    </span>
                    <span className="block text-xs text-ink-soft truncate">
                      {r.warehouse?.name ?? "-"} - qolgan {formatQty(r.remainingLengthMm / 1000, 1)} / {formatQty(r.totalLengthMm / 1000, 1)} m
                    </span>
                  </span>
                  <span
                    className={`chip shrink-0 ${
                      r.status === "AVAILABLE"
                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                        : r.status === "DEPLETED"
                          ? "bg-slate-100 text-slate-700 border border-slate-200"
                          : "bg-amber-50 text-amber-700 border border-amber-200"
                    }`}
                  >
                    {rollStatusLabel[r.status]}
                  </span>
                </RollWrap>
              </li>
            ))}
          </ul>
        </div>
      )}

      {(product.unitType === "M2" || rolls.length > 0 || remnants.length > 0) && (
        <RemnantsSection
          productId={product.id}
          canWrite={canWrite && !archived}
          remnants={remnants.map((r) => ({
            id: r.id,
            widthMm: r.widthMm,
            lengthMm: r.lengthMm,
            areaM2: r.areaM2,
            status: r.status,
            usedInOrderId: r.usedInOrderId,
            usedInOrderNumber: r.usedInOrder?.orderNumber ?? null,
            sourceRollId: r.sourceRollId,
            createdAt: r.createdAt.toISOString(),
          }))}
          rolls={rolls.map((r) => ({
            id: r.id,
            label: `${r.rollNumber ? `Rulon ${r.rollNumber}` : "Rulon"} - ${r.totalWidthMm} mm${r.status === "DEPLETED" ? " (tugagan)" : ""}`,
          }))}
        />
      )}

      {/* Harakatlar */}
      <div className="panel overflow-hidden mb-4">
        <div className="px-5 py-3 border-b border-border">
          <h3 className="font-bold text-[15px]">Ombor harakatlari</h3>
        </div>
        {movements.length === 0 ? (
          <p className="p-6 text-center text-sm text-ink-soft">Hali harakat yo&apos;q</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]" data-page-table="mahsulot-harakat">
              <thead>
                <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                  <th className="text-left px-4 py-3">Sana</th>
                  <th className="text-left px-4 py-3">Turi</th>
                  <th className="text-right px-4 py-3">Miqdor</th>
                  <th className="text-left px-4 py-3">Ombor</th>
                  <th className="text-left px-4 py-3">Sabab / buyurtma</th>
                  <th className="text-left px-4 py-3">Kim</th>
                </tr>
              </thead>
              <tbody>
                {movements.map((m) => (
                  <tr key={m.id} className="border-b border-border last:border-0">
                    <td className="px-4 py-2.5 whitespace-nowrap text-ink-soft">{formatDateTime(m.createdAt)}</td>
                    <td className="px-4 py-2.5">
                      <span className={`chip ${MOVE_CHIP[m.type]}`}>{moveLabel[m.type] ?? m.type}</span>
                    </td>
                    <td className={`px-4 py-2.5 text-right tabular-nums font-semibold whitespace-nowrap ${m.type === "IN" ? "text-success" : m.type === "ADJUST" ? "" : "text-danger"}`}>
                      {moveSign(m.type)}
                      {formatNumber(m.qty)}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <Link href={`/filiallar/${m.warehouse.id}`} className="hover:text-primary">
                        {m.warehouse.name}
                      </Link>
                    </td>
                    <td className="px-4 py-2.5">
                      {m.reason ?? "-"}
                      {m.order && (
                        <>
                          {" "}
                          <Link href={`/buyurtmalar/${m.order.id}`} className="text-primary font-semibold">
                            {m.order.orderNumber}
                          </Link>
                        </>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-ink-soft whitespace-nowrap">{m.createdBy?.name ?? "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {(moveAll || movements.length >= 50) && (
          <div className="px-5 py-3 border-t border-border text-xs">
            {moveAll ? (
              <Link href={`/katalog/${id}`} className="font-semibold text-primary">
                Faqat oxirgi 50 tasini ko&apos;rsatish
              </Link>
            ) : (
              <Link href={`/katalog/${id}?harakat=hammasi`} className="font-semibold text-primary">
                Hammasini ko&apos;rish (500 tagacha)
              </Link>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 mb-4 items-start">
        {/* Narx tarixi (faqat history.view) */}
        {canHistory && (
        <div className="panel overflow-hidden">
          <div className="px-5 py-3 border-b border-border">
            <h3 className="font-bold text-[15px]">Narx tarixi</h3>
          </div>
          {priceHistory.length === 0 ? (
            <p className="p-6 text-center text-sm text-ink-soft">Narx hali o&apos;zgartirilmagan</p>
          ) : (
            <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                  <th className="text-left px-4 py-3">Sana</th>
                  <th className="text-left px-4 py-3">Maydon</th>
                  <th className="text-right px-4 py-3">Eski</th>
                  <th className="text-right px-4 py-3">Yangi</th>
                  <th className="text-left px-4 py-3">Kim</th>
                </tr>
              </thead>
              <tbody>
                {priceHistory.map((h) => (
                  <tr key={h.id} className="border-b border-border last:border-0">
                    <td className="px-4 py-2.5 whitespace-nowrap text-ink-soft">{formatDateTime(h.changedAt)}</td>
                    <td className="px-4 py-2.5">{historyFieldLabel(h.field, typeNames)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-ink-soft">{h.oldValue != null ? formatMoney(h.oldValue, h.currency) : "-"}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums font-semibold">{formatMoney(h.newValue, h.currency)}</td>
                    <td className="px-4 py-2.5 text-ink-soft">{h.changedBy ? (userName.get(h.changedBy) ?? "-") : "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </div>

        )}

        {/* Buyurtmalar */}
        <div className="panel overflow-hidden">
          <div className="px-5 py-3 border-b border-border">
            <h3 className="font-bold text-[15px]">Ishlatilgan buyurtmalar</h3>
          </div>
          {orderItems.length === 0 ? (
            <p className="p-6 text-center text-sm text-ink-soft">Bu mahsulot hech bir buyurtmada ishlatilmagan</p>
          ) : (
            <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                  <th className="text-left px-4 py-3">Buyurtma</th>
                  <th className="text-left px-4 py-3">Mijoz</th>
                  <th className="text-right px-4 py-3">Miqdor</th>
                  <th className="text-left px-4 py-3">Holat</th>
                </tr>
              </thead>
              <tbody>
                {orderItems.map((it) => (
                  <tr key={it.id} className="border-b border-border last:border-0">
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <Link href={`/buyurtmalar/${it.order.id}`} className="text-primary font-semibold">
                        {it.order.orderNumber}
                      </Link>
                      <span className="block text-xs text-ink-soft">{formatDate(it.order.createdAt)}</span>
                    </td>
                    <td className="px-4 py-2.5">
                      {it.order.clientId ? (
                        <Link href={`/mijozlar/${it.order.clientId}`} className="hover:text-primary">
                          {it.order.client?.name ?? it.order.clientNameSnapshot ?? "-"}
                        </Link>
                      ) : (
                        (it.order.clientNameSnapshot ?? "-")
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">
                      {formatNumber(it.quantity)} {unitTypeLabel[it.unitType]}
                      <span className="block text-xs text-ink-soft">{formatMoney(it.unitPrice, it.currency)}</span>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className={`chip ${orderStatusColor[it.order.status]}`}>{orderStatusLabel[it.order.status]}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </div>
      </div>

      {/* Retsept */}
      <div className="panel p-5 mb-4">
        <h3 className="font-bold text-[15px] mb-2">Retsept (BOM)</h3>
        <p className="text-[13px] text-ink-soft">
          {recipes.length > 0
            ? `${recipes.length} ta retsept varianti: ${recipes.map((r) => r.variantName + (r.isActive ? "" : " (faol emas)")).join(", ")}. `
            : "Bu mahsulot uchun retsept kiritilmagan. "}
          <Link href={`/katalog/${product.id}/recipe`} className="text-primary font-semibold">
            Retseptni ochish
          </Link>
        </p>
        {usedIn.length > 0 && (
          <p className="text-[13px] text-ink-soft mt-2">
            Xomashyo sifatida ishlatiladi:{" "}
            {[...new Map(usedIn.map((u) => [u.recipe.catalogProduct.id, u.recipe.catalogProduct])).values()].map((p, i) => (
              <span key={p.id}>
                {i > 0 && ", "}
                <Link href={`/katalog/${p.id}`} className="text-primary font-semibold">
                  {p.name}
                </Link>
              </span>
            ))}
          </p>
        )}
      </div>

      {canWrite && (
        <StockHost
          products={allProducts}
          warehouses={warehouses.filter((w) => w.isActive).map((w) => ({ id: w.id, name: w.name }))}
          suppliers={suppliers}
          categories={categories}
        />
      )}
    </div>
  );
}
