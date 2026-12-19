"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Check, Search, X } from "lucide-react";
import { looksLikePhone, phoneMatches } from "@/lib/phone-search-core";
import { cn } from "@/lib/utils";
import { useAnchoredMenu } from "./use-anchored-menu";
import { caretToEnd, typeaheadChar } from "./use-client-search";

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
  /** Tugma id'si (label htmlFor va xatoda fokus uchun) */
  id?: string;
  /** Xato maydon: qizil chegara va aria-invalid */
  invalid?: boolean;
  /** Hech narsa topilmasa pastida "+ Yangi ..." tugmasi chiqadi; yozilgan matn beriladi */
  onCreate?: (text: string) => void;
  /** onCreate tugmasi matni (sukut: "Yangi qo'shish") */
  createLabel?: string;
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
  id,
  invalid,
  onCreate,
  createLabel = "Yangi qo'shish",
}: Props) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  // Qaysi ota variantlar ochiq (ichidagilar ko'rinadi)
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  // Strelkalar bilan tanlanayotgan variant (ko'rinayotganlar ichidagi tartib raqami)
  const [active, setActive] = useState(-1);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const baseId = useId();
  const listId = `${baseId}-list`;
  const optId = (i: number) => `${baseId}-opt-${i}`;

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // Faqat ro'yxat yopiladi - ota oyna (Modal) ochiq qoladi
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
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
      ? options.filter(
          (o) =>
            `${o.label} ${o.hint ?? ""} ${o.group ?? ""}`.toLowerCase().includes(needle) ||
            (looksLikePhone(needle) && phoneMatches(o.hint, needle))
        )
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

  useAnchoredMenu(open, triggerRef, menuRef, [visible.length], 320);

  // Faol variant ko'rinib tursin
  useEffect(() => {
    if (!open || active < 0) return;
    document.getElementById(optId(active))?.scrollIntoView({ block: "nearest" });
    // optId - baseId'dan, o'zgarmaydi
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, active]);

  function pick(v: string) {
    onChange(v);
    setOpen(false);
    setQ("");
    setActive(-1);
    triggerRef.current?.focus();
  }

  function step(from: number, dir: 1 | -1) {
    for (let i = from + dir; i >= 0 && i < visible.length; i += dir) {
      if (!visible[i].disabled) return i;
    }
    return from;
  }

  const clearVisible = clearable && !!(value || freeTextValue);

  return (
    <div ref={ref} className="relative">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => {
          if (!open) {
            // Tanlangan ichki variant bo'lsa - uning otasi ochiq tursin
            const parent = options.find((o) => o.value === value)?.parent;
            setExpanded(parent ? new Set([parent]) : new Set());
            setActive(-1);
          }
          setOpen((o) => !o);
        }}
        onKeyDown={(e) => {
          // Combobox typeahead: yopiq tugmada harf yozilsa - ro'yxat ochiladi va
          // harf qidiruvga tushadi (fokus qidiruvga o'tadi)
          const ch = typeaheadChar(e) ?? (open && e.key === " " ? " " : null);
          if (ch) {
            e.preventDefault();
            if (open) {
              setQ((cur) => cur + ch);
              inputRef.current?.focus();
            } else {
              const parent = options.find((o) => o.value === value)?.parent;
              setExpanded(parent ? new Set([parent]) : new Set());
              setQ(ch);
              setActive(-1);
              setOpen(true);
            }
            return;
          }
          if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            setActive(-1);
            setOpen(true);
          }
        }}
        className={cn(
          "w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border bg-panel text-left text-sm transition border-border hover:border-primary/40",
          open && "border-primary ring-2 ring-primary/15",
          invalid && !open && "border-danger",
          className,
          clearVisible && "pr-14"
        )}
      >
        <span className={cn("truncate", !shown && "text-ink-soft")}>{shown || placeholder}</span>
        <ChevronDown size={15} className={cn("shrink-0 text-ink-soft transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {clearVisible && (
        // Alohida tugma (tugma ichida tugma bo'lmaydi), Tab bilan ham yetiladi
        <button
          type="button"
          aria-label="Tozalash"
          title="Tozalash"
          onClick={() => {
            onChange("");
            onFreeText?.("");
            triggerRef.current?.focus();
          }}
          className="absolute right-7 top-1/2 -translate-y-1/2 w-7 h-7 grid place-items-center rounded-lg text-ink-soft hover:text-ink hover:bg-panel-2"
        >
          <X size={14} aria-hidden />
        </button>
      )}
      {open && (
        <div
          ref={menuRef}
          style={{ position: "fixed", visibility: "hidden" }}
          className="z-[70] flex flex-col min-w-[220px] max-w-[min(420px,calc(100vw-16px))] overflow-hidden rounded-xl border border-border bg-panel shadow-pop animate-fadeIn"
        >
          <div className="flex items-center gap-2 px-3 py-2 border-b border-border">
            <Search size={14} className="text-ink-soft shrink-0" />
            <input
              ref={inputRef}
              onFocus={caretToEnd}
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setActive(-1);
              }}
              role="combobox"
              aria-expanded
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={active >= 0 ? optId(active) : undefined}
              aria-label={ariaLabel ? `${ariaLabel}: qidirish` : "Qidirish"}
              autoComplete="off"
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setActive((a) => step(a, 1));
                  return;
                }
                if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive((a) => (a <= 0 ? a : step(a, -1)));
                  return;
                }
                if (e.key === "Tab") {
                  setOpen(false);
                  return;
                }
                if (e.key === "Enter") {
                  e.preventDefault();
                  const chosen = active >= 0 ? visible[active] : undefined;
                  const first = chosen && !chosen.disabled ? chosen : filtered.find((o) => !o.disabled);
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
          <div ref={listRef} id={listId} role="listbox" aria-label={ariaLabel} className="min-h-0 flex-1 max-h-64 overflow-auto overscroll-contain py-1">
            {allowFreeText && q.trim() && !options.some((o) => o.label.toLowerCase() === q.trim().toLowerCase()) && (
              <button
                type="button"
                onClick={() => {
                  onFreeText?.(q.trim());
                  onChange("");
                  setOpen(false);
                  setQ("");
                }}
                className="w-full px-3 py-2 text-sm text-left text-primary hover:bg-panel-2"
              >
                + &quot;{q.trim()}&quot; deb yozish
              </button>
            )}
            {filtered.length === 0 && !(allowFreeText && q.trim()) && (
              <p className="px-3 py-2 text-sm text-ink-soft">Topilmadi</p>
            )}
            {onCreate && filtered.length === 0 && (
              <button
                type="button"
                onClick={() => {
                  const text = q.trim();
                  setOpen(false);
                  setQ("");
                  onCreate(text);
                }}
                className="w-full px-3 py-2 text-sm text-left font-semibold text-primary hover:bg-panel-2 border-t border-border"
              >
                + {createLabel}
                {q.trim() ? `: "${q.trim()}"` : ""}
              </button>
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
                      o.value === value ? "bg-primary/8 text-primary font-medium" : "hover:bg-panel-2 text-ink",
                      i === active && (o.value === value ? "bg-accent-soft" : "bg-panel-2")
                    )}
                  >
                    <button
                      type="button"
                      id={optId(i)}
                      role="option"
                      aria-selected={o.value === value}
                      aria-disabled={o.disabled || undefined}
                      tabIndex={-1}
                      disabled={o.disabled}
                      onMouseEnter={() => !o.disabled && setActive(i)}
                      onMouseDown={(e) => e.preventDefault()}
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
                        tabIndex={-1}
                        onMouseDown={(e) => e.preventDefault()}
                        className="shrink-0 mr-1.5 inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs text-ink-soft hover:bg-panel-2 hover:text-ink"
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
