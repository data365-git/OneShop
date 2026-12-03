"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { cn } from "@/lib/utils";
import Select from "@/components/select";
import SearchSelect from "@/components/search-select";
import { paymentDirLabel, paymentMethodLabel, paymentStatusLabel } from "@/lib/labels";
import { PERIODS, periodLabel, type Period } from "@/lib/finance-core";
import type { FinanceOptions } from "@/lib/finance-options";
import { Field, inputClass, categoryOptions } from "./ui";

const FILTER_KEYS = ["dir", "status", "account", "category", "department", "method", "period", "from", "to", "norate"] as const;
type FilterKey = (typeof FILTER_KEYS)[number];

// Qidiruv, filtrlar paneli va faol filtrlar "chip" lari. Hammasi URL da -
// sahifa yangilansa ham, havola ulashilsa ham filtr saqlanadi.
export default function FinanceFilters({ options }: { options: FinanceOptions }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [q, setQ] = useState(sp.get("q") ?? "");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- URL dan tashqaridan o'zgarganda
  useEffect(() => setQ(sp.get("q") ?? ""), [sp]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  function push(patch: Record<string, string | null>) {
    const params = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) params.set(k, v);
      else params.delete(k);
    }
    params.delete("page");
    params.delete("open");
    const qs = params.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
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


  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Raqam (TR-12), kontragent, izoh, kategoriya, hisob, summa..."
            aria-label="Qidirish"
            className="w-full h-[42px] pl-9 pr-9 rounded-xl border border-border bg-panel text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
          />
          {q && (
            <button
              type="button"
              onClick={() => setQ("")}
              aria-label="Qidiruvni tozalash"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded hover:bg-gray-100 text-ink-soft"
            >
              <X size={14} />
            </button>
          )}
        </div>
        <div ref={ref} className="relative">
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className={cn(
              "inline-flex items-center gap-1.5 h-[42px] px-3.5 rounded-xl border text-sm font-semibold",
              chips.length > 0 ? "border-primary text-primary bg-primary/5" : "border-border text-ink-soft bg-panel hover:bg-gray-50"
            )}
          >
            <SlidersHorizontal size={15} /> Filtr
            {chips.length > 0 && <span className="ml-0.5 px-1.5 rounded-full bg-primary text-white text-[11px]">{chips.length}</span>}
          </button>
          {open && (
            <div className="absolute right-0 z-30 mt-1.5 w-[min(92vw,560px)] rounded-2xl border border-border bg-panel shadow-xl p-4 animate-fadeIn">
              <div className="grid sm:grid-cols-2 gap-3">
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
                          get("period") === p ? "bg-primary text-white border-primary" : "border-border text-ink-soft hover:bg-gray-50"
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
              </div>
              <div className="flex justify-between items-center mt-4">
                <button
                  type="button"
                  onClick={() => push(Object.fromEntries(FILTER_KEYS.map((k) => [k, null])))}
                  className="text-sm font-semibold text-ink-soft hover:text-ink"
                >
                  Filtrlarni tozalash
                </button>
                <button type="button" onClick={() => setOpen(false)} className="px-4 py-2 rounded-xl bg-primary text-white text-sm font-semibold">
                  Tayyor
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      {(chips.length > 0 || q) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {chips.map((c) => (
            <span key={c.key} className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-full bg-primary/10 text-primary text-xs font-semibold">
              {c.label}
              <button
                type="button"
                onClick={() => push(c.key === "period" ? { period: null } : { [c.key]: null })}
                aria-label={`Filtrni olib tashlash: ${c.label}`}
                className="p-0.5 rounded-full hover:bg-primary/15"
              >
                <X size={12} />
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={() => {
              setQ("");
              push({ q: null, ...Object.fromEntries(FILTER_KEYS.map((k) => [k, null])) });
            }}
            className="text-xs font-semibold text-ink-soft hover:text-danger px-1.5"
          >
            Hammasini tozalash
          </button>
        </div>
      )}
    </div>
  );
}
