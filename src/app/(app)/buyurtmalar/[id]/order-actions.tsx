"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil, Trash2, Wallet } from "lucide-react";
import { useDialog } from "@/components/use-dialog";
import { toast } from "@/components/toast";
import { startNavProgress } from "@/components/nav-progress";
import PaymentModal from "@/components/finance/payment-modal";
import type { FinanceOptions } from "@/lib/finance-options";

/** Sarlavhadagi amallar: Tahrirlash va O'chirish (tasdiq bilan) */
export function OrderActions({
  orderId,
  orderNumber,
  cancelled,
  canWrite,
  paidAmount = 0,
}: {
  orderId: string;
  orderNumber: string;
  cancelled: boolean;
  canWrite: boolean;
  /** To'lov olingan bo'lsa o'chirib bo'lmaydi - avval bekor qilinadi */
  paidAmount?: number;
}) {
  const router = useRouter();
  const { confirm, alert, Dialog } = useDialog();
  const [busy, setBusy] = useState(false);
  if (!canWrite) return null;

  async function remove() {
    const ok = await confirm(
      `"${orderNumber}" buyurtmasi butunlay o'chiriladi (mahsulotlar, holat tarixi bilan). Bu amalni qaytarib bo'lmaydi. To'lov olingan yoki ombordan tovar chiqqan buyurtmani o'chirib bo'lmaydi - uni bekor qiling.`,
      { title: "Buyurtmani o'chirish", confirmLabel: "O'chirish" }
    );
    if (!ok) return;
    if (busy) return;
    setBusy(true);
    let navigating = false;
    try {
      const res = await fetch(`/api/orders/${orderId}`, { method: "DELETE" });
      const data = await res.json().catch(() => null);
      if (!data?.ok) {
        alert(data?.error?.message ?? "O'chirib bo'lmadi");
        return;
      }
      toast.success(`${orderNumber} o'chirildi`);
      navigating = true;
      startNavProgress();
      router.push("/buyurtmalar");
      router.refresh();
    } catch {
      alert("Server bilan ulanib bo'lmadi. Qayta urinib ko'ring.");
    } finally {
      // Muvaffaqiyatda sahifa almashguncha tugma band turadi
      if (!navigating) setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      {Dialog}
      {!cancelled && (
        <Link href={`/buyurtmalar/${orderId}/tahrirlash`} className="btn-soft h-8 px-3 text-xs">
          <Pencil size={14} aria-hidden /> Tahrirlash
        </Link>
      )}
      <button
        type="button"
        aria-busy={busy}
        disabled={busy || paidAmount > 0}
        onClick={remove}
        title={paidAmount > 0 ? "To'lov olingan - avval buyurtmani bekor qiling" : undefined}
        className="btn-danger h-8 px-3 text-xs"
      >
        <Trash2 size={14} aria-hidden /> {busy ? "O'chirilmoqda…" : "O'chirish"}
      </button>
    </div>
  );
}

/** Buyurtma ma'lumotidagi xarajatni Moliyaga "Chiqim" sifatida yozish (forma oldindan to'ldirilgan) */
export function ExpenseToFinance({
  options,
  label,
  amount,
  description,
}: {
  options: FinanceOptions;
  label: string;
  amount: number;
  description: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-soft h-8 px-3 text-xs" onClick={() => setOpen(true)}>
        <Wallet size={14} aria-hidden /> {label}
      </button>
      <PaymentModal
        open={open}
        onClose={() => setOpen(false)}
        options={options}
        defaultKind="OUT"
        preset={{ kind: "OUT", amount, description, title: "Xarajatni Moliyaga yozish" }}
      />
    </>
  );
}
