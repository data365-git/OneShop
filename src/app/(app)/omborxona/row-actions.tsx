"use client";

import { Pencil } from "lucide-react";
import type { ProductFormProduct } from "../katalog/product-form-modal";
import { ArchiveButton, EditProductButton, ReceiveButton, WriteOffButton, type WriteOffTarget } from "./stock-modals";
import { ICON_BTN } from "./helpers";

// Jadval qatoridagi amallar: Kirim / Tahrirlash / Hisobdan chiqarish / Arxivlash (Tiklash).
// Oynalar sahifadagi <StockHost/> orqali ochiladi. Tugmalar 36px, orasida bo'shliq.
// `before` / `after` - qo'shimcha tugmalar (masalan Katalogda Retsept va O'chirish).
export default function ProductRowActions({
  product,
  stock,
  archived = false,
  writeOff,
  before,
  after,
}: {
  product: ProductFormProduct;
  stock?: number;
  archived?: boolean;
  /** Berilsa - "Hisobdan chiqarish" tugmasi chiqadi (qoldiqli partiyalar bilan) */
  writeOff?: WriteOffTarget;
  before?: React.ReactNode;
  after?: React.ReactNode;
}) {
  return (
    <div className="inline-flex items-center justify-end gap-1">
      {before}
      {!archived && <ReceiveButton productId={product.id} label="" className={ICON_BTN} />}
      <EditProductButton product={product} className={ICON_BTN} ariaLabel="Tahrirlash">
        <Pencil size={16} aria-hidden />
      </EditProductButton>
      {!archived && writeOff && writeOff.lots.length > 0 && <WriteOffButton target={writeOff} />}
      <ArchiveButton productId={product.id} productName={product.name} archived={archived} stock={stock} iconOnly />
      {after}
    </div>
  );
}
