"use client";

import { ChevronDown, Loader2, Search, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import DatePicker from "./date-picker";
import { hasOpenLayer } from "./use-focus-trap";

// Filtr qurilish bloklari (docs/dizayn.md, «Filtrlar»): qidiruv + «Filtrlar»
// tugmasi -> ochiladigan panel -> yopilganda faol filtrlar belgilari.

/** Panel ichidagi select / matn maydoni */
export const FILTER_INPUT =
  "w-full px-3 py-2.5 rounded-xl border border-border bg-panel text-[13px] font-medium text-ink focus:outline-none focus:ring-2 focus:ring-primary";

/** Sahifa tepasidagi qidiruv - filtr tugmasi yonida */
export const FILTER_SEARCH =
  "w-full h-10 pl-10 pr-10 rounded-xl border border-border bg-panel-2 text-[13px] font-medium text-ink placeholder:text-ink-soft focus:bg-panel focus:outline-none focus:ring-2 focus:ring-primary transition-colors";

export function SearchBox({
  value,
  onChange,
  placeholder = "Qidirish...",
  pending,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  /** Natija kutilmoqda - o'ng tomonda aylanuvchi belgi */
  pending?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="relative flex-1 min-w-0">
      <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-soft pointer-events-none" aria-hidden />
      <input
        ref={inputRef}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        aria-busy={pending || undefined}
        autoComplete="off"
        spellCheck={false}
        className={cn(FILTER_SEARCH, "[&::-webkit-search-cancel-button]:appearance-none")}
      />
      <span className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center">
        {pending ? (
          <span className="w-8 h-8 grid place-items-center text-primary" role="status" aria-label="Qidirilmoqda">
            <Loader2 size={16} className="animate-spin" aria-hidden />
          </span>
        ) : value ? (
          <button
            type="button"
            onClick={() => {
              onChange("");
              inputRef.current?.focus();
            }}
            aria-label="Qidiruvni tozalash"
            title="Tozalash"
            className="w-8 h-8 grid place-items-center rounded-lg text-ink-soft hover:text-ink hover:bg-panel-2"
          >
            <X size={15} aria-hidden />
          </button>
        ) : null}
      </span>
    </div>
  );
}

/** «Filtrlar» tugmasi: panelni ochadi, faol filtrlar sonini ko'rsatadi */
export function FilterButton({ open, activeCount, onToggle }: { open: boolean; activeCount: number; onToggle: () => void }) {
  const on = open || activeCount > 0;
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      title="Filtrlar"
      aria-label="Filtrlar"
      className={cn(
        "relative h-10 px-3 rounded-xl border text-[13px] font-bold flex items-center gap-1.5 shrink-0 transition-colors",
        on ? "bg-blue-50 border-blue-200 text-blue-700" : "bg-panel border-border text-ink hover:bg-panel-2"
      )}
    >
      <SlidersHorizontal size={16} className="text-primary" aria-hidden />
      <span className="hidden sm:inline">Filtrlar</span>
      {activeCount > 0 && (
        <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-primary text-white text-[10px] font-extrabold grid place-items-center ring-2 ring-panel tabular-nums">
          {activeCount}
        </span>
      )}
    </button>
  );
}

/** Panel ichidagi bitta band: sarlavha + boshqaruv */
export function FilterField({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={cn("min-w-0", wide && "sm:col-span-2")}>
      <span className="block text-[11px] font-bold text-ink-soft mb-1">{label}</span>
      {children}
    </div>
  );
}

