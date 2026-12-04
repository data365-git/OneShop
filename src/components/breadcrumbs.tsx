"use client";

import { usePathname } from "next/navigation";
import { breadcrumbFor } from "@/components/nav-items";

// Yuqori paneldagi non yo'li: «Moliya / Tranzaksiyalar»
export default function Breadcrumbs() {
  const crumbs = breadcrumbFor(usePathname());
  return (
    <nav aria-label="Joylashuv" className="min-w-0 flex items-center gap-1.5 text-[13px] text-ink-soft truncate">
      {crumbs.map((c, i) => (
        <span key={c + i} className="flex items-center gap-1.5 min-w-0">
          {i > 0 && <span className="opacity-50">/</span>}
          <span className={i === crumbs.length - 1 ? "font-semibold text-ink truncate" : "truncate"}>{c}</span>
        </span>
      ))}
    </nav>
  );
}
