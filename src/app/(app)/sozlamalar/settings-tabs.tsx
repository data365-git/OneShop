"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface SettingsTab {
  id: string;
  label: string;
  /** Shu tab ichidagi bo'lim `id`lari - `#kategoriyalar` kabi havolalar tegishli tabni ochadi */
  anchors: string[];
  content: ReactNode;
}

// Sozlamalar bo'limlari tablarga bo'lingan. Tanlangan tab URL `#hash` da saqlanadi,
// shuning uchun eski `#kurs`, `#omborlar` havolalari va sahifani yangilash ishlayveradi.
// Barcha panellar server tomonda tayyorlanadi, faqat tanlangani ko'rinadi.
export default function SettingsTabs({ tabs }: { tabs: SettingsTab[] }) {
  const [active, setActive] = useState(tabs[0]!.id);
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  const fromHash = useCallback(
    (scroll: boolean) => {
      const h = decodeURIComponent(window.location.hash.replace(/^#/, ""));
      if (!h) return;
      const tab = tabs.find((t) => t.id === h || t.anchors.includes(h));
      if (!tab) return;
      setActive(tab.id);
      if (scroll && h !== tab.id) {
        requestAnimationFrame(() => document.getElementById(h)?.scrollIntoView({ block: "start" }));
      }
    },
    [tabs]
  );

  useEffect(() => {
    // Hash birinchi chizishdan keyin o'qiladi (server va brauzer HTML i mos tushsin)
    const raf = requestAnimationFrame(() => fromHash(true));
    const onHash = () => fromHash(true);
    window.addEventListener("hashchange", onHash);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("hashchange", onHash);
    };
  }, [fromHash]);

  const select = (id: string, focus = false) => {
    setActive(id);
    // Qidiruv va sahifalash parametrlari saqlanadi, faqat hash almashadi
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#${id}`);
    if (focus) refs.current[id]?.focus();
  };

  const onKey = (e: React.KeyboardEvent, i: number) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const n = tabs.length;
    const next = e.key === "Home" ? 0 : e.key === "End" ? n - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + n) % n;
    select(tabs[next]!.id, true);
  };

  return (
    <div>
      <div role="tablist" aria-label="Sozlamalar bo'limlari" className="flex gap-1 overflow-x-auto mb-4 -mx-4 px-4 md:mx-0 md:px-0 border-b border-border">
        {tabs.map((t, i) => {
          const on = t.id === active;
          return (
            <button
              key={t.id}
              ref={(el) => {
                refs.current[t.id] = el;
              }}
              type="button"
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={on}
              aria-controls={`panel-${t.id}`}
              tabIndex={on ? 0 : -1}
              onClick={() => select(t.id)}
              onKeyDown={(e) => onKey(e, i)}
              className={cn(
                "px-3.5 min-h-10 inline-flex items-center whitespace-nowrap text-[13px] font-semibold border-b-2 -mb-px transition-colors",
                on ? "border-primary text-primary" : "border-transparent text-ink-soft hover:text-ink"
              )}
            >
              {t.label}
            </button>
          );
        })}
      </div>
      {tabs.map((t) => (
        <div key={t.id} role="tabpanel" id={`panel-${t.id}`} aria-labelledby={`tab-${t.id}`} hidden={t.id !== active}>
          <div className="grid grid-cols-1 gap-4">{t.content}</div>
        </div>
      ))}
    </div>
  );
}
