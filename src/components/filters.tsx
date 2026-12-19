"use client";

import { ChevronDown, Loader2, Plus, Search, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import DatePicker from "./date-picker";
import { hasOpenLayer } from "./use-focus-trap";
import { currentYear, datePreset, matchQuarter, matchYear, quarterRange, validDates, yearRange, type FilterDates } from "@/lib/date-presets";

// Filtr qurilish bloklari (docs/dizayn.md, «Filtrlar»): qidiruv + «Filtrlar»
// tugmasi -> ochiladigan panel -> yopilganda faol filtrlar belgilari.

/** Panel ichidagi select / matn maydoni */
export const FILTER_INPUT =
  "w-full px-3 py-2.5 rounded-xl border border-border bg-panel text-[13px] font-medium text-ink focus:outline-none focus:ring-2 focus:ring-primary";

/** Sahifa tepasidagi qidiruv - filtr tugmasi yonida */
export const FILTER_SEARCH =
  "w-full h-10 pl-10 pr-10 rounded-xl border border-border bg-panel-2 text-[13px] font-medium text-ink placeholder:text-ink-soft focus:bg-panel focus:outline-none focus:ring-2 focus:ring-primary transition-colors";

/** FilterBar ichidagi qidiruv: ramkasiz (ramka butun panelda) */
export const FILTER_SEARCH_BARE =
  "w-full h-10 pl-10 pr-10 bg-transparent text-[13px] font-medium text-ink placeholder:text-ink-soft focus:outline-none";

export function SearchBox({
  value,
  onChange,
  placeholder = "Qidirish...",
  pending,
  bare,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  /** Natija kutilmoqda - o'ng tomonda aylanuvchi belgi */
  pending?: boolean;
  /** FilterBar ichida: o'z ramkasi yo'q (ramka FilterBar'da) */
  bare?: boolean;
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
        className={cn(bare ? FILTER_SEARCH_BARE : FILTER_SEARCH, "[&::-webkit-search-cancel-button]:appearance-none")}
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
export function FilterButton({
  open,
  activeCount,
  onToggle,
  bare,
}: {
  open: boolean;
  activeCount: number;
  onToggle: () => void;
  /** FilterBar ichida: qidiruv bilan bitta ramkada */
  bare?: boolean;
}) {
  const on = open || activeCount > 0;
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      title="Filtrlar"
      aria-label="Filtrlar"
      data-filter-toggle
      className={cn(
        "relative h-10 px-3 text-[13px] font-bold flex items-center gap-1.5 shrink-0 transition-colors",
        bare ? "border-l border-border" : "rounded-xl border",
        on
          ? "bg-blue-50 border-blue-200 text-blue-700"
          : bare
            ? "bg-panel text-ink hover:bg-panel-2"
            : "bg-panel border-border text-ink hover:bg-panel-2"
      )}
    >
      <SlidersHorizontal size={16} className="text-primary" aria-hidden />
      {activeCount > 0 && (
        <span className={cn("absolute min-w-[18px] h-[18px] px-1 rounded-full bg-primary text-white text-[10px] font-extrabold grid place-items-center ring-2 ring-panel tabular-nums", bare ? "top-0.5 right-0.5" : "-top-1.5 -right-1.5")}>
          {activeCount}
        </span>
      )}
    </button>
  );
}

/**
 * Qidiruv + «Filtrlar» bitta ixcham ramkada (data-platforma uslubi). Hamma ro'yxat
 * sahifasida bir xil joyda: tepada, chapda. `children` - o'ng tomondagi tugmalar (⚙ va h.k.).
 */
export function FilterBar({
  value,
  onChange,
  placeholder,
  pending,
  filter,
  children,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  pending?: boolean;
  filter?: { open: boolean; activeCount: number; onToggle: () => void };
  children?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-2" data-filter-bar>
      <div className="flex flex-1 min-w-0 max-w-[560px] items-stretch h-10 rounded-xl border border-border bg-panel overflow-hidden focus-within:ring-2 focus-within:ring-primary transition-shadow">
        <SearchBox value={value} onChange={onChange} placeholder={placeholder} pending={pending} bare />
        {filter && <FilterButton bare open={filter.open} activeCount={filter.activeCount} onToggle={filter.onToggle} />}
      </div>
      {children}
    </div>
  );
}

/** «Filtr qo'shish»: tayyor maydonlar ro'yxati; tanlangani panelga qo'shiladi */
export function AddFilterMenu({
  options,
  onPick,
}: {
  options: { key: string; label: string }[];
  onPick: (key: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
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
  if (options.length === 0) return null;
  return (
    <div ref={ref} className="relative sm:col-span-2" data-add-filter>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-dashed border-border text-[13px] font-bold text-primary hover:bg-accent-soft transition-colors"
      >
        <Plus size={15} aria-hidden /> Filtr qo&apos;shish
      </button>
      {open && (
        <ul role="menu" className="absolute z-40 mt-1 min-w-[220px] max-h-64 overflow-y-auto rounded-xl border border-border bg-panel shadow-pop p-1 animate-fadeIn">
          {options.map((o) => (
            <li key={o.key} role="none">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onPick(o.key);
                  setOpen(false);
                }}
                className="w-full text-left px-3 py-2 rounded-lg text-[13px] font-semibold text-ink hover:bg-panel-2"
              >
                {o.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Panelga qo'shilgan filtr maydoni: ustida «olib tashlash» tugmasi */
export function RemovableFilter({
  label,
  onRemove,
  wide,
  children,
}: {
  label: string;
  onRemove: () => void;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={cn("relative min-w-0 rounded-xl border border-border p-2.5 pr-9", wide && "sm:col-span-2")} data-filter-field>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Filtrni olib tashlash: ${label}`}
        title="Olib tashlash"
        className="absolute top-1.5 right-1.5 w-7 h-7 grid place-items-center rounded-lg text-ink-soft hover:text-ink hover:bg-panel-2"
      >
        <X size={14} aria-hidden />
      </button>
      {children}
    </div>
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

/** Sana oralig'i: «dan» / «gacha» + tezkor tugmalar (bugun, hafta, oy, kvartal, yil). Qiymat - `YYYY-MM-DD` */
export type { FilterDates } from "@/lib/date-presets";
export { NO_DATES, datePreset, datesLabel } from "@/lib/date-presets";

const PRESET_BTN = "px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition-colors";
const presetCls = (on: boolean) => cn(PRESET_BTN, on ? "bg-blue-50 border-blue-200 text-blue-700" : "bg-panel border-border text-ink hover:bg-panel-2");

export function FilterDateRange({
  label,
  value,
  onChange,
  basic = true,
}: {
  label: string;
  value: FilterDates;
  onChange: (next: FilterDates) => void;
  /** Bugun / Bu hafta / Bu oy tugmalari (sahifada o'z «Davr» tugmalari bo'lsa false) */
  basic?: boolean;
}) {
  const presets: { kind: "today" | "week" | "month"; text: string }[] = [
    { kind: "today", text: "Bugun" },
    { kind: "week", text: "Bu hafta" },
    { kind: "month", text: "Bu oy" },
  ];
  const nowYear = currentYear();
  const years = [nowYear, nowYear - 1, nowYear - 2];
  const mq = matchQuarter(value);
  const my = matchYear(value);
  // Kvartal qaysi yil uchun: tanlangan oraliqdagi yil, bo'lmasa joriy yil
  const [pickYear, setPickYear] = useState<number>(mq?.year ?? my ?? nowYear);
  const bad = !validDates(value);
  return (
    <div role="group" aria-label={label} className="min-w-0 sm:col-span-2" data-date-filter>
      <span className="block text-[11px] font-bold text-ink-soft mb-1">{label}</span>
      <div className="flex flex-wrap items-center gap-2">
        <DatePicker value={value.from} onChange={(v) => onChange({ ...value, from: v })} ariaLabel={`${label}: dan`} />
        <span className="text-ink-soft text-xs font-bold" aria-hidden>
          -
        </span>
        <DatePicker value={value.to} onChange={(v) => onChange({ ...value, to: v })} ariaLabel={`${label}: gacha`} />
        {(basic ? presets : []).map((p) => {
          const d = datePreset(p.kind);
          return (
            <button key={p.kind} type="button" onClick={() => onChange(d)} className={presetCls(d.from === value.from && d.to === value.to)}>
              {p.text}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-1.5 mt-2" role="group" aria-label={`${label}: kvartal`} data-quarters>
        <span className="text-[11px] font-bold text-ink-soft mr-1">Kvartal</span>
        {([1, 2, 3, 4] as const).map((q) => (
          <button
            key={q}
            type="button"
            aria-pressed={mq?.quarter === q && mq.year === pickYear}
            onClick={() => onChange(quarterRange(pickYear, q))}
            className={presetCls(mq?.quarter === q && mq.year === pickYear)}
          >
            {q}-chorak
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1.5 mt-2" role="group" aria-label={`${label}: yil`} data-years>
        <span className="text-[11px] font-bold text-ink-soft mr-1">Yil</span>
        {years.map((y) => (
          <button
            key={y}
            type="button"
            aria-pressed={my === y}
            onClick={() => {
              setPickYear(y);
              onChange(yearRange(y));
            }}
            className={presetCls(my === y)}
          >
            {y}
          </button>
        ))}
      </div>
      {bad && (
        <p className="text-xs text-danger mt-1" role="alert">
          «Dan» sanasi «gacha» sanasidan keyin bo&apos;lmasin
        </p>
      )}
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