/** Ko'p tanlov - tugmalar (variant kam). Bo'sh tanlov = «hammasi» */
export function FilterMulti({
  label,
  options,
  selected,
  onChange,
}: {
  label: string;
  options: { value: string; label: string }[];
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  const toggle = (v: string) => onChange(selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v]);
  return (
    <div role="group" aria-label={label} className="min-w-0 sm:col-span-2">
      <span className="block text-[11px] font-bold text-ink-soft mb-1">{label}</span>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => {
          const on = selected.includes(o.value);
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(o.value)}
              className={cn(
                "px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors",
                on ? "bg-primary border-primary text-white" : "bg-panel border-border text-ink hover:bg-panel-2"
              )}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Ko'p tanlov - ochiladigan ro'yxat (variant ko'p), ichida qidiruv */
export function FilterDropdown({
  label,
  options,
  selected,
  onChange,
  allLabel = "Hammasi",
}: {
  label: string;
  options: { value: string; label: string }[];
  selected: string[];
  onChange: (next: string[]) => void;
  allLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    // Esc faqat ro'yxatni yopadi (ota panel yoki oyna ochiq qoladi)
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);
  const q = query.trim().toLowerCase();
  const shown = q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options;
  const toggle = (v: string) => onChange(selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v]);
  const summary =
    selected.length === 0
      ? allLabel
      : selected.length === 1
        ? options.find((o) => o.value === selected[0])?.label ?? "1 ta"
        : `${selected.length} ta tanlangan`;
  return (
    <div ref={ref} className="relative min-w-0">
      <span className="block text-[11px] font-bold text-ink-soft mb-1">{label}</span>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn(
          "w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border bg-panel text-[13px] font-medium text-left",
          selected.length ? "border-blue-200 text-blue-700" : "border-border text-ink"
        )}
      >
        <span className="truncate">{summary}</span>
        <ChevronDown size={16} className={cn("shrink-0 text-ink-soft transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div className="absolute z-40 mt-1 w-full min-w-[220px] rounded-xl border border-border bg-panel shadow-pop animate-fadeIn">
          {options.length > 7 && (
            <div className="p-2 border-b border-border">
              <div className="relative">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-soft" aria-hidden />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Qidirish"
                  aria-label={`${label}: qidirish`}
                  className="w-full pl-8 pr-2 py-1.5 rounded-lg border border-border bg-panel text-xs"
                />
              </div>
            </div>
          )}
          <div className="flex items-center justify-between px-2 py-1.5 border-b border-border">
            <button
              type="button"
              onClick={() => onChange(options.map((o) => o.value))}
              className="text-[11px] font-bold px-2 py-1 rounded-lg text-primary hover:bg-blue-50"
            >
              Hammasini tanlash
            </button>
            {selected.length > 0 && (
              <button type="button" onClick={() => onChange([])} className="text-[11px] font-bold px-2 py-1 rounded-lg text-ink-soft hover:bg-slate-100">
                Tozalash
              </button>
            )}
          </div>
          <ul role="listbox" aria-multiselectable aria-label={label} className="max-h-64 overflow-y-auto p-1">
            {shown.map((o) => (
              <li key={o.value}>
                <label className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs font-semibold text-ink hover:bg-panel-2 cursor-pointer">
                  <input type="checkbox" checked={selected.includes(o.value)} onChange={() => toggle(o.value)} className="accent-[var(--c-primary)]" />
                  <span className="truncate">{o.label}</span>
                </label>
              </li>
            ))}
            {shown.length === 0 && <li className="px-2 py-2 text-xs text-ink-soft">Topilmadi</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Son oralig'i («dan» - «gacha»): bo'sh qator - chegara yo'q */
export interface FilterRangeValue {
  min: string;
  max: string;
}
export const NO_RANGE: FilterRangeValue = { min: "", max: "" };

export function rangeBound(value: string): number | null {
  if (value.trim() === "") return null;
  const n = Number(value.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

export function inRange(value: number, range: FilterRangeValue): boolean {
  const min = rangeBound(range.min);
  const max = rangeBound(range.max);
  if (min !== null && value < min) return false;
  if (max !== null && value > max) return false;
  return true;
}

export function rangeActive(range: FilterRangeValue): boolean {
  return rangeBound(range.min) !== null || rangeBound(range.max) !== null;
}

/** Belgi uchun: «Summa: 100 000 - 500 000» */
export function rangeLabel(label: string, range: FilterRangeValue, unit = ""): string {
  const min = rangeBound(range.min);
  const max = rangeBound(range.max);
  const fmt = (n: number) => `${n.toLocaleString("ru-RU")}${unit ? ` ${unit}` : ""}`;
  if (min !== null && max !== null) return `${label}: ${fmt(min)} - ${fmt(max)}`;
  if (min !== null) return `${label}: ${fmt(min)} dan`;
  return `${label}: ${fmt(max ?? 0)} gacha`;
}

export function FilterRange({
  label,
  value,
  onChange,
  unit,
  debounceMs = 400,
}: {
  label: string;
  value: FilterRangeValue;
  onChange: (next: FilterRangeValue) => void;
  unit?: string;
  /** Har harfda emas, yozish to'xtagach yuboriladi (0 - darhol) */
  debounceMs?: number;
}) {
  const [local, setLocal] = useState(value);
  // Oxirgi yuborilgan qiymat: URL shu qiymat bilan qaytsa, shu orada
  // yozilgan yangi raqamlar ustidan yozib yuborilmaydi
  const [sent, setSent] = useState(value);
  // Tashqaridan o'zgarsa (Tozalash, belgi olib tashlandi) - maydon ham
  const [prev, setPrev] = useState(value);
  if (prev.min !== value.min || prev.max !== value.max) {
    setPrev(value);
    if (value.min !== sent.min || value.max !== sent.max) {
      setLocal(value);
      setSent(value);
    }
  }
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });
  useEffect(() => {
    if (debounceMs <= 0 || (local.min === sent.min && local.max === sent.max)) return;
    const t = setTimeout(() => {
      setSent(local);
      onChangeRef.current(local);
    }, debounceMs);
    return () => clearTimeout(t);
  }, [local, sent, debounceMs]);

  function edit(next: FilterRangeValue) {
    setLocal(next);
    if (debounceMs <= 0) {
      setSent(next);
      onChange(next);
    }
  }

  return (
    <div role="group" aria-label={label} className="min-w-0">
      <span className="block text-[11px] font-bold text-ink-soft mb-1">
        {label}
        {unit && <span className="font-semibold"> ({unit})</span>}
      </span>
      <div className="flex items-center gap-2">
        <input
          inputMode="decimal"
          placeholder="dan"
          aria-label={`${label}: dan`}
          value={local.min}
          onChange={(e) => edit({ ...local, min: e.target.value })}
          className={FILTER_INPUT}
        />
        <span className="text-ink-soft text-xs font-bold" aria-hidden>
          -
        </span>
        <input
          inputMode="decimal"
          placeholder="gacha"
          aria-label={`${label}: gacha`}
          value={local.max}
          onChange={(e) => edit({ ...local, max: e.target.value })}
          className={FILTER_INPUT}
        />
      </div>
    </div>
  );
}

/** Sana oralig'i: «dan» / «gacha» + tezkor tugmalar. Qiymat - `YYYY-MM-DD` */
export interface FilterDates {
  from: string;
  to: string;
}
export const NO_DATES: FilterDates = { from: "", to: "" };

// Toshkent vaqti bo'yicha bugungi sana (UTC+5, yozgi vaqt yo'q)
function tashkentToday(now = new Date()): Date {
  return new Date(now.getTime() + 5 * 3600_000);
}
const iso = (d: Date) => d.toISOString().slice(0, 10);

export function datePreset(kind: "today" | "week" | "month", now = new Date()): FilterDates {
  const t = tashkentToday(now);
  const today = iso(t);
  if (kind === "today") return { from: today, to: today };
  if (kind === "week") {
    const monday = new Date(t);
    monday.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
    return { from: iso(monday), to: today };
  }
  return { from: `${today.slice(0, 8)}01`, to: today };
}

export function datesLabel(label: string, value: FilterDates): string {
  const dot = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
  if (value.from && value.to) {
    return value.from === value.to ? `${label}: ${dot(value.from)}` : `${label}: ${dot(value.from)} - ${dot(value.to)}`;
  }
  if (value.from) return `${label}: ${dot(value.from)} dan`;
  return `${label}: ${dot(value.to)} gacha`;
}

export function FilterDateRange({
  label,
  value,
  onChange,
}: {
  label: string;
  value: FilterDates;
  onChange: (next: FilterDates) => void;
}) {
  const presets: { kind: "today" | "week" | "month"; text: string }[] = [
    { kind: "today", text: "Bugun" },
    { kind: "week", text: "Bu hafta" },
    { kind: "month", text: "Bu oy" },
  ];
  return (
    <div role="group" aria-label={label} className="min-w-0 sm:col-span-2">
      <span className="block text-[11px] font-bold text-ink-soft mb-1">{label}</span>
      <div className="flex flex-wrap items-center gap-2">
        <DatePicker value={value.from} onChange={(v) => onChange({ ...value, from: v })} ariaLabel={`${label}: dan`} />
        <span className="text-ink-soft text-xs font-bold" aria-hidden>
          -
        </span>
        <DatePicker value={value.to} onChange={(v) => onChange({ ...value, to: v })} ariaLabel={`${label}: gacha`} />
        {presets.map((p) => {
          const on = (() => {
            const d = datePreset(p.kind);
            return d.from === value.from && d.to === value.to;
          })();
          return (
            <button
              key={p.kind}
              type="button"
              onClick={() => onChange(datePreset(p.kind))}
              className={cn(
                "px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition-colors",
                on ? "bg-blue-50 border-blue-200 text-blue-700" : "bg-panel border-border text-ink hover:bg-panel-2"
              )}
            >
              {p.text}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Ochiladigan «Filtrlar» paneli */
export function FilterPanel({
  activeCount,
  onReset,
  onClose,
  children,
}: {
  activeCount: number;
  onReset: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Ichidagi ro'yxat yoki ustidagi oyna Esc'ni o'zi oladi
      if (e.key === "Escape" && !e.defaultPrevented && !hasOpenLayer()) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div role="region" aria-label="Filtrlar" className="panel p-4 md:p-5 space-y-4 shadow-pop animate-fadeIn">
      <div className="flex items-center justify-between pb-3 border-b border-border">
        <div className="flex items-center gap-2">
          <SlidersHorizontal size={16} className="text-primary" aria-hidden />
          <h4 className="text-xs font-extrabold uppercase tracking-wider text-ink">Filtrlar</h4>
          {activeCount > 0 && <span className="chip bg-blue-50 text-blue-700">{activeCount} ta faol</span>}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Yopish"
          title="Yopish"
          className="w-8 h-8 rounded-lg grid place-items-center text-ink-soft hover:text-ink hover:bg-slate-100"
        >
          <X size={16} aria-hidden />
        </button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">{children}</div>
      <div className="pt-3 border-t border-border flex items-center justify-between">
        <button type="button" onClick={onReset} className="text-xs font-bold px-3 py-2 rounded-xl text-ink-soft hover:text-ink hover:bg-slate-100">
          Tozalash
        </button>
        <button type="button" onClick={onClose} className="btn-primary px-6">
          Yopish
        </button>
      </div>
    </div>
  );
}

export interface FilterChip {
  key: string;
  label: string;
  onRemove: () => void;
}

/** Panel yopiq paytda - faol filtrlar belgilari (× bilan bittalab olinadi) */
export function FilterChips({ chips, onReset }: { chips: FilterChip[]; onReset: () => void }) {
  if (chips.length === 0) return null;
  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      <span className="text-[11px] font-bold text-ink-soft">Faol filtrlar:</span>
      {chips.map((c) => (
        <span key={c.key} className="chip bg-blue-50 text-blue-700 pr-1">
          {c.label}
          <button
            type="button"
            onClick={c.onRemove}
            aria-label={`Olib tashlash: ${c.label}`}
            title="Olib tashlash"
            className="w-5 h-5 -my-1 grid place-items-center rounded-full hover:bg-blue-100"
          >
            <X size={11} strokeWidth={3} aria-hidden />
          </button>
        </span>
      ))}
      <button type="button" onClick={onReset} className="text-[11px] underline ml-1 font-semibold text-ink-soft hover:text-ink">
        Hammasini tozalash
      </button>
    </div>
  );
}
