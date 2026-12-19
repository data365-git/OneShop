"use client";

import Link from "next/link";
import Tip from "@/components/tip";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { Currency, UnitType } from "@prisma/client";
import { Plus, Trash2, Utensils, Package } from "lucide-react";
import ClickableRow from "@/components/clickable-row";
import EmptyState from "@/components/empty-state";
import { toast } from "@/components/toast";
import { useDialog } from "@/components/use-dialog";
import { formatMoney } from "@/lib/utils";
import PriceLines, { type PriceLine } from "@/components/price-lines";
import ProductRowActions from "../omborxona/row-actions";
import { ICON_BTN, STOCK_CHIP, qtyText } from "../omborxona/helpers";

export interface CatalogRow {
  id: string;
  sku: string;
  name: string;
  categoryId: string | null;
  categoryName: string | null;
  unitType: UnitType;
  baseCost: number | null;
  baseCostCurrency: Currency;
  basePrice: number | null;
  basePriceCurrency: Currency;
  /** Narx turlari (Dona, Ulgurji, Minimal...) */
  priceLines: PriceLine[];
  color: string | null;
  lowStockThreshold: number;
  isSellable: boolean;
  archived: boolean;
  stock: number;
  level: "out" | "low" | "ok";
}

interface Props {
  products: CatalogRow[];
  /** Filtrga mos jami mahsulotlar soni (sahifadagi emas) */
  matchingCount: number;
  canWrite: boolean;
  hasFilters: boolean;
  defaultCategoryId?: string;
  activeCategoryName?: string;
}

