"use client";

import { useState } from "react";
import { ArrowDownLeft, ArrowUpRight, ArrowLeftRight } from "lucide-react";
import type { FinanceOptions } from "@/lib/finance-options";
import PaymentModal, { type PaymentKind } from "./payment-modal";

// "Kirim / Chiqim / Ko'chirish" tugmalari - bitta "Yangi to'lov" oynasini
// kerakli tab bilan ochadi
export default function NewPaymentButtons({ options }: { options: FinanceOptions }) {
  const [kind, setKind] = useState<PaymentKind | null>(null);
  const btn = "inline-flex items-center gap-1.5 h-9 px-3 text-sm font-semibold rounded-xl shadow-sm";
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => setKind("IN")} className={`${btn} bg-success text-white hover:opacity-90`}>
          <ArrowDownLeft size={15} /> Kirim
        </button>
        <button onClick={() => setKind("OUT")} className={`${btn} bg-danger text-white hover:opacity-90`}>
          <ArrowUpRight size={15} /> Chiqim
        </button>
        {options.accounts.filter((a) => a.isActive).length >= 2 && (
          <button onClick={() => setKind("TRANSFER")} className={`${btn} bg-panel border border-border text-ink hover:bg-gray-50`}>
            <ArrowLeftRight size={15} /> Ko&apos;chirish
          </button>
        )}
      </div>
      <PaymentModal open={kind !== null} onClose={() => setKind(null)} options={options} defaultKind={kind ?? "IN"} />
    </>
  );
}
