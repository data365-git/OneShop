"use client";

import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { DETAIL_CRUMB, breadcrumbFor } from "@/components/nav-items";

// Kartochka sahifasi o'z nomini beradi: <BreadcrumbLabel label={product.name} />
// - shunda «Katalog / Kartochka» o'rniga «Katalog / Bitum 90/40».
let override: { path: string; label: string } | null = null;
const listeners = new Set<() => void>();
function emit() {
  listeners.forEach((l) => l());
}
function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function BreadcrumbLabel({ label }: { label: string }) {
  const pathname = usePathname();
  useEffect(() => {
    override = { path: pathname, label };
    emit();
    return () => {
      if (override?.path === pathname && override.label === label) {
        override = null;
        emit();
      }
    };
  }, [pathname, label]);
  return null;
}

// Yuqori paneldagi non yo'li: «Moliya / Tranzaksiyalar»
export default function Breadcrumbs() {
  const pathname = usePathname();
  const ov = useSyncExternalStore(subscribe, () => override, () => null);
  let crumbs = breadcrumbFor(pathname);
  if (ov && ov.path === pathname && ov.label) {
    crumbs = crumbs.includes(DETAIL_CRUMB) ? crumbs.map((c) => (c === DETAIL_CRUMB ? ov.label : c)) : [...crumbs, ov.label];
  }
  return (
    <nav aria-label="Joylashuv" className="min-w-0 flex items-center gap-1.5 text-[13px] text-ink-soft truncate">
      {crumbs.map((c, i) => (
        // Telefonda faqat oxirgisi (joriy sahifa) - tor panelda siqilib qolmasin
        <span
          key={c + i}
          className={i === crumbs.length - 1 ? "flex items-center gap-1.5 min-w-0" : "hidden sm:flex items-center gap-1.5 min-w-0"}
        >
          {i > 0 && (
            <span className="opacity-50 hidden sm:inline" aria-hidden>
              /
            </span>
          )}
          <span
            className={i === crumbs.length - 1 ? "font-semibold text-ink truncate" : "truncate"}
            aria-current={i === crumbs.length - 1 ? "page" : undefined}
          >
            {c}
          </span>
        </span>
      ))}
    </nav>
  );
}