// Katalog jadvali. Tahrirlash/kirim oynalari sahifadagi <StockHost/> orqali
// ochiladi (mahsulot formasi Omborxona bilan umumiy).
export default function ProductManager({ products, matchingCount, canWrite, hasFilters, activeCategoryName }: Props) {
  const router = useRouter();
  const { confirm, alert, Dialog } = useDialog();
  const [busy, setBusy] = useState<string | null>(null);
  const inflight = useRef(false);

  async function remove(p: CatalogRow) {
    if (inflight.current) return;
    const ok = await confirm(
      `"${p.name}" mahsuloti butunlay o'chiriladi (narx tarixi va retseptlari bilan). Buyurtma, partiya yoki harakat tarixi bo'lsa o'chirilmaydi - u holda arxivlash taklif qilinadi.`,
      { title: "Mahsulotni o'chirish", confirmLabel: "O'chirish", danger: true }
    );
    if (!ok) return;
    inflight.current = true;
    setBusy(p.id);
    try {
      const res = await fetch(`/api/catalog-products/${p.id}`, { method: "DELETE" });
      const d = await res.json();
      if (!d.ok) {
        if (d.error?.archive) {
          const arch = await confirm(`${d.error.message}\n\nHozir arxivlaymizmi?`, {
            title: "O'chirib bo'lmaydi",
            confirmLabel: "Arxivlash",
            danger: false,
          });
          if (arch) {
            const r2 = await fetch(`/api/catalog-products/${p.id}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ status: "inactive" }),
            });
            const d2 = await r2.json();
            if (!d2.ok) await alert(d2.error?.message ?? "Arxivlab bo'lmadi");
            else toast.success(`Arxivlandi: ${p.name}`);
            router.refresh();
          }
          return;
        }
        await alert(d.error?.message ?? "O'chirib bo'lmadi");
        return;
      }
      toast.success(`O'chirildi: ${p.name}`);
      router.refresh();
    } catch {
      await alert("Tarmoq xatosi - qaytadan urinib ko'ring");
    } finally {
      inflight.current = false;
      setBusy(null);
    }
  }

  function formOf(p: CatalogRow) {
    return {
      id: p.id,
      sku: p.sku,
      name: p.name,
      categoryId: p.categoryId,
      unitType: p.unitType,
      baseCost: p.baseCost,
      basePrice: p.basePrice,
      basePriceCurrency: p.basePriceCurrency,
      color: p.color,
      lowStockThreshold: p.lowStockThreshold,
      isSellable: p.isSellable,
    };
  }

  // Retsept (har doim) va O'chirish (ajratilgan, xavfli) - Arxivlashdan alohida guruhda
  function recipeLink(p: CatalogRow) {
    return (
      <Link href={`/katalog/${p.id}/recipe`} className={ICON_BTN} aria-label="Retsept (BOM)" title="Retsept (BOM)">
        <Utensils size={16} aria-hidden />
      </Link>
    );
  }
  function deleteButton(p: CatalogRow) {
    return (
      <>
        <span aria-hidden className="mx-1 h-5 w-px bg-border shrink-0" />
        <button
          type="button"
          onClick={() => remove(p)}
          disabled={busy === p.id}
          aria-busy={busy === p.id || undefined}
          aria-label="O'chirish"
          title="O'chirish"
          className="h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-lg text-danger/80 hover:bg-rose-50 hover:text-danger disabled:opacity-50"
        >
          <Trash2 size={16} aria-hidden />
        </button>
      </>
    );
  }
  const typeChip = (p: CatalogRow) =>
    p.isSellable ? (
      <span className="chip bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">Sotiladi</span>
    ) : (
      <span className="chip bg-slate-100 text-slate-700 border border-slate-200 whitespace-nowrap">Xomashyo</span>
    );

  return (
    <div className="panel overflow-hidden">
      <div className="px-5 py-3 border-b border-border">
        <h3 className="font-bold text-[15px]">
          {activeCategoryName ? `${activeCategoryName} mahsulotlar` : "Mahsulotlar"} ({matchingCount})
        </h3>
      </div>

      {products.length === 0 ? (
        hasFilters ? (
          <EmptyState
            title="Filtr bo'yicha hech narsa topilmadi"
            message="Qidiruv yoki filtrlarni o'zgartirib ko'ring"
            icon={<Package size={22} />}
            action={
              <Link href="/katalog" className="btn-soft">
                Filtrlarni tozalash
              </Link>
            }
          />
        ) : (
          <EmptyState
            title="Katalog bo'sh"
            message="Birinchi mahsulotni qo'shing"
            icon={<Package size={22} />}
            action={canWrite ? <NewProductButton /> : undefined}
          />
        )
      ) : (
        <>
          {/* Telefon: kartochkalar */}
          <ul className="md:hidden divide-y divide-border">
            {products.map((p) => (
              <li key={p.id} className={`px-4 py-3 ${p.archived ? "opacity-70" : ""}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link href={`/katalog/${p.id}`} className="font-semibold text-[14px] hover:text-primary break-words">
                      {p.name}
                    </Link>
                    <p className="text-xs text-ink-soft mt-0.5 truncate">
                      {p.sku}
                      {p.categoryName ? ` - ${p.categoryName}` : ""}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {typeChip(p)}
                      {p.archived && <span className="chip bg-slate-100 text-slate-700 border border-slate-200">Arxiv</span>}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-bold tabular-nums text-[14px]">{qtyText(p.stock, p.unitType)}</p>
                    {p.level !== "ok" && <span className={`chip mt-1 whitespace-nowrap ${STOCK_CHIP[p.level].cls}`}>{STOCK_CHIP[p.level].label}</span>}
                    <p className="text-xs text-ink-soft mt-1 tabular-nums">{p.basePrice != null ? formatMoney(p.basePrice, p.basePriceCurrency) : "-"}</p>
                  </div>
                </div>
                <div className="mt-2 flex justify-end">
                  {canWrite ? (
                    <ProductRowActions product={formOf(p)} stock={p.stock} archived={p.archived} before={recipeLink(p)} after={deleteButton(p)} />
                  ) : (
                    recipeLink(p)
                  )}
                </div>
              </li>
            ))}
          </ul>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-[13px]" data-page-table="katalog">
              <thead>
                <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                  <th className="text-left px-4 py-3">Nomi</th>
                  <th className="text-right px-4 py-3">Qoldiq</th>
                  <th className="text-right px-4 py-3 hidden xl:table-cell">Tannarx <Tip k="tannarx" /></th>
                  <th className="text-right px-4 py-3">Narx (dona)</th>
                  <th className="text-right px-4 py-3 sticky right-0 bg-panel-2" data-noexport>
                    Amal
                  </th>
                </tr>
              </thead>
              <tbody>
                {products.map((p) => (
                  <ClickableRow
                    key={p.id}
                    href={`/katalog/${p.id}`}
                    className={`group border-b border-border last:border-0 hover:bg-panel-2 ${p.archived ? "opacity-70" : ""}`}
                  >
                    <td className="px-4 py-2.5 min-w-[220px]">
                      <Link href={`/katalog/${p.id}`} className="inline-block py-0.5 font-semibold hover:text-primary">
                        {p.name}
                      </Link>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-soft">
                        <span>{p.sku}</span>
                        {p.categoryName && <span>- {p.categoryName}</span>}
                        {typeChip(p)}
                        {p.archived && <span className="chip bg-slate-100 text-slate-700 border border-slate-200">Arxiv</span>}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap tabular-nums">
                      <span className="font-semibold">{qtyText(p.stock, p.unitType)}</span>
                      {p.level !== "ok" && <span className={`chip block w-fit ml-auto mt-1 ${STOCK_CHIP[p.level].cls}`}>{STOCK_CHIP[p.level].label}</span>}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap tabular-nums text-ink-soft hidden xl:table-cell">
                      {p.baseCost != null ? formatMoney(p.baseCost, p.baseCostCurrency) : "-"}
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">
                      {p.basePrice != null ? formatMoney(p.basePrice, p.basePriceCurrency) : "-"}
                      <PriceLines lines={p.priceLines.filter((l) => l.key !== "DONA")} className="justify-end mt-0.5 font-normal" />
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap sticky right-0 bg-panel group-hover:bg-panel-2" data-noexport>
                      {canWrite ? (
                        <ProductRowActions product={formOf(p)} stock={p.stock} archived={p.archived} before={recipeLink(p)} after={deleteButton(p)} />
                      ) : (
                        recipeLink(p)
                      )}
                    </td>
                  </ClickableRow>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {Dialog}
    </div>
  );
}

/** Sahifa sarlavhasidagi «Yangi mahsulot» - sahifadagi <StockHost/> oynasini ochadi */
export function NewProductButton({ variant = "primary" }: { variant?: "primary" | "soft" }) {
  return (
    <button type="button" onClick={() => window.dispatchEvent(new Event("katalog:new"))} className={variant === "soft" ? "btn-soft" : "btn-primary"}>
      <Plus size={14} aria-hidden /> Yangi mahsulot
    </button>
  );
}
