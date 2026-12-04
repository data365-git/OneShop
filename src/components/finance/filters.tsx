"use client";
import PageSettings, { type PageSettingsConfig } from "@/components/page-settings";

import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";
import Select from "@/components/select";
import SearchSelect from "@/components/search-select";
import { paymentDirLabel, paymentMethodLabel, paymentStatusLabel } from "@/lib/labels";
import { PERIODS, periodLabel, type Period } from "@/lib/finance-core";
import type { FinanceOptions } from "@/lib/finance-options";
import { Field, inputClass, categoryOptions } from "./ui";
import { FilterButton, FilterChips, FilterPanel, SearchBox } from "@/components/filters";

const FILTER_KEYS = ["dir", "status", "account", "category", "department", "method", "period", "from", "to", "norate"] as const;
type FilterKey = (typeof FILTER_KEYS)[number];

// Qidiruv, filtrlar paneli va faol filtrlar "chip" lari. Hammasi URL da -
// sahifa yangilansa ham, havola ulashilsa ham filtr saqlanadi.
export default function FinanceFilters({
  options,
  actions,
  settings,
}: {
  options: FinanceOptions;
  actions?: React.ReactNode;
  settings?: PageSettingsConfig;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [q, setQ] = useState(sp.get("q") ?? "");
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- URL dan tashqaridan o'zgarganda
  useEffect(() => setQ(sp.get("q") ?? ""), [sp]);

  function push(patch: Record<string, string | null>) {
    const params = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) params.set(k, v);
      else params.delete(k);
    }
    params.delete("page");
    params.delete("open");
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  // Qidiruv - yozib bo'lgandan keyin (har harfga emas)
  useEffect(() => {
    const cur = sp.get("q") ?? "";
    if (q === cur) return;
    const t = setTimeout(() => push({ q: q.trim() || null }), 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const get = (k: FilterKey) => sp.get(k) ?? "";
  const account = options.accounts.find((a) => a.id === get("account"));
  const catValue = get("category");
  const catLabel =
    catValue === "none"
      ? "Kategoriyasiz"
      : catValue.startsWith("sub:")
        ? (() => {
            const id = catValue.slice(4);
            const parent = options.categories.find((c) => c.subcategories.some((s) => s.id === id));
            return parent ? `${parent.name} / ${parent.subcategories.find((s) => s.id === id)?.name}` : "...";
          })()
        : (options.categories.find((c) => c.id === catValue)?.name ?? "...");

  const chips: { key: FilterKey; label: string }[] = [];
  if (get("norate")) chips.push({ key: "norate", label: "Kursi kiritilmagan" });
  if (get("dir")) chips.push({ key: "dir", label: `Tur: ${paymentDirLabel[get("dir") as "IN"] ?? get("dir")}` });
  if (get("status")) chips.push({ key: "status", label: `Holat: ${paymentStatusLabel[get("status") as "PENDING"] ?? get("status")}` });
  if (get("account")) chips.push({ key: "account", label: `Hisob: ${account?.name ?? "..."}` });
  if (catValue) chips.push({ key: "category", label: `Kategoriya: ${catLabel}` });
  if (get("department")) chips.push({ key: "department", label: `Bo'lim: ${get("department") === "none" ? "belgilanmagan" : get("department")}` });
  if (get("method")) chips.push({ key: "method", label: `Usul: ${paymentMethodLabel[get("method") as "CASH"] ?? get("method")}` });
  if (get("period")) chips.push({ key: "period", label: `Davr: ${periodLabel[get("period") as Period] ?? get("period")}` });
  if (get("from")) chips.push({ key: "from", label: `Dan: ${get("from")}` });
  if (get("to")) chips.push({ key: "to", label: `Gacha: ${get("to")}` });


  const resetAll = () => push(Object.fromEntries(FILTER_KEYS.map((k) => [k, null])));

  return (
    <div className="space-y-3" data-print-hide>
      <div className="flex items-center gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="Raqam (TR-12), kontragent, izoh, kategoriya, hisob, summa..." />
        <FilterButton open={open} activeCount={chips.length} onToggle={() => setOpen((o) => !o)} />
        {actions}
        {settings && <PageSettings {...settings} />}
      </div>
      {open && (
        <FilterPanel activeCount={chips.length} onReset={resetAll} onClose={close}>
                <Field label="Tur">
                  <Select
                    value={get("dir")}
                    onChange={(v) => push({ dir: v || null })}
                    options={[{ value: "", label: "Hammasi" }, ...Object.entries(paymentDirLabel).map(([value, label]) => ({ value, label }))]}
                    placeholder="Hammasi"
                  />
                </Field>
                <Field label="Holat">
                  <Select
                    value={get("status")}
                    onChange={(v) => push({ status: v || null })}
                    options={[{ value: "", label: "Hammasi" }, ...Object.entries(paymentStatusLabel).map(([value, label]) => ({ value, label }))]}
                    placeholder="Hammasi"
                  />
                </Field>
                <Field label="Hisob">
                  <SearchSelect
                    value={get("account")}
                    onChange={(v) => push({ account: v || null })}
                    options={options.accounts.map((a) => ({
                      value: a.id,
                      label: a.name,
                      hint: `${a.currency}${a.isActive ? "" : " · arxiv"}`,
                    }))}
                    placeholder="Hammasi"
                    clearable
                  />
                </Field>
                <Field label="Kategoriya">
                  <SearchSelect
                    value={catValue}
                    onChange={(v) => push({ category: v || null })}
                    options={[
                      { value: "none", label: "Kategoriyasiz" },
                      ...categoryOptions(options.categories, "income", { withSubs: true }).map((o) => ({ ...o, group: "Kirim" })),
                      ...categoryOptions(options.categories, "expense", { withSubs: true }).map((o) => ({ ...o, group: "Chiqim" })),
                    ]}
                    placeholder="Hammasi"
                    clearable
                  />
                </Field>
                <Field label="Bo'lim">
                  <Select
                    value={get("department")}
                    onChange={(v) => push({ department: v || null })}
                    options={[
                      { value: "", label: "Hammasi" },
                      { value: "none", label: "Belgilanmagan" },
                      ...options.departments.map((d) => ({ value: d.name, label: d.name })),
                    ]}
                    placeholder="Hammasi"
                  />
                </Field>
                <Field label="To'lov usuli">
                  <Select
                    value={get("method")}
                    onChange={(v) => push({ method: v || null })}
                    options={[{ value: "", label: "Hammasi" }, ...Object.entries(paymentMethodLabel).map(([value, label]) => ({ value, label }))]}
                    placeholder="Hammasi"
                  />
                </Field>
                <Field label="Davr" className="sm:col-span-2">
                  <div className="flex flex-wrap gap-1.5">
                    {PERIODS.map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => push({ period: get("period") === p ? null : p, from: null, to: null })}
                        className={cn(
                          "px-3 py-1.5 rounded-lg text-xs font-semibold border",
                          get("period") === p ? "bg-blue-50 text-blue-700 border-blue-200" : "border-border text-ink hover:bg-panel-2"
                        )}
                      >
                        {periodLabel[p]}
                      </button>
                    ))}
                  </div>
                </Field>
                <Field label="Boshlanish sanasi">
                  <input type="date" value={get("from")} onChange={(e) => push({ from: e.target.value || null, period: null })} className={inputClass} />
                </Field>
                <Field label="Tugash sanasi">
                  <input type="date" value={get("to")} onChange={(e) => push({ to: e.target.value || null, period: null })} className={inputClass} />
                </Field>
        </FilterPanel>
      )}
      {!open && (
        <FilterChips
          chips={chips.map((c) => ({
            key: c.key,
            label: c.label,
            onRemove: () => push(c.key === "period" ? { period: null } : { [c.key]: null }),
          }))}
          onReset={resetAll}
        />
      )}
    </div>
  );
}
