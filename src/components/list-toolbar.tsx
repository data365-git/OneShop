"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, useTransition, type ReactNode } from "react";
import Select from "./select";
import {
  AddFilterMenu,
  FilterBar,
  FilterChips,
  FilterDateRange,
  FilterField,
  FilterPanel,
  FilterRange,
  RemovableFilter,
  datesLabel,
  rangeActive,
  rangeLabel,
  type FilterChip,
  type FilterRangeValue,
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

/** Yoqish/o'chirish filtri: URL'da `key=1` (o'chiq - parametr yo'q) */
interface ToggleFilter {
  key: string;
  label: string;
}

/** Son oralig'i filtri: URL'da `${key}Min` va `${key}Max` */
interface RangeFilter {
  key: string;
  label: string;
  unit?: string;
}

interface Props {
  searchPlaceholder?: string;
  searchKey?: string;
  selects?: SelectFilter[];
  toggles?: ToggleFilter[];
  ranges?: RangeFilter[];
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
  toggles = [],
  ranges = [],
  dateRange,
  actions,
  settings,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [q, setQ] = useState(sp.get(searchKey) ?? "");
  const [open, setOpen] = useState(false);
  // «Filtr qo'shish» bilan qo'shilgan maydonlar (qiymati bor maydonlar doim ko'rinadi)
  const [added, setAdded] = useState<string[]>([]);
  // Server yangi ro'yxatni tayyorlaguncha: qidiruvda aylanuvchi belgi,
  // ro'yxat xiralashadi (globals.css: [data-list-toolbar][data-pending])
  const [pending, startTransition] = useTransition();

  const fromKey = dateRange?.fromKey ?? "from";
  const toKey = dateRange?.toKey ?? "to";
  const filterKeys = [
    ...selects.map((s) => s.key),
    ...toggles.map((t) => t.key),
    ...ranges.flatMap((r) => [`${r.key}Min`, `${r.key}Max`]),
    ...(dateRange ? [fromKey, toKey] : []),
  ];

  // URL tashqaridan o'zgarsa (orqaga/oldinga, havola) - qidiruv maydoni ham
  // (React tavsiya qilgan "render paytida holatni moslash" usuli)
  const urlQ = sp.get(searchKey) ?? "";
  const [prevUrlQ, setPrevUrlQ] = useState(urlQ);
  if (urlQ !== prevUrlQ) {
    setPrevUrlQ(urlQ);
    setQ(urlQ);
  }

  const update = useCallback(
    (patch: Record<string, string>) => {
      // Debounce taymeri eski `sp` bilan ishlab, shu orada o'zgargan filtrni
      // bekor qilmasligi uchun - har doim brauzerdagi eng so'nggi URL'dan
      const params = new URLSearchParams(window.location.search);
      for (const [k, v] of Object.entries(patch)) {
        if (v) params.set(k, v);
        else params.delete(k);
      }
      // Filtr o'zgarsa - 1-sahifaga qaytamiz
      params.delete("page");
      const qs = params.toString();
      startTransition(() => {
        router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
      });
    },
    [pathname, router]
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
  for (const t of toggles) {
    if (sp.get(t.key) === "1") chips.push({ key: t.key, label: t.label, onRemove: () => update({ [t.key]: "" }) });
  }
  const rangeOf = (r: RangeFilter): FilterRangeValue => ({
    min: sp.get(`${r.key}Min`) ?? "",
    max: sp.get(`${r.key}Max`) ?? "",
  });
  for (const r of ranges) {
    const v = rangeOf(r);
    if (rangeActive(v)) {
      chips.push({
        key: `range-${r.key}`,
        label: rangeLabel(r.label, v, r.unit),
        onRemove: () => update({ [`${r.key}Min`]: "", [`${r.key}Max`]: "" }),
      });
    }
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

  // Maydonlar ro'yxati («Filtr qo'shish» shundan tanlaydi). Sana maydoni sukut bo'yicha ochiq.
  const fields: { id: string; label: string; keys: string[]; active: boolean }[] = [
    ...(dateRange ? [{ id: "date", label: dateRange.label ?? "Sana oralig'i", keys: [fromKey, toKey], active: !!(dates.from || dates.to) }] : []),
    ...selects.map((s) => ({ id: `s:${s.key}`, label: s.label, keys: [s.key], active: !!sp.get(s.key) })),
    ...ranges.map((r) => ({ id: `r:${r.key}`, label: r.label, keys: [`${r.key}Min`, `${r.key}Max`], active: rangeActive(rangeOf(r)) })),
    ...toggles.map((t) => ({ id: `t:${t.key}`, label: t.label, keys: [t.key], active: sp.get(t.key) === "1" })),
  ];
  const shown = (id: string) => fields.find((f) => f.id === id)!.active || added.includes(id) || id === "date";
  const hide = (id: string) => {
    const f = fields.find((x) => x.id === id)!;
    setAdded((a) => a.filter((x) => x !== id));
    if (f.active) update(Object.fromEntries(f.keys.map((k) => [k, ""])));
  };
  const addable = fields.filter((f) => !shown(f.id)).map((f) => ({ key: f.id, label: f.label }));

  return (
    <div className="mb-4 space-y-3" data-print-hide data-list-toolbar data-pending={pending ? "true" : undefined} aria-busy={pending || undefined}>
      <FilterBar
        value={q}
        onChange={setQ}
        placeholder={searchPlaceholder}
        pending={pending}
        filter={hasFilters ? { open, activeCount: chips.length, onToggle: () => setOpen((o) => !o) } : undefined}
      >
        {actions}
        {settings && <PageSettings {...settings} />}
      </FilterBar>

      {open && (
        <FilterPanel activeCount={chips.length} onReset={() => { reset(); setAdded([]); }} onClose={close}>
          {dateRange && (
            <FilterDateRange
              label={dateRange.label ?? "Sana oralig'i"}
              value={dates}
              onChange={(d) => update({ [fromKey]: d.from, [toKey]: d.to })}
            />
          )}
          {selects.map((s) =>
            shown(`s:${s.key}`) ? (
              <RemovableFilter key={s.key} label={s.label} onRemove={() => hide(`s:${s.key}`)}>
                <FilterField label={s.label}>
                  <Select
                    value={sp.get(s.key) ?? ""}
                    onChange={(v) => update({ [s.key]: v })}
                    // Sahifa bo'sh qiymatga o'z nomini bergan bo'lsa (masalan
                    // "Ishlayotganlar" standart filtr) - "Barchasi" qo'shilmaydi
                    options={s.options.some((o) => o.value === "") ? s.options : [{ value: "", label: "Barchasi" }, ...s.options]}
                  />
                </FilterField>
              </RemovableFilter>
            ) : null
          )}
          {ranges.map((r) =>
            shown(`r:${r.key}`) ? (
              <RemovableFilter key={r.key} label={r.label} onRemove={() => hide(`r:${r.key}`)}>
                <FilterRange
                  label={r.label}
                  unit={r.unit}
                  value={rangeOf(r)}
                  onChange={(v) => update({ [`${r.key}Min`]: v.min, [`${r.key}Max`]: v.max })}
                />
              </RemovableFilter>
            ) : null
          )}
          {toggles.map((t) =>
            shown(`t:${t.key}`) ? (
              <RemovableFilter key={t.key} label={t.label} onRemove={() => hide(`t:${t.key}`)}>
                <label className="flex items-center gap-2 text-[13px] font-semibold text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sp.get(t.key) === "1"}
                    onChange={(e) => update({ [t.key]: e.target.checked ? "1" : "" })}
                    className="accent-primary"
                  />
                  {t.label}
                </label>
              </RemovableFilter>
            ) : null
          )}
          <AddFilterMenu options={addable} onPick={(id) => setAdded((a) => [...a, id])} />
        </FilterPanel>
      )}

      {!open && <FilterChips chips={chips} onReset={reset} />}
    </div>
  );
}
