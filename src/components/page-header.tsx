"use client";

import type { ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { isTopLevelPath } from "@/components/nav-items";
import { hasInAppHistory } from "@/components/nav-progress";

interface Props {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  /** Sarlavha yonidagi "!" izoh (murakkab tushuncha): <Tip k="prognoz" /> */
  titleTip?: ReactNode;
  /**
   * true (standart) = orqaga (ilova ichida tarix bo'lmasa "/" ga). Menyu
   *   bandi / bo'lim tabi bo'lgan yuqori sahifalarda ko'rsatilmaydi.
   * string = orqaga (ilova ichida tarix bo'lmasa shu href'ga) - doim ko'rinadi
   * false  = tugma ko'rsatilmaydi
   */
  back?: boolean | string;
}

export default function PageHeader({ title, subtitle, actions, back = true, titleTip }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const showBack = typeof back === "string" ? true : back && !isTopLevelPath(pathname);

  function onBackClick() {
    // Ilova ichida o'tish bo'lgan bo'lsa - brauzer tarixi orqali qaytamiz:
    // ro'yxat sahifasidagi filtr/sahifalash va scroll saqlanadi. To'g'ridan-
    // to'g'ri havola (Telegram, Excel) bilan ochilgan bo'lsa - tarix ilovadan
    // tashqariga olib chiqmasin, belgilangan manzilga o'tamiz.
    if (hasInAppHistory()) {
      router.back();
      return;
    }
    router.push(typeof back === "string" ? back : "/");
  }

  return (
    <div className="mb-4">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex items-start gap-3 min-w-0">
          {showBack && (
            <button
              type="button"
              onClick={onBackClick}
              className="w-9 h-9 shrink-0 grid place-items-center rounded-xl border border-border bg-panel hover:bg-panel-2 hover:text-ink text-ink-soft transition-colors"
              title="Orqaga"
              aria-label="Orqaga"
            >
              <ArrowLeft size={16} />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="text-[20px] md:text-[22px] font-extrabold tracking-tight text-ink leading-tight">
              {title}
              {titleTip && <span className="ml-1.5 align-middle font-normal">{titleTip}</span>}
            </h1>
            {subtitle && <p className="text-[13px] text-ink-soft mt-0.5">{subtitle}</p>}
          </div>
        </div>
        {actions && <div className="flex gap-2 items-center flex-wrap" data-print-hide>{actions}</div>}
      </div>
    </div>
  );
}
