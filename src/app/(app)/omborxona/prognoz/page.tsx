import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getSession, hasPermission } from "@/lib/auth";
import PageHeader from "@/components/page-header";
import ClickableRow from "@/components/clickable-row";
import ListToolbar from "@/components/list-toolbar";
import SectionTabs from "@/components/section-tabs";
import { ArrowDown, ArrowUp, TrendingUp } from "lucide-react";
import {
  DEFAULT_COVER_DAYS,
  DEFAULT_LEAD_DAYS,
  FORECAST_WINDOWS,
  daysLeftText,
  loadForecast,
  runoutChip,
  type DeadStockRow,
  type FastMoverGroup,
  type ForecastRow,
  type ReorderRow,
} from "@/lib/forecast";
import { formatDate, formatMoney, formatNumber, formatQty } from "@/lib/utils";
import { unitTypeLabel } from "@/lib/labels";
import type { Currency } from "@prisma/client";
import { WAREHOUSE_TABS, hrefWith, qtyText, valueText } from "../helpers";
import { ReceiveButton, StockHost } from "../stock-modals";

export const dynamic = "force-dynamic";

type SP = { window?: string; warehouseId?: string; panel?: string; q?: string };
type Panel = "runout" | "fast" | "dead" | "reorder";
const PREVIEW = 8;

function revenueText(r: Partial<Record<Currency, number>>) {
  const parts = (Object.entries(r) as [Currency, number][]).map(([c, n]) => formatMoney(n, c));
  return parts.length ? parts.join(" + ") : "-";
}

