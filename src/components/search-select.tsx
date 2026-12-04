"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Check, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SearchOption {
  value: string;
  label: string;
  hint?: string;
  group?: string;
  disabled?: boolean;
  /** Ichki variant (masalan subkategoriya): ota variantning value'si */
  parent?: string;
  /** Ota ichida ko'rsatiladigan qisqa nom (to'liq label tanlanganda ko'rinadi) */
  short?: string;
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
  // Qaysi ota variantlar ochiq (ichidagilar ko'rinadi)
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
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

  const childCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const o of options) if (o.parent) m.set(o.parent, (m.get(o.parent) ?? 0) + 1);
    return m;
  }, [options]);
  const searching = q.trim() !== "";
  // Qidirilmayotganda: ichki variantlar faqat otasi ochiq bo'lsa ko'rinadi
  const visible = searching ? filtered : filtered.filter((o) => !o.parent || expanded.has(o.parent));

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
        onClick={() => {
          if (!open) {
            // Tanlangan ichki variant bo'lsa - uning otasi ochiq tursin
            const parent = options.find((o) => o.value === value)?.parent;
            setExpanded(parent ? new Set([parent]) : new Set());
          }
          setOpen((o) => !o);
        }}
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
            {visible.map((o, i) => {
              const header = o.group && o.group !== visible[i - 1]?.group ? o.group : null;
              const kids = searching ? 0 : (childCount.get(o.value) ?? 0);
              const isOpen = expanded.has(o.value);
              const nested = !searching && !!o.parent;
              return (
                <div key={o.value}>
                  {header && (
                    <p className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-ink-soft">{header}</p>
                  )}
                  <div
                    className={cn(
                      "flex items-center transition",
                      o.value === value ? "bg-primary/8 text-primary font-medium" : "hover:bg-gray-50 text-ink"
                    )}
                  >
                    <button
                      type="button"
                      disabled={o.disabled}
                      onClick={() => pick(o.value)}
                      className={cn(
                        "flex-1 min-w-0 flex items-center justify-between gap-2 py-2 pr-2 text-sm text-left disabled:opacity-40",
                        nested ? "pl-8" : "pl-3"
                      )}
                    >
                      <span className="truncate">
                        {nested && <span className="text-ink-soft mr-1.5">-</span>}
                        {nested ? (o.short ?? o.label) : o.label}
                        {o.hint && <span className="ml-1.5 text-xs text-ink-soft">{o.hint}</span>}
                      </span>
                      {o.value === value && <Check size={14} className="shrink-0" />}
                    </button>
                    {kids > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpanded((s) => {
                            const n = new Set(s);
                            if (n.has(o.value)) n.delete(o.value);
                            else n.add(o.value);
                            return n;
                          })
                        }
                        aria-expanded={isOpen}
                        aria-label={`${isOpen ? "Yopish" : "Ochish"}: ${o.label}`}
                        title={isOpen ? "Yopish" : `Ichidagilar (${kids})`}
                        className="shrink-0 mr-1.5 inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs text-ink-soft hover:bg-gray-100 hover:text-ink"
                      >
                        {kids}
                        <ChevronRight size={14} className={cn("transition-transform", isOpen && "rotate-90")} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
