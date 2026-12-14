"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { Currency, OrderStatus, OrderType } from "@prisma/client";
import { allowedTransitions, stagesFor } from "@/lib/state-machine";
import { orderStatusLabel } from "@/lib/labels";
import { ArrowRight, ChevronRight, RotateCcw, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { useOrderTransition } from "../transition-ui";

interface Props {
  orderId: string;
  orderNumber: string;
  currentStatus: OrderStatus;
  type: OrderType;
  paidAmount: number;
  currency: Currency;
  /** orders.write bo'lmasa - faqat ko'rish */
  canWrite?: boolean;
  /** Qatorning o'ng chetidagi amallar (masalan Nakladnoy) */
  actions?: ReactNode;
}

// Bosqichlar bir qatorda ulangan pill zanjiri.
// Joriy bosqich to'liq rangli, o'tgan bosqichlar yumshoqroq, kelajakdagilar
// kulrang. Ruxsat etilgan (state-machine.ts) qo'shni bosqichni bosish orqali
// o'tkazish qilinadi.
export default function StageStepper({
  orderId,
  orderNumber,
  currentStatus,
  type,
  paidAmount,
  currency,
  canWrite = true,
  actions,
}: Props) {
  const router = useRouter();
  const [sending, setSending] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const loading = sending || refreshing;
  const { ask, send, Dialogs } = useOrderTransition();

  const flow = stagesFor(type);
  // Eski (oqimda yo'q) holat bo'lsa - zanjir boshida joriy bosqich sifatida
  // ko'rsatiladi, aks holda hech qaysi bosqich belgilanmay qolardi
  // "Bekor qilindi" bosqich zanjirida turmaydi (u bosqich emas) - alohida xavfli tugma;
  // faqat buyurtma allaqachon bekor bo'lsa joriy holat sifatida ko'rinadi
  const steps: OrderStatus[] = [
    ...(flow.includes(currentStatus) || currentStatus === "CANCELLED" ? [] : [currentStatus]),
    ...flow,
    ...(currentStatus === "CANCELLED" ? (["CANCELLED"] as OrderStatus[]) : []),
  ];
  const currentIndex = steps.indexOf(currentStatus);
  const allowed = canWrite ? allowedTransitions(type, currentStatus) : [];
  const canCancel = allowed.includes("CANCELLED") && currentStatus !== "CANCELLED";
  const flowIndex = flow.indexOf(currentStatus);
  const nextStep =
    currentStatus === "CANCELLED"
      ? undefined
      : flow.slice(flowIndex + 1).find((st) => allowed.includes(st));

  async function transition(to: OrderStatus) {
    const target = { id: orderId, orderNumber, status: currentStatus, type, paidAmount, currency };
    const answer = await ask(target, to);
    if (!answer) return;
    if (sending) return;
    setSending(true);
    try {
      const ok = await send(orderId, to, answer.reason, {
        from: currentStatus,
        type,
        onUndone: () => startRefresh(() => router.refresh()),
      });
      if (ok) startRefresh(() => router.refresh());
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="panel p-3 mb-4 flex flex-col sm:flex-row sm:items-center gap-3">
      {Dialogs}
      <div className="flex items-center gap-1 overflow-x-auto min-w-0 flex-1 w-full sm:w-auto">
      {steps.map((step, i) => {
        const isCurrent = step === currentStatus;
        const isPast = currentIndex >= 0 && i < currentIndex && step !== "CANCELLED";
        const isClickable = allowed.includes(step) && !loading;
        const isCancel = step === "CANCELLED";
        return (
          <div key={step} className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={!isClickable}
              aria-current={isCurrent ? "step" : undefined}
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
              title={
                isClickable
                  ? currentStatus === "CANCELLED"
                    ? `Qayta tiklash: ${orderStatusLabel[step]}`
                    : `${orderStatusLabel[step]}ga o'tkazish`
                  : isCurrent
                    ? "Joriy bosqich"
                    : canWrite
                      ? "Bu bosqichga to'g'ridan-to'g'ri o'tib bo'lmaydi"
                      : undefined
              }
            >
              {currentStatus === "CANCELLED" && isClickable && <RotateCcw size={11} className="inline mr-1 -mt-0.5" aria-hidden />}
              {orderStatusLabel[step]}
            </button>
            {i < steps.length - 1 && (
              <ChevronRight size={14} className="text-ink-soft/40 shrink-0" aria-hidden />
            )}
          </div>
        );
      })}
      </div>
      {(nextStep || canCancel || actions) && (
        <div className="shrink-0 flex flex-wrap items-center gap-2 pt-3 border-t sm:pt-0 sm:pl-3 sm:border-t-0 sm:border-l border-border">
          {nextStep && (
            <button
              type="button"
              className="btn-primary h-9 px-3 text-[13px]"
              aria-busy={loading}
              disabled={loading}
              onClick={() => void transition(nextStep)}
            >
              Keyingi: {orderStatusLabel[nextStep]} <ArrowRight size={14} aria-hidden />
            </button>
          )}
          {canCancel && (
            <button
              type="button"
              className="btn-danger h-9 px-3 text-[13px]"
              disabled={loading}
              onClick={() => void transition("CANCELLED")}
            >
              <XCircle size={14} aria-hidden /> Bekor qilish
            </button>
          )}
          {actions}
        </div>
      )}
    </div>
  );
}
