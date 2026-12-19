"use client";

import { useState } from "react";
import { Wallet } from "lucide-react";
import type { FinanceOptions } from "@/lib/finance-options";
import PaymentModal from "./payment-modal";

export interface OrderPaymentButtonProps {
  options: FinanceOptions;
  orderId: string;
  orderNumber: string;
  clientId: string | null;
  clientName: string | null;
  /** Qolgan qarz (buyurtma valyutasida) - summa maydoniga qo'yiladi */
  remaining: number;
  currency: string;
  label?: string;
}

// Buyurtma sahifasidan to'g'ridan-to'g'ri to'lov qabul qilish: «Kirim»
// oynasi mijoz va buyurtma tanlangan, summa = qolgan qarz, hisob esa
// buyurtma valyutasidagi birinchi hisob bo'lib ochiladi.
export default function OrderPaymentButton(p: OrderPaymentButtonProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-primary" onClick={() => setOpen(true)}>
        <Wallet size={15} /> {p.label ?? "To'lov qabul qilish"}
      </button>
      <PaymentModal
        open={open}
        onClose={() => setOpen(false)}
        options={p.options}
        defaultKind="IN"
        preset={{
          kind: "IN",
          compact: true,
          amount: p.remaining > 0 ? p.remaining : undefined,
          counterpartyId: p.clientId,
          counterpartyType: p.clientId ? "CLIENT" : null,
          counterpartyName: p.clientName,
          orderId: p.clientId ? p.orderId : undefined,
          currency: p.currency,
          description: `${p.orderNumber} bo'yicha to'lov`,
          title: `To'lov - ${p.orderNumber}`,
        }}
      />
    </>
  );
}
