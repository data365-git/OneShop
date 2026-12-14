"use client";

import { useRef, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";

interface Tab {
  label: string;
  value: string;
  count?: number;
}

interface TabsProps {
  tabs: Tab[];
  active: string;
  onChange: (value: string) => void;
  variant?: "filled" | "outline";
  /** Tablar guruhi nomi (ekran o'quvchi uchun) */
  ariaLabel?: string;
}

const ACTIVE = "bg-inverse text-inverse-ink";

export default function Tabs({ tabs, active, onChange, variant = "filled", ariaLabel }: TabsProps) {
  const listRef = useRef<HTMLDivElement>(null);

  // Chap/o'ng strelka - qo'shni tab (WAI-ARIA tabs)
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const i = tabs.findIndex((t) => t.value === active);
    let next = -1;
    if (e.key === "ArrowRight") next = (i + 1) % tabs.length;
    else if (e.key === "ArrowLeft") next = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    if (next < 0) return;
    e.preventDefault();
    onChange(tabs[next].value);
    listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }

  return (
    <div ref={listRef} role="tablist" aria-label={ariaLabel} onKeyDown={onKeyDown} className="flex items-center gap-1 flex-wrap">
      {tabs.map((tab) => {
        const on = active === tab.value;
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(tab.value)}
            className={cn(
              "px-3 py-1.5 min-h-8 rounded-lg text-[13px] font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-primary/50",
              on
                ? ACTIVE
                : variant === "filled"
                  ? "text-ink-soft hover:text-ink hover:bg-panel-2"
                  : "border border-border bg-panel text-ink-soft hover:bg-panel-2"
            )}
          >
            {tab.label}
            {tab.count !== undefined && <span className="ml-1.5 text-xs opacity-80">({tab.count})</span>}
          </button>
        );
      })}
    </div>
  );
}
