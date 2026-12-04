"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import Select from "./select";
import {
  FilterButton,
  FilterChips,
  FilterDateRange,
  FilterField,
  FilterPanel,
  SearchBox,
  datesLabel,
  type FilterChip,
} from "./filters";
import PageSettings, { type PageSettingsConfig } from "./page-settings";

interface SelectOption {
  value: string;
  label: string;
}

interface SelectFilter {
  key: string;
  label: string;
  options: SelectOption[];
}

interface Props {
  searchPlaceholder?: string;
  searchKey?: string;
  selects?: SelectFilter[];
  dateRange?: { fromKey?: string; toKey?: string; label?: string };
  /** Eski parametr - endi filtrlar har doim «Filtrlar» paneli ichida */
  popover?: boolean;
  /** Qidiruv qatorining o'ng tomonidagi qo'shimcha tugmalar (masalan ⚙) */
  actions?: ReactNode;
  /** ⚙ Sahifa sozlamalari (ko'rinish, ustunlar, saralash, Excel, chop etish) */
  settings?: PageSettingsConfig;
}

// Har bir ro'yxat sahifasi uchun qidiruv + «Filtrlar» paneli. Qiymatlar
// URL'da (server komponent shulardan Prisma `where`ni quradi) - sahifa
// yangilansa ham, havola ulashilsa ham filtr saqlanadi.
export default function ListToolbar({
  searchPlaceholder = "Qidirish...",
  searchKey = "q",
  selects = [],
  dateRange,
  actions,
  settings,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [q, setQ] = useState(sp.get(searchKey) ?? "");
  const [open, setOpen] = useState(false);

  const fromKey = dateRange?.fromKey ?? "from";
  const toKey = dateRange?.toKey ?? "to";
  const filterKeys = [...selects.map((s) => s.key), ...(dateRange ? [fromKey, toKey] : [])];

  const update = useCallback(
    (patch: Record<string, string>) => {
      const params = new URLSearchParams(sp.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v) params.set(k, v);
        else params.delete(k);
      }
      // Filtr o'zgarsa - 1-sahifaga qaytamiz
      params.delete("page");
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [sp, pathname, router]
  );

  useEffect(() => {
    const current = sp.get(searchKey) ?? "";
    if (q === current) return;
    const t = setTimeout(() => update({ [searchKey]: q }), 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const reset = () => update(Object.fromEntries(filterKeys.map((k) => [k, ""])));
  const close = useCallback(() => setOpen(false), []);

  const chips: FilterChip[] = [];
  for (const s of selects) {
    const v = sp.get(s.key);
    if (!v) continue;
    const label = s.options.find((o) => o.value === v)?.label ?? v;
    chips.push({ key: s.key, label: `${s.label}: ${label}`, onRemove: () => update({ [s.key]: "" }) });
  }
  const dates = { from: sp.get(fromKey) ?? "", to: sp.get(toKey) ?? "" };
  if (dateRange && (dates.from || dates.to)) {
    chips.push({
      key: "dates",
      label: datesLabel(dateRange.label ?? "Sana", dates),
      onRemove: () => update({ [fromKey]: "", [toKey]: "" }),
    });
  }
  const hasFilters = filterKeys.length > 0;

  return (
    <div className="mb-4 space-y-3" data-print-hide>
      <div className="flex items-center gap-2">
        <SearchBox value={q} onChange={setQ} placeholder={searchPlaceholder} />
        {hasFilters && <FilterButton open={open} activeCount={chips.length} onToggle={() => setOpen((o) => !o)} />}
        {actions}
        {settings && <PageSettings {...settings} />}
      </div>

      {open && (
        <FilterPanel activeCount={chips.length} onReset={reset} onClose={close}>
          {selects.map((s) => (
            <FilterField key={s.key} label={s.label}>
              <Select
                value={sp.get(s.key) ?? ""}
                onChange={(v) => update({ [s.key]: v })}
                // Sahifa bo'sh qiymatga o'z nomini bergan bo'lsa (masalan
                // "Ishlayotganlar" standart filtr) - "Barchasi" qo'shilmaydi
                options={s.options.some((o) => o.value === "") ? s.options : [{ value: "", label: "Barchasi" }, ...s.options]}
              />
            </FilterField>
          ))}
          {dateRange && (
            <FilterDateRange
              label={dateRange.label ?? "Sana oralig'i"}
              value={dates}
              onChange={(d) => update({ [fromKey]: d.from, [toKey]: d.to })}
            />
          )}
        </FilterPanel>
      )}

      {!open && <FilterChips chips={chips} onReset={reset} />}
    </div>
  );
}
