"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

interface Tab {
  label: string;
  href: string;
}

// Sahifa ichidagi tab-navigatsiya - masalan Omborxona/Katalog/Konteynerlar
// bir-biriga bog'liq bo'limlar orasida, sidebar'da alohida daraxt sifatida
// emas, shu sahifaning o'zida tab bo'lib almashadi.
export default function SectionTabs({ tabs }: { tabs: Tab[] }) {
  const pathname = usePathname();

  return (
    // Faol tab to'q fonda, qolganlari oddiy matn (umumiy kapsulasiz)
    <div className="flex max-w-full items-center gap-1 mb-4 -mt-1 overflow-x-auto pb-0.5">
      {tabs.map((tab) => {
        const active = pathname === tab.href;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={cn(
              "px-3 py-1.5 rounded-lg text-[13px] font-semibold whitespace-nowrap transition-colors",
              active
                ? "bg-[#0f172a] text-white dark:bg-slate-800 dark:text-[#0f172a]"
                : "text-slate-600 hover:text-ink hover:bg-slate-100"
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </div>
  );
}
