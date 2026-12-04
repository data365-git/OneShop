"use client";

import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";

interface Props {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  /**
   * true (standart) = orqaga (tarix bo'lmasa "/" ga)
   * string = orqaga (tarix bo'lmasa shu href'ga)
   * false  = tugma ko'rsatilmaydi (faqat Bosh sahifa)
   */
  back?: boolean | string;
}

export default function PageHeader({ title, subtitle, actions, back = true }: Props) {
  const router = useRouter();

  function onBackClick() {
    // Brauzer tarixi orqali qaytamiz - shunda ro'yxat sahifasidagi
    // filtr/sahifalash (?take=...) va scroll pozitsiyasi saqlanib qoladi.
    // To'g'ridan-to'g'ri havola orqali (masalan Telegramdan) ochilgan
    // bo'lsa, tarix bo'lmaydi - o'shanda belgilangan manzilga o'tamiz.
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
      return;
    }
    router.push(typeof back === "string" ? back : "/");
  }

  return (
    <div className="mb-4">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex items-start gap-3 min-w-0">
          {back && (
            <button
              onClick={onBackClick}
              className="w-9 h-9 shrink-0 grid place-items-center rounded-xl border border-border bg-panel hover:bg-panel-2 hover:text-ink text-ink-soft transition-colors"
              title="Orqaga"
              aria-label="Orqaga"
            >
              <ArrowLeft size={16} />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="text-[20px] md:text-[22px] font-extrabold tracking-tight text-ink leading-tight">{title}</h1>
            {subtitle && <p className="text-[13px] text-ink-soft mt-0.5">{subtitle}</p>}
          </div>
        </div>
        {actions && <div className="flex gap-2 items-center flex-wrap" data-print-hide>{actions}</div>}
      </div>
    </div>
  );
}
