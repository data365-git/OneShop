"use client";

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
}

export default function Tabs({ tabs, active, onChange, variant = "filled" }: TabsProps) {
  return (
    <div className="flex items-center gap-1 flex-wrap">
      {tabs.map((tab) => (
        <button
          key={tab.value}
          onClick={() => onChange(tab.value)}
          className={cn(
            "px-3 py-1.5 rounded-lg text-[13px] font-semibold transition-colors",
            active === tab.value
              ? "bg-[#0f172a] text-white dark:bg-slate-800 dark:text-[#0f172a]"
              : variant === "filled"
                ? "text-slate-600 hover:text-ink hover:bg-slate-100"
                : "border border-border bg-panel text-slate-600 hover:bg-panel-2"
          )}
        >
          {tab.label}
          {tab.count !== undefined && (
            <span className="ml-1.5 text-xs opacity-80">({tab.count})</span>
          )}
        </button>
      ))}
    </div>
  );
}