export default async function ForecastPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const windowDays = (FORECAST_WINDOWS as readonly number[]).includes(Number(sp.window)) ? Number(sp.window) : 30;
  const whId = sp.warehouseId || null;
  const panel = (["runout", "fast", "dead", "reorder"] as const).includes(sp.panel as Panel) ? (sp.panel as Panel) : null;
  const q = (sp.q ?? "").trim().toLowerCase();

  const session = await getSession();
  const canWrite = hasPermission(session, "warehouse.write");

  const [warehouses, { result }, suppliers, categories, stockProducts] = await Promise.all([
    prisma.warehouse.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true } }),
    loadForecast(prisma, { windowDays, warehouseId: whId }),
    // "Kirim" oynasi uchun (faqat yozish huquqi bo'lsa kerak)
    canWrite
      ? prisma.counterparty.findMany({ where: { type: "SUPPLIER", deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 500 })
      : Promise.resolve([]),
    canWrite ? prisma.productCategory.findMany({ orderBy: { sortOrder: "asc" }, select: { id: true, name: true } }) : Promise.resolve([]),
    canWrite
      ? prisma.catalogProduct.findMany({
          where: { status: "active" },
          select: { id: true, name: true, sku: true, unitType: true, baseCost: true, baseCostCurrency: true },
          orderBy: { name: "asc" },
        })
      : Promise.resolve([]),
  ]);

  const match = (name: string, sku: string) => !q || name.toLowerCase().includes(q) || sku.toLowerCase().includes(q);
  const runout = result.rows.filter((r) => ["out", "critical", "soon", "watch"].includes(r.status) && match(r.name, r.sku));
  const fast: FastMoverGroup[] = result.fastMovers
    .map((g) => ({ ...g, rows: g.rows.filter((r) => match(r.name, r.sku)) }))
    .filter((g) => g.rows.length > 0);
  const fastCount = fast.reduce((s, g) => s + g.rows.length, 0);
  const dead = result.dead.filter((r) => match(r.name, r.sku));
  const reorder = result.reorder.filter((r) => match(r.name, r.sku));
  const noData = result.rows.filter((r) => r.status === "no_data").length;

  const link = (patch: Record<string, string | undefined>) => hrefWith("/omborxona/prognoz", sp as Record<string, string | undefined>, patch);

  const show = (p: Panel) => panel === null || panel === p;
  const limit = panel ? Infinity : PREVIEW;

  return (
    <div>
      <PageHeader
        title="Prognoz"
        subtitle={`Oxirgi ${windowDays} kun asosida${whId ? ` - ${warehouses.find((w) => w.id === whId)?.name ?? ""}` : ""}`}
      />
      <SectionTabs tabs={WAREHOUSE_TABS} />

      <ListToolbar
        settings={{ pageKey: "prognoz", title: "Prognoz" }}
        searchPlaceholder="Mahsulot nomi yoki SKU..."
        selects={[
          {
            key: "window",
            label: "Davr",
            options: [
              { value: "", label: "30 kun (standart)" },
              { value: "14", label: "14 kun" },
              { value: "60", label: "60 kun" },
              { value: "90", label: "90 kun" },
            ],
          },
          { key: "warehouseId", label: "Ombor", options: warehouses.map((w) => ({ value: w.id, label: w.isActive ? w.name : `${w.name} (yopiq)` })) },
        ]}
      />

      <div className="text-xs text-ink-soft mb-4 space-y-1">
        <details>
          <summary className="cursor-pointer font-semibold text-primary w-fit min-h-6">Hisob qanday qilinadi?</summary>
          <p className="mt-1.5">
            Iste&apos;mol = ombor chiqimlari (sotuv, ishlab chiqarish, hisobdan chiqarish) - qaytarilganlari; ombor harakati yozilmagan eski buyurtmalar uchun
            buyurtma qatorlari. Yetkazib berish {DEFAULT_LEAD_DAYS} kun, zaxira {DEFAULT_COVER_DAYS} kun deb olingan. Birliklar aralashtirilmaydi.
          </p>
        </details>
        {whId && <p>Ombor filtri yoqilgan: sotuv buyurtmalari omborga bo&apos;linmaydi, shuning uchun faqat shu ombor harakatlari hisobga olinadi.</p>}
        {noData > 0 && <p>{noData} ta mahsulotda qoldiq bor, lekin tarix yo&apos;q - &quot;Ma&apos;lumot yo&apos;q&quot; (prognoz berilmaydi).</p>}
      </div>

      {panel && (
        <Link href={link({ panel: undefined })} className="btn-soft mb-4 inline-flex">
          Barcha bo&apos;limlar
        </Link>
      )}

      <div className={`grid grid-cols-1 ${panel ? "" : "xl:grid-cols-2"} gap-4`}>
        {show("runout") && (
          <Card
            title="Tez tugaydiganlar"
            count={runout.length}
            more={!panel && runout.length > PREVIEW ? link({ panel: "runout" }) : undefined}
            hint="Qoldiq 30 kundan kamga yetadiganlar"
          >
            {runout.length === 0 ? (
              <Empty text="Yaqin 30 kunda tugaydigan mahsulot yo'q" />
            ) : (
              <table className="w-full text-[13px]" data-page-table="prognoz">
                <thead>
                  <Head cols={canWrite ? ["Mahsulot", "Qoldiq", "Kuniga", "Tugash", ""] : ["Mahsulot", "Qoldiq", "Kuniga", "Tugash"]} right={[1, 2]} />
                </thead>
                <tbody>
                  {runout.slice(0, limit).map((r) => (
                    <RunoutRow key={r.id} r={r} canWrite={canWrite} />
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        )}

        {show("fast") && (
          <Card
            title="Eng ko'p sotilganlar"
            count={fastCount}
            more={!panel && fast.some((g) => g.rows.length > PREVIEW) ? link({ panel: "fast" }) : undefined}
            hint={`So'nggi ${windowDays} kun, oldingi ${windowDays} kun bilan taqqoslanadi`}
          >
            {fast.length === 0 ? (
              <Empty text="Bu davrda sotuv yo'q" />
            ) : (
              fast.map((g) => (
                <div key={g.unitType} className="mb-2 last:mb-0">
                  {fast.length > 1 && <p className="px-5 pt-3 text-xs font-bold text-ink-soft uppercase">{unitTypeLabel[g.unitType]} bo&apos;yicha</p>}
                  <table className="w-full text-[13px]" data-page-table="prognoz">
                    <thead>
                      <Head cols={["Mahsulot", `Sotilgan (${unitTypeLabel[g.unitType]})`, "Trend", "Buyurtma", "Tushum"]} right={[1, 2, 3, 4]} />
                    </thead>
                    <tbody>
                      {g.rows.slice(0, limit).map((r) => (
                        <ClickableRow key={r.id} href={`/katalog/${r.id}`} className="border-b border-border last:border-0 hover:bg-panel-2">
                          <td className="px-5 py-2.5 font-semibold min-w-[140px]">
                            <Link href={`/katalog/${r.id}`} className="inline-block py-1 hover:text-primary">
                              {r.name}
                            </Link>
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums font-semibold">{formatNumber(r.cur)}</td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            {r.isNew ? (
                              <span className="chip bg-blue-50 text-blue-700 border border-blue-200">Yangi</span>
                            ) : r.trendPct !== null && r.trendPct >= 0 ? (
                              <span className="inline-flex items-center gap-0.5 text-success font-semibold tabular-nums">
                                <ArrowUp size={12} />
                                {Math.round(r.trendPct)}%
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-0.5 text-danger font-semibold tabular-nums">
                                <ArrowDown size={12} />
                                {Math.abs(Math.round(r.trendPct ?? 0))}%
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{r.orders}</td>
                          <td className="px-5 py-2.5 text-right tabular-nums text-ink-soft whitespace-nowrap">{revenueText(r.revenue)}</td>
                        </ClickableRow>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))
            )}
          </Card>
        )}

        {show("dead") && (
          <Card
            title="Qotib qolganlar"
            count={dead.length}
            more={!panel && dead.length > PREVIEW ? link({ panel: "dead" }) : undefined}
            hint="Qoldiq bor, lekin 30+ kundan beri chiqim/sotuv yo'q (60+ kun - qotgan)"
          >
            {dead.length === 0 ? (
              <Empty text="Qotib qolgan mahsulot yo'q" />
            ) : (
              <table className="w-full text-[13px]" data-page-table="prognoz">
                <thead>
                  <Head cols={["Mahsulot", "Qoldiq", "Harakatsiz", "Qotgan summa"]} right={[1, 2, 3]} />
                </thead>
                <tbody>
                  {dead.slice(0, limit).map((r) => (
                    <DeadRowView key={r.id} r={r} />
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        )}

        {show("reorder") && (
          <Card
            title="Buyurtma tavsiyasi"
            count={reorder.length}
            more={!panel && reorder.length > PREVIEW ? link({ panel: "reorder" }) : undefined}
            hint={`Yetkazish ${DEFAULT_LEAD_DAYS} kun + ${DEFAULT_COVER_DAYS} kunlik zaxira`}
          >
            {reorder.length === 0 ? (
              <Empty text="Hozir buyurtma berish shart emas" />
            ) : (
              <table className="w-full text-[13px]" data-page-table="prognoz">
                <thead>
                  <Head cols={canWrite ? ["Mahsulot", "Qoldiq", "Tavsiya", "Taxminiy narx", "Asos", ""] : ["Mahsulot", "Qoldiq", "Tavsiya", "Taxminiy narx", "Asos"]} right={[1, 2, 3]} />
                </thead>
                <tbody>
                  {reorder.slice(0, limit).map((r) => (
                    <ReorderRowView key={r.id} r={r} canWrite={canWrite} />
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        )}
      </div>

      {canWrite && (
        <StockHost
          products={stockProducts}
          warehouses={warehouses.filter((w) => w.isActive).map((w) => ({ id: w.id, name: w.name }))}
          suppliers={suppliers}
          categories={categories}
        />
      )}
    </div>
  );
}

function Card({
  title,
  count,
  hint,
  more,
  children,
}: {
  title: string;
  count: number;
  hint?: string;
  more?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="panel overflow-hidden self-start">
      <div className="px-5 py-3 border-b border-border flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-bold text-[15px]">
            {title} <span className="chip bg-slate-100 text-slate-700 border border-slate-200 ml-1">{count}</span>
          </h3>
          {hint && <p className="text-xs text-ink-soft mt-0.5">{hint}</p>}
        </div>
        {more && (
          <Link href={more} className="text-xs font-semibold text-primary whitespace-nowrap">
            Hammasini ko&apos;rish
          </Link>
        )}
      </div>
      <div className="overflow-x-auto">{children}</div>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <p className="px-5 py-4 text-sm text-ink-soft flex items-center gap-2">
      <TrendingUp size={16} aria-hidden className="shrink-0" /> {text}
    </p>
  );
}

function Head({ cols, right }: { cols: string[]; right: number[] }) {
  return (
    <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
      {cols.map((c, i) => (
        <th key={c} className={`px-3 py-2.5 first:pl-5 last:pr-5 ${right.includes(i) ? "text-right" : "text-left"}`}>
          {c}
        </th>
      ))}
    </tr>
  );
}

function RunoutRow({ r, canWrite }: { r: ForecastRow; canWrite: boolean }) {
  return (
    <ClickableRow href={`/katalog/${r.id}`} className="border-b border-border last:border-0 hover:bg-panel-2">
      <td className="px-5 py-2.5 font-semibold min-w-[140px]">
        <Link href={`/katalog/${r.id}`} className="inline-block py-1 hover:text-primary">
          {r.name}
        </Link>
      </td>
      <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">{qtyText(r.stock, r.unitType)}</td>
      <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap text-ink-soft">
        ~{formatQty(r.dailyRate, 2)} {unitTypeLabel[r.unitType]}
      </td>
      <td className="px-5 py-2.5 whitespace-nowrap" title={r.runOutDate ? formatDate(r.runOutDate) : undefined}>
        <span className={`chip ${runoutChip[r.status]}`}>{daysLeftText(r)}</span>
        {r.lowConfidence && <span className="text-[11px] text-ink-soft ml-1.5">taxminiy</span>}
        {r.status !== "out" && r.runOutDate && <span className="block text-[11px] text-ink-soft mt-0.5">{formatDate(r.runOutDate)}</span>}
      </td>
      {canWrite && (
        <td className="px-3 py-1.5 text-right whitespace-nowrap" data-noexport>
          <ReceiveButton productId={r.id} label="Kirim" className="btn-soft h-8 px-3 text-xs" />
        </td>
      )}
    </ClickableRow>
  );
}

function DeadRowView({ r }: { r: DeadStockRow }) {
  return (
    <ClickableRow href={`/katalog/${r.id}`} className="border-b border-border last:border-0 hover:bg-panel-2">
      <td className="px-5 py-2.5 font-semibold min-w-[140px]">
        <Link href={`/katalog/${r.id}`} className="inline-block py-1 hover:text-primary">
          {r.name}
        </Link>
      </td>
      <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">{qtyText(r.stock, r.unitType)}</td>
      <td className="px-3 py-2.5 text-right whitespace-nowrap">
        <span
          className={`chip ${r.tier === "dead" ? "bg-rose-50 text-rose-700 border border-rose-200" : "bg-amber-50 text-amber-700 border border-amber-200"}`}
        >
          {r.daysIdle} kun
        </span>
      </td>
      <td className="px-5 py-2.5 text-right tabular-nums whitespace-nowrap text-ink-soft">
        {valueText(r.frozenValue)}
        {r.valueUnknown && <span className="text-[11px]"> (tannarx yo&apos;q)</span>}
      </td>
    </ClickableRow>
  );
}

function ReorderRowView({ r, canWrite }: { r: ReorderRow; canWrite: boolean }) {
  return (
    <ClickableRow href={`/katalog/${r.id}`} className="border-b border-border last:border-0 hover:bg-panel-2">
      <td className="px-5 py-2.5 font-semibold min-w-[140px]">
        <Link href={`/katalog/${r.id}`} className="inline-block py-1 hover:text-primary">
          {r.name}
        </Link>
      </td>
      <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">{qtyText(r.stock, r.unitType)}</td>
      <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap font-bold">{qtyText(r.suggestedQty, r.unitType)}</td>
      <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap text-ink-soft">
        {r.estCost != null ? formatMoney(r.estCost, r.costCurrency) : "-"}
      </td>
      <td className="px-5 py-2.5 whitespace-nowrap">
        <span className="chip bg-slate-100 text-slate-700 border border-slate-200">
          {r.basis === "forecast" ? (r.lowConfidence ? "Prognoz (taxminiy)" : "Prognoz") : "Chegara bo'yicha"}
        </span>
      </td>
      {canWrite && (
        <td className="px-3 py-1.5 text-right whitespace-nowrap" data-noexport>
          {/* Tavsiya etilgan miqdor bilan Kirim oynasini ochadi */}
          <ReceiveButton productId={r.id} qty={+r.suggestedQty.toFixed(3)} label="Kirim" className="btn-soft h-8 px-3 text-xs" />
        </td>
      )}
    </ClickableRow>
  );
}
