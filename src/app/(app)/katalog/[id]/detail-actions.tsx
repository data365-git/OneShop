"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Trash2, Utensils } from "lucide-react";
import { startNavProgress } from "@/components/nav-progress";
import { toast } from "@/components/toast";
import { useDialog } from "@/components/use-dialog";
import type { ProductFormProduct } from "../product-form-modal";
import TransferButton, { type StockRow } from "../../filiallar/transfer-button";
import { ArchiveButton, EditProductButton, ReceiveButton } from "../../omborxona/stock-modals";

// Mahsulot sahifasi sarlavhasidagi amallar: Kirim, Retsept, Tahrirlash,
// Arxivlash/Tiklash, O'chirish (tasdiq bilan).
export default function ProductDetailActions({
  product,
  archived,
  stock,
  canWrite,
  transfer,
}: {
  product: ProductFormProduct;
  archived: boolean;
  stock: number;
  canWrite: boolean;
  /** "Ko'chirish": faol omborlar va shu mahsulotning ombor bo'yicha qoldig'i */
  transfer?: { warehouses: { id: string; name: string }[]; stock: StockRow[]; fromId?: string };
}) {
  const router = useRouter();
  const { confirm, alert, Dialog } = useDialog();
  const [busy, setBusy] = useState(false);
  const inflight = useRef(false);

  async function remove() {
    if (inflight.current) return;
    const ok = await confirm(
      `"${product.name}" mahsuloti butunlay o'chiriladi (narx tarixi va retseptlari bilan). Buyurtma, partiya yoki harakat tarixi bo'lsa o'chirilmaydi - u holda arxivlash taklif qilinadi.`,
      { title: "Mahsulotni o'chirish", confirmLabel: "O'chirish", danger: true }
    );
    if (!ok) return;
    inflight.current = true;
    setBusy(true);
    let navigating = false;
    try {
      const res = await fetch(`/api/catalog-products/${product.id}`, { method: "DELETE" });
      const d = await res.json();
      if (!d.ok) {
        await alert(d.error?.message ?? "O'chirib bo'lmadi", "O'chirib bo'lmadi");
        return;
      }
      toast.success(`O'chirildi: ${product.name}`);
      navigating = true;
      startNavProgress();
      router.push("/katalog");
      router.refresh();
    } catch {
      await alert("Tarmoq xatosi - qaytadan urinib ko'ring");
    } finally {
      // Muvaffaqiyatda sahifa almashguncha tugma band qoladi
      if (!navigating) {
        inflight.current = false;
        setBusy(false);
      }
    }
  }

  return (
    <>
      <Link href={`/katalog/${product.id}/recipe`} className="btn-soft">
        <Utensils size={14} aria-hidden /> Retsept
      </Link>
      {canWrite && (
        <>
          {!archived && <ReceiveButton productId={product.id} />}
          {!archived && transfer && transfer.stock.length > 0 && (
            <TransferButton
              warehouses={transfer.warehouses}
              stock={transfer.stock}
              defaultFromId={transfer.fromId}
              defaultProductId={product.id}
              label="Ko'chirish"
              className="btn-soft"
            />
          )}
          <EditProductButton product={product} />
          <ArchiveButton productId={product.id} productName={product.name} archived={archived} stock={stock} />
          <button type="button" className="btn-danger" onClick={remove} aria-busy={busy} disabled={busy}>
            <Trash2 size={14} aria-hidden /> O&apos;chirish
          </button>
        </>
      )}
      {Dialog}
    </>
  );
}
