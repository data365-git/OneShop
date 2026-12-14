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
  // Eng aniq mos keladigan tab faol: /katalog/123 da ham «Katalog» yonadi
  const best = tabs
    .filter((t) => pathname === t.href || pathname.startsWith(t.href.replace(/\/$/, "") + "/"))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  return (
    // Faol tab to'q fonda, qolganlari oddiy matn (umumiy kapsulasiz)
    <nav aria-label="Bo'limlar" className="flex max-w-full items-center gap-1 mb-4 -mt-1 overflow-x-auto pb-0.5">
      {tabs.map((tab) => {
        const active = tab.href === best;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "px-3 py-1.5 min-h-8 inline-flex items-center rounded-lg text-[13px] font-semibold whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:outline-none",
              active ? "bg-inverse text-inverse-ink" : "text-ink-soft hover:text-ink hover:bg-panel-2"
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
