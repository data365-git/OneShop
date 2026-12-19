"use client";

import { useState } from "react";
import { Wallet } from "lucide-react";
import type { FinanceOptions } from "@/lib/finance-options";
import PaymentModal from "@/components/finance/payment-modal";

// Ta'minotchiga qarz bo'lsa: moliyadagi "Chiqim" oynasi shu kontragent va
// qarz summasi bilan ochiladi (qo'lda qidirish shart emas)
export default function PayDebtButton({
  options,
  partyId,
  partyName,
  partyType,
  debt,
  currency,
}: {
  options: FinanceOptions;
  partyId: string;
  partyName: string;
  partyType: string;
  debt: number;
  currency: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-primary" onClick={() => setOpen(true)}>
        <Wallet size={15} aria-hidden /> To&apos;lov qilish
      </button>
      <PaymentModal
        open={open}
        onClose={() => setOpen(false)}
        options={options}
        defaultKind="OUT"
        preset={{
          kind: "OUT",
          lockKind: true,
          amount: debt,
          currency,
          counterpartyId: partyId,
          counterpartyName: partyName,
          counterpartyType: partyType,
          description: `${partyName} qarzini to'lash`,
          title: `To'lov - ${partyName}`,
          debt: { byCurrency: { [currency]: debt } },
        }}
      />
    </>
  );
}
