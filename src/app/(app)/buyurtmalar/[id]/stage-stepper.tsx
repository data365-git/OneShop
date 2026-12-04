"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { OrderStatus, OrderType } from "@prisma/client";
import { allowedTransitions, stagesFor } from "@/lib/state-machine";
import { orderStatusLabel } from "@/lib/labels";
import { useDialog } from "@/components/use-dialog";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

interface Props {
  orderId: string;
  currentStatus: OrderStatus;
  type: OrderType;
  /** Qatorning o'ng chetidagi amallar (masalan Nakladnoy) */
  actions?: ReactNode;
}

// Bosqichlar bir qatorda ulangan pill zanjiri.
// Joriy bosqich to'liq rangli, o'tgan bosqichlar yumshoqroq, kelajakdagilar
// kulrang. Ruxsat etilgan (state-machine.ts) qo'shni bosqichni bosish orqali
// o'tkazish qilinadi.
export default function StageStepper({ orderId, currentStatus, type, actions }: Props) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const { confirm, alert, Dialog } = useDialog();

  const flow = stagesFor(type);
  // Eski (oqimda yo'q) holat bo'lsa - zanjir boshida joriy bosqich sifatida
  // ko'rsatiladi, aks holda hech qaysi bosqich belgilanmay qolardi
  const steps: OrderStatus[] = [
    ...(flow.includes(currentStatus) || currentStatus === "CANCELLED" ? [] : [currentStatus]),
    ...flow,
    "CANCELLED",
  ];
  const currentIndex = steps.indexOf(currentStatus);
  const allowed = allowedTransitions(type, currentStatus);

  async function transition(to: OrderStatus) {
    const ok = await confirm(`Holat "${orderStatusLabel[to]}" ga o'zgartirilsinmi?`, {
      danger: to === "CANCELLED",
    });
    if (!ok) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/orders/${orderId}/transition`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to }),
      });
      const data = await res.json();
      if (!data.ok) {
        alert(data.error?.message ?? "Xato");
        return;
      }
      if (data.data?.shortageWarning) {
        alert(
          `⚠️ Holat o'zgartirildi, lekin xomashyo yetishmaydi:\n\n${data.data.shortageWarning}`
        );
      }
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="panel p-3 mb-4 flex flex-col sm:flex-row sm:items-center gap-3">
      {Dialog}
      <div className="flex items-center gap-1 overflow-x-auto min-w-0 flex-1 w-full sm:w-auto">
      {steps.map((step, i) => {
        const isCurrent = step === currentStatus;
        const isPast = currentIndex >= 0 && i < currentIndex && step !== "CANCELLED";
        const isClickable = allowed.includes(step) && !loading;
        const isCancel = step === "CANCELLED";
        return (
          <div key={step} className="flex items-center gap-1 shrink-0">
            <button
              disabled={!isClickable}
              onClick={() => isClickable && transition(step)}
              className={cn(
                "px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors border",
                isCurrent
                  ? isCancel
                    ? "bg-danger border-danger text-white"
                    : "bg-primary border-primary text-white"
                  : isPast
                    ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                    : isCancel
                      ? "bg-panel border-rose-200 text-rose-600"
                      : "bg-panel border-border text-ink-soft",
                isClickable && !isCurrent && "cursor-pointer hover:border-primary hover:text-primary",
                !isClickable && !isCurrent && "cursor-default"
              )}
              title={isClickable ? `${orderStatusLabel[step]}ga o'tkazish` : undefined}
            >
              {orderStatusLabel[step]}
            </button>
            {i < steps.length - 1 && (
              <ChevronRight size={14} className="text-ink-soft/40 shrink-0" />
            )}
          </div>
        );
      })}
      </div>
      {actions && <div className="shrink-0 flex items-center gap-2 pt-3 border-t sm:pt-0 sm:pl-3 sm:border-t-0 sm:border-l border-border">{actions}</div>}
    </div>
  );
}
