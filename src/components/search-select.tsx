"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Check, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SearchOption {
  value: string;
  label: string;
  hint?: string;
  group?: string;
  disabled?: boolean;
}

interface Props {
  value: string;
  onChange: (value: string) => void;
  options: SearchOption[];
  placeholder?: string;
  /** Ro'yxatda yo'q matnni ham qabul qilish ("+ ... deb yozish") */
  allowFreeText?: boolean;
  onFreeText?: (text: string) => void;
  freeTextValue?: string;
  clearable?: boolean;
  className?: string;
  ariaLabel?: string;
}

// Uzun ro'yxatlar (kontragent, kategoriya) uchun qidiruvli tanlov.
export default function SearchSelect({
  value,
  onChange,
  options,
  placeholder = "Tanlang...",
  allowFreeText,
  onFreeText,
  freeTextValue,
  clearable,
  className,
  ariaLabel,
}: Props) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey, true);
    setTimeout(() => inputRef.current?.focus(), 0);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = needle
      ? options.filter((o) => `${o.label} ${o.hint ?? ""} ${o.group ?? ""}`.toLowerCase().includes(needle))
      : options;
    return list.slice(0, 200);
  }, [options, q]);

  const selected = options.find((o) => o.value === value);
  const shown = selected?.label ?? (freeTextValue || "");

  function pick(v: string) {
    onChange(v);
    setOpen(false);
    setQ("");
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={ariaLabel}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border bg-panel text-left text-sm transition border-border hover:border-primary/40",
          open && "border-primary ring-2 ring-primary/15",
          className
        )}
      >
        <span className={cn("truncate", !shown && "text-ink-soft")}>{shown || placeholder}</span>
        <span className="flex items-center gap-1 shrink-0">
          {clearable && (value || freeTextValue) && (
            <span
              role="button"
              tabIndex={-1}
              aria-label="Tozalash"
              onClick={(e) => {
                e.stopPropagation();
                onChange("");
                onFreeText?.("");
              }}
              className="p-0.5 rounded hover:bg-gray-100 text-ink-soft"
            >
              <X size={13} />
            </span>
          )}
          <ChevronDown size={15} className={cn("text-ink-soft transition-transform", open && "rotate-180")} />
        </span>
      </button>
      {open && (
        <div className="absolute z-40 mt-1.5 w-full min-w-[220px] rounded-xl border border-border bg-panel shadow-lg animate-fadeIn">
          <div className="flex items-center gap-2 px-3 py-2 border-b border-border">
            <Search size={14} className="text-ink-soft shrink-0" />
            <input
              ref={inputRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  const first = filtered.find((o) => !o.disabled);
                  if (first) pick(first.value);
                  else if (allowFreeText && q.trim()) {
                    onFreeText?.(q.trim());
                    onChange("");
                    setOpen(false);
                    setQ("");
                  }
                }
              }}
              placeholder="Qidirish..."
              className="w-full bg-transparent text-sm outline-none"
            />
          </div>
          <div className="max-h-64 overflow-auto py-1">
            {allowFreeText && q.trim() && !options.some((o) => o.label.toLowerCase() === q.trim().toLowerCase()) && (
              <button
                type="button"
                onClick={() => {
                  onFreeText?.(q.trim());
                  onChange("");
                  setOpen(false);
                  setQ("");
                }}
                className="w-full px-3 py-2 text-sm text-left text-primary hover:bg-primary/5"
              >
                + &quot;{q.trim()}&quot; deb yozish
              </button>
            )}
            {filtered.length === 0 && !(allowFreeText && q.trim()) && (
              <p className="px-3 py-2 text-sm text-ink-soft">Topilmadi</p>
            )}
            {filtered.map((o, i) => {
              const header = o.group && o.group !== filtered[i - 1]?.group ? o.group : null;
              return (
                <div key={o.value}>
                  {header && (
                    <p className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-ink-soft">{header}</p>
                  )}
                  <button
                    type="button"
                    disabled={o.disabled}
                    onClick={() => pick(o.value)}
                    className={cn(
                      "w-full flex items-center justify-between gap-2 px-3 py-2 text-sm text-left transition disabled:opacity-40",
                      o.value === value ? "bg-primary/8 text-primary font-medium" : "hover:bg-gray-50 text-ink"
                    )}
                  >
                    <span className="truncate">
                      {o.label}
                      {o.hint && <span className="ml-1.5 text-xs text-ink-soft">{o.hint}</span>}
                    </span>
                    {o.value === value && <Check size={14} className="shrink-0" />}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
