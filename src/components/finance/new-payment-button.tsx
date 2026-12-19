"use client";

import { useState } from "react";
import { ArrowDownLeft, ArrowUpRight, ArrowLeftRight } from "lucide-react";
import type { FinanceOptions } from "@/lib/finance-options";
import PaymentModal, { type PaymentKind } from "./payment-modal";

// "Kirim / Chiqim / Ko'chirish" tugmalari - bitta "Yangi to'lov" oynasini
// kerakli tab bilan ochadi
export default function NewPaymentButtons({ options }: { options: FinanceOptions }) {
  const [kind, setKind] = useState<PaymentKind | null>(null);
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setKind("IN")} className="btn-primary">
          <ArrowDownLeft size={15} aria-hidden /> Kirim
        </button>
        <button type="button" onClick={() => setKind("OUT")} className="btn-soft">
          <ArrowUpRight size={15} className="text-danger" aria-hidden /> Chiqim
        </button>
        {options.accounts.filter((a) => a.isActive).length >= 2 && (
          <button type="button" onClick={() => setKind("TRANSFER")} className="btn-soft">
            <ArrowLeftRight size={15} aria-hidden /> Ko&apos;chirish
          </button>
        )}
      </div>
      <PaymentModal open={kind !== null} onClose={() => setKind(null)} options={options} defaultKind={kind ?? "IN"} />
    </>
  );
}
