"use client";

import { useState } from "react";
import { Wallet } from "lucide-react";
import type { FinanceOptions } from "@/lib/finance-options";
import PaymentModal from "./payment-modal";

export interface ClientDebtPayButtonProps {
  options: FinanceOptions;
  clientId: string;
  clientName: string;
  /** Qarz valyuta bo'yicha */
  debt: Record<string, number>;
  /** Qarzi qolgan buyurtmalar soni */
  orders: number;
}

// Mijoz sahifasidan "Qarzni to'lash": buyurtma to'lovi bilan bir xil ixcham
// oyna. Mijoz tanlangan, eng eski ochiq buyurtma avtomatik bog'lanadi va
// summa uning qoldig'i bo'ladi (boshqa buyurtmani "Qaysi buyurtma"dan tanlash mumkin).
export default function ClientDebtPayButton(p: ClientDebtPayButtonProps) {
  const [open, setOpen] = useState(false);
  const currencies = Object.entries(p.debt).filter(([, v]) => v > 0.009);
  const currency = (currencies.find(([c]) => c === "UZS") ?? currencies[0])?.[0];
  return (
    <>
      <button type="button" className="btn-primary" onClick={() => setOpen(true)}>
        <Wallet size={15} aria-hidden /> Qarzni to&apos;lash
      </button>
      <PaymentModal
        open={open}
        onClose={() => setOpen(false)}
        options={p.options}
        defaultKind="IN"
        preset={{
          kind: "IN",
          compact: true,
          oldestOrder: true,
          showReceipt: true,
          lockKind: true,
          counterpartyId: p.clientId,
          counterpartyType: "CLIENT",
          counterpartyName: p.clientName,
          currency,
          description: "Qarz to'lovi",
          debt: { byCurrency: p.debt, orders: p.orders },
          title: `Qarzni to'lash - ${p.clientName}`,
        }}
      />
    </>
  );
}
