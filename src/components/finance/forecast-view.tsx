"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import IconButton from "@/components/icon-button";
import Tip from "@/components/tip";
import type { HelpTipKey } from "@/lib/help-tips";
import { createPortal, flushSync } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, CalendarClock, Check, Pencil, Plus, Printer, RotateCcw, Trash2, X } from "lucide-react";
import { cn, formatDate, formatMoney } from "@/lib/utils";
import { toast } from "@/components/toast";
import EmptyState from "@/components/empty-state";
import { startNavProgress } from "@/components/nav-progress";
import { tashkentToday } from "@/lib/finance-core";
import { useDialog } from "@/components/use-dialog";
import MoneyInput from "@/components/money-input";
import DatePicker from "@/components/date-picker";
import {
  deficitAdvice,
  monthLabel,
  NO_WHAT_IF,
  project,
  type Projection,
  type WhatIf,
} from "@/lib/forecast-core";
import type { BudgetView, ForecastData, PlannedView } from "@/lib/budget";
import type { FinanceCategoryOption, FinanceOptions } from "@/lib/finance-options";
import PaymentModal, { type PaymentPreset } from "./payment-modal";
import { Overlay } from "./modals";
import { Field, inputClass, postJson } from "./ui";
import Select, { NativeSelect } from "@/components/select";
import { FilterButton, FilterChips, FilterField, FilterPanel, type FilterChip } from "@/components/filters";

const STATUS_LABEL = { DRAFT: "qoralama", APPROVED: "tasdiqlangan", ARCHIVED: "arxiv" } as const;
const PLANNED_STATUS = {
  PLANNED: { label: "Rejada", cls: "bg-amber-100 text-amber-700" },
  PAID: { label: "To'landi", cls: "bg-success/10 text-success" },
  CANCELLED: { label: "Bekor", cls: "bg-gray-100 text-ink-soft" },
} as const;

// Moliyaviy prognoz: o'tgan oylar - haqiqat, joriy va keyingilari - kutilayotgani.
// Kassa qoldig'idan yil oxirigacha pul oqimi, "agar..." hisobi (faqat ekranda),
// defitsit tavsiyalari, versiyalarni solishtirish, rejalangan to'lovlar va chop etish.
export default function ForecastView({
  data,
  categories,
  canWrite,
  options,
}: {
  data: ForecastData;
  categories: FinanceCategoryOption[];
  canWrite: boolean;
  /** "To'landi" to'lov oynasi uchun (hisoblar, kontragentlar...) */
  options?: FinanceOptions;
}) {
  const router = useRouter();
  const cur = data.currency;
  const [w, setW] = useState<WhatIf>({ ...NO_WHAT_IF, fromMonth: data.currentMonth });
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [showWarnings, setShowWarnings] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [navPending, startTransition] = useTransition();

  const p = useMemo(() => project(data, w), [data, w]);
  const base = useMemo(() => project(data), [data]);
  const advice = useMemo(() => deficitAdvice(data, p), [data, p]);
  const whatIfOn = w.extraIncome !== 0 || w.salesPct !== 0 || w.salaryPct !== 0 || w.otherPct !== 0;
  const rows = p.rows.filter((r) => (!from || r.month >= from) && (!to || r.month <= to));

  const go = (patch: Record<string, string | null>) => {
    const sp = new URLSearchParams({ year: String(data.year) });
    if (data.budget) sp.set("budget", data.budget.id);
    sp.set("currency", cur);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) sp.delete(k);
      else sp.set(k, v);
    }
    startNavProgress();
    startTransition(() => router.push(`/moliya/prognoz?${sp}`));
  };

  // Muddati o'tgan rejalangan to'lovlar - sahifa tepasida ko'rinadi
  const todayStr = tashkentToday();
  const overduePlanned = data.planned.filter((x) => x.status === "PLANNED" && x.dueDate < todayStr);

  const warnings = [
    !data.budget && { text: `${data.year} yil uchun byudjet yo'q - xarajat rejasi 0 deb olindi`, href: `/moliya/byudjet?year=${data.year}`, link: "Byudjet yaratish" },
    data.warnings.overdueOrders.length > 0 && {
      text: `${data.warnings.overdueOrders.length} ta buyurtmaning to'lov muddati o'tgan: ${formatMoney(data.overdueReceivables, cur)} (joriy oyda kutiladi)`,
      list: data.warnings.overdueOrders.map((o) => ({ href: `/buyurtmalar/${o.id}`, label: `${o.orderNumber}${o.client ? ` · ${o.client}` : ""}`, amount: o.amount })),
    },
    data.payables > 0 && {
      text: `Ta'minotchi va boshqalarga qarzimiz: ${formatMoney(data.payables, cur)} (joriy oyda to'lanadi deb olindi)`,
      list: data.warnings.payablesList.map((c) => ({ href: `/kontragentlar/${c.id}`, label: c.name, amount: c.amount })),
    },
    data.warnings.missingRate > 0 && {
      text: `${data.warnings.missingRate} ta operatsiyada kurs yo'q - haqiqatga kirmadi`,
      href: "/moliya/tranzaksiyalar?norate=1",
      link: "Ko'rish",
    },
    data.warnings.estimatedPayroll && { text: "Ba'zi oylarda oylik hali hisoblanmagan - xodimlar okladi taxmin sifatida olindi" },
    data.warnings.noRate.length > 0 && { text: `Kurs kiritilmagan valyutalar: ${data.warnings.noRate.join(", ")} - ular prognozga kirmaydi` },
  ].filter(Boolean) as { text: string; href?: string; link?: string; list?: { href: string; label: string; amount: number }[] }[];

  const chips: FilterChip[] = [];
  if (cur !== "UZS") chips.push({ key: "cur", label: `Valyuta: ${cur}`, onRemove: () => go({ currency: "UZS" }) });
  if (from) chips.push({ key: "from", label: `Oydan: ${monthLabel(from)}`, onRemove: () => setFrom("") });
  if (to) chips.push({ key: "to", label: `Oygacha: ${monthLabel(to)}`, onRemove: () => setTo("") });
  const resetFilters = () => {
    setFrom("");
    setTo("");
    if (cur !== "UZS") go({ currency: "UZS" });
  };

  // Hisobot faqat chop etish paytida body ichiga chiqariladi
  const [printing, setPrinting] = useState(false);
  function printReport() {
    flushSync(() => setPrinting(true));
    document.body.classList.add("printing-forecast");
    const done = () => {
      document.body.classList.remove("printing-forecast");
      window.removeEventListener("afterprint", done);
      setPrinting(false);
    };
    window.addEventListener("afterprint", done);
    window.print();
  }

  return (
    <div className={cn(navPending && "opacity-60 pointer-events-none transition-opacity")} aria-busy={navPending || undefined}>
      {overduePlanned.length > 0 && (
        <div role="alert" className="panel mb-3 px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-danger/40 bg-danger/5 text-sm">
          <AlertTriangle size={16} className="text-danger shrink-0" aria-hidden />
          <span className="font-semibold text-danger">Muddati o&apos;tgan rejalangan to&apos;lov: {overduePlanned.length} ta</span>
          <span className="text-ink-soft truncate">{overduePlanned.slice(0, 2).map((x) => x.title).join(", ")}{overduePlanned.length > 2 ? "..." : ""}</span>
          <a href="#rejalangan" className="ml-auto font-semibold text-primary hover:underline">
            Ko&apos;rish va to&apos;landi deb belgilash
          </a>
        </div>
      )}
      {/* Yil + «Filtrlar» (versiya, valyuta, oylar) + ogohlantirish va chop etish */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className="flex items-center gap-1">
          {[data.year - 1, data.year, data.year + 1].map((y) => (
            <button
              key={y}
              type="button"
              aria-pressed={y === data.year}
              onClick={() => go({ year: String(y), budget: null })}
              className={cn(
                "px-3 py-1.5 rounded-lg text-[13px] font-semibold transition-colors",
                y === data.year ? "bg-ink text-panel" : "text-ink-soft hover:text-ink hover:bg-panel-2"
              )}
            >
              {y}
            </button>
          ))}
        </div>
        <FilterButton open={filtersOpen} activeCount={chips.length} onToggle={() => setFiltersOpen((o) => !o)} />
        {/* Rejalangan to'lovlar sahifa oxirida - tepadan bir bosishda o'tish */}
        <a
          href="#rejalangan"
          className="inline-flex items-center gap-1.5 min-h-8 px-3 rounded-lg border border-border text-[13px] font-semibold text-ink hover:bg-panel-2"
        >
          <CalendarClock size={14} aria-hidden /> Rejalangan to&apos;lovlar
          {data.planned.filter((x) => x.status === "PLANNED").length > 0 && (
            <span className="tabular-nums text-ink-soft">({data.planned.filter((x) => x.status === "PLANNED").length})</span>
          )}
        </a>
        <div className="flex-1" />
        {warnings.length > 0 && (
          <button
            type="button"
            onClick={() => setShowWarnings((v) => !v)}
            className={cn("btn-soft", showWarnings && "bg-amber-50")}
            aria-expanded={showWarnings}
          >
            <AlertTriangle size={15} className="text-amber-600" aria-hidden /> Ogohlantirishlar ({warnings.length})
          </button>
        )}
        <IconButton size="lg" icon={<Printer size={16} aria-hidden />} label="PDF / chop etish" onClick={printReport} />
      </div>
      {filtersOpen ? (
        <div className="mb-4">
          <FilterPanel activeCount={chips.length} onReset={resetFilters} onClose={() => setFiltersOpen(false)}>
            <FilterField label="Byudjet versiyasi">
              <Select
                value={data.budget?.id ?? ""}
                onChange={(v) => go({ budget: v || null })}
                disabled={data.budgets.length === 0}
                placeholder="Byudjet yo'q"
                options={data.budgets.map((b) => ({ value: b.id, label: `v${b.version} · ${b.name} (${STATUS_LABEL[b.status]})` }))}
              />
            </FilterField>
            <FilterField label="Valyuta">
              <Select value={cur} onChange={(v) => go({ currency: v })} options={["UZS", "USD"].map((c) => ({ value: c, label: c }))} />
            </FilterField>
            <FilterField label="Oydan">
              <Select value={from} onChange={setFrom} options={[{ value: "", label: "Boshidan" }, ...data.months.map((m) => ({ value: m, label: monthLabel(m) }))]} />
            </FilterField>
            <FilterField label="Oygacha">
              <Select value={to} onChange={setTo} options={[{ value: "", label: "Oxirigacha" }, ...data.months.map((m) => ({ value: m, label: monthLabel(m) }))]} />
            </FilterField>
          </FilterPanel>
        </div>
      ) : (
        <div className="mb-4 empty:hidden">
          <FilterChips chips={chips} onReset={resetFilters} />
        </div>
      )}

      {showWarnings && warnings.length > 0 && (
        <div className="panel p-4 mb-4 border-amber-200 bg-amber-50/60 space-y-3 text-sm">
          {warnings.map((wn, i) => (
            <div key={i}>
              <p className="flex items-start gap-2 text-amber-900">
                <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                <span>
                  {wn.text}
                  {wn.href && (
                    <>
                      {" "}
                      <Link href={wn.href} className="underline font-semibold">
                        {wn.link}
                      </Link>
                    </>
                  )}
                </span>
              </p>
              {wn.list && (
                <ul className="ml-6 mt-1 grid sm:grid-cols-2 gap-x-6">
                  {wn.list.map((x) => (
                    <li key={x.href} className="flex justify-between gap-2 text-xs py-0.5">
                      <Link href={x.href} className="text-primary hover:underline truncate">
                        {x.label}
                      </Link>
                      <span className="tabular-nums">{formatMoney(x.amount, cur)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}

      {/* KPI */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
        <Kpi label="Kutilayotgan tushum (yil)" value={p.income} base={base.income} cur={cur} whatIf={whatIfOn} />
        <Kpi label="Rejalashtirilgan xarajat (yil)" value={p.expense} base={base.expense} cur={cur} whatIf={whatIfOn} />
        <Kpi label="Kutilayotgan balans" tip="kutilayotgan-balans" value={p.balance} base={base.balance} cur={cur} whatIf={whatIfOn} danger={p.balance < 0} />
        <Kpi label="Yil oxiri kassa" value={p.endCash} base={base.endCash} cur={cur} whatIf={whatIfOn} danger={p.endCash < 0} sub={`${data.cashSource === "now" ? "Hozir" : `${data.year - 1} oxiri (prognoz)`}: ${formatMoney(data.cash, cur)}`} />
      </div>

      <div className="grid xl:grid-cols-[minmax(0,1fr)_340px] gap-4 mb-4 items-start">
        <CashflowChart rows={rows} cur={cur} />
        <WhatIfPanel w={w} setW={setW} months={data.months.filter((m) => m >= data.currentMonth)} cur={cur} salaryShare={p.salaryShare} />
      </div>

      <div className="grid lg:grid-cols-2 gap-4 mb-4">
        <Composition data={data} cur={cur} />
        <Advice advice={advice} cur={cur} data={data} />
      </div>

      <MonthlyTable data={data} rows={rows} cur={cur} />

      {data.budget && data.budgets.length > 1 && <CompareVersions data={data} />}

      <PlannedManager data={data} categories={categories} canWrite={canWrite} options={options} />

      {printing && createPortal(<ForecastReport data={data} p={p} advice={advice} whatIf={whatIfOn ? w : null} />, document.body)}
    </div>
  );
}

function Kpi({
  label,
  value,
  base,
  cur,
  whatIf,
  danger,
  sub,
  tip,
}: {
  label: string;
  tip?: HelpTipKey;
  value: number;
  base: number;
  cur: string;
  whatIf: boolean;
  danger?: boolean;
  sub?: string;
}) {
  const diff = value - base;
  return (
    <div className="panel p-4">
      <p className="text-[11px] font-bold uppercase tracking-wider text-ink-soft mb-1.5">
        {label}
        {tip && <Tip k={tip} className="ml-1" />}
      </p>
      <p className={cn("text-xl font-extrabold tabular-nums", danger && "text-danger")}>
        {value < 0 ? "-" : ""}
        {formatMoney(Math.abs(value), cur)}
      </p>
      {whatIf && Math.abs(diff) > 0.5 ? (
        <p className="text-xs tabular-nums text-ink-soft">
          Agar...: {diff > 0 ? "+" : "-"}
          {formatMoney(Math.abs(diff), cur)}
        </p>
      ) : (
        sub && <p className="text-xs text-ink-soft tabular-nums">{sub}</p>
      )}
    </div>
  );
}

// ── Grafik ──────────────────────────────────────────────────────

function CashflowChart({ rows, cur }: { rows: Projection["rows"]; cur: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 720;
  const H = 240;
  const padL = 8;
  const padB = 24;
  const max = Math.max(1, ...rows.flatMap((r) => [r.income, r.expense]));
  const slot = (W - padL) / Math.max(1, rows.length);
  const barW = Math.max(4, Math.min(18, slot / 3.2));
  const y = (v: number) => (H - padB) * (1 - v / max);
  const hr = hover !== null ? rows[hover] : null;
  return (
    <section className="panel p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <h3 className="font-bold">Oyma-oy pul oqimi</h3>
        <div className="flex items-center gap-3 text-xs text-ink-soft">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-success" /> Kirim
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-danger" /> Chiqim
          </span>
          <span>To&apos;liq rang - haqiqat, och - kutilayotgan</span>
        </div>
      </div>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label="Oylar bo'yicha kirim va chiqim">
          {[0.25, 0.5, 0.75].map((t) => (
            <line key={t} x1={padL} x2={W} y1={(H - padB) * t} y2={(H - padB) * t} stroke="currentColor" className="text-border" strokeDasharray="2 4" />
          ))}
          <line x1={padL} x2={W} y1={H - padB} y2={H - padB} stroke="currentColor" className="text-border" />
          {rows.map((r, i) => {
            const cx = padL + slot * i + slot / 2;
            const op = r.actual ? 1 : 0.4;
            return (
              <g key={r.month}>
                {hover === i && <rect x={cx - slot / 2} y={0} width={slot} height={H - padB} className="fill-gray-100" />}
                <rect x={cx - barW - 1} y={y(r.income)} width={barW} height={Math.max(0, H - padB - y(r.income))} rx={3} className="fill-success" opacity={op} />
                <rect x={cx + 1} y={y(r.expense)} width={barW} height={Math.max(0, H - padB - y(r.expense))} rx={3} className="fill-danger" opacity={op} />
                <text x={cx} y={H - 7} textAnchor="middle" className={cn("text-[11px] fill-ink-soft", r.current && "font-bold fill-ink")}>
                  {monthLabel(r.month)}
                </text>
                <rect
                  x={cx - slot / 2}
                  y={0}
                  width={slot}
                  height={H}
                  fill="transparent"
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                />
              </g>
            );
          })}
        </svg>
        {hr && hover !== null && (
          <div
            className="absolute top-2 z-10 pointer-events-none rounded-xl border border-border bg-panel shadow-lg px-3 py-2 text-xs min-w-[170px]"
            style={{ left: `${Math.min(70, ((padL + slot * hover + slot / 2) / W) * 100)}%` }}
          >
            <p className="font-bold mb-1">
              {monthLabel(hr.month)} {hr.month.slice(0, 4)} · {hr.actual ? "haqiqat" : hr.current ? "joriy oy" : "prognoz"}
            </p>
            <p className="flex justify-between gap-3">
              <span className="text-ink-soft">Kirim</span>
              <span className="tabular-nums">{formatMoney(hr.income, cur)}</span>
            </p>
            <p className="flex justify-between gap-3">
              <span className="text-ink-soft">Chiqim</span>
              <span className="tabular-nums">{formatMoney(hr.expense, cur)}</span>
            </p>
            {hr.cash !== null && (
              <p className="flex justify-between gap-3 font-semibold">
                <span>Oy oxiri kassa</span>
                <span className={cn("tabular-nums", hr.cash < 0 && "text-danger")}>{formatMoney(hr.cash, cur)}</span>
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

// ── Agar... ─────────────────────────────────────────────────────

function WhatIfPanel({
  w,
  setW,
  months,
  cur,
  salaryShare,
}: {
  w: WhatIf;
  setW: (w: WhatIf) => void;
  months: string[];
  cur: string;
  salaryShare: number;
}) {
  const pct = (label: string, key: "salesPct" | "salaryPct" | "otherPct") => (
    <Field label={label}>
      <div className="flex items-center gap-2">
        <input
          type="range"
          min={-50}
          max={50}
          step={5}
          value={w[key]}
          onChange={(e) => setW({ ...w, [key]: Number(e.target.value) })}
          className="flex-1 accent-[var(--color-primary)]"
          aria-label={label}
        />
        <span className={cn("w-12 text-right text-[13px] tabular-nums font-semibold", w[key] === 0 && "text-ink-soft")}>
          {w[key] > 0 ? "+" : ""}
          {w[key]}%
        </span>
      </div>
    </Field>
  );
  return (
    <section className="panel p-5">
      <div className="flex items-center justify-between mb-2">
        <h3 className="font-bold text-[15px]">Stsenariy (agar...)</h3>
        <button type="button" onClick={() => setW({ ...NO_WHAT_IF, fromMonth: months[0] ?? "" })} className="text-xs font-semibold text-ink-soft inline-flex items-center gap-1 min-h-8 px-1 hover:text-ink">
          <RotateCcw size={12} aria-hidden /> Qaytarish
        </button>
      </div>
      <p className="text-xs text-ink-soft mb-3">Faqat ekranda hisoblanadi, hech narsa saqlanmaydi.</p>
      <div className="space-y-3">
        <div className="grid grid-cols-[1fr_110px] gap-2">
          <Field label="Qo'shimcha oylik tushum">
            <MoneyInput value={w.extraIncome ? String(w.extraIncome) : ""} onChange={(v) => setW({ ...w, extraIncome: Number(v) || 0 })} currency={cur} className={inputClass} ariaLabel="Qo'shimcha oylik tushum" placeholder={cur} />
          </Field>
          <Field label="Qaysi oydan">
            <NativeSelect value={w.fromMonth} onChange={(e) => setW({ ...w, fromMonth: e.target.value })} className={inputClass}>
              {months.map((m) => (
                <option key={m} value={m}>
                  {monthLabel(m)}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        {pct("Sotuv rejasi", "salesPct")}
        {pct(`Oyliklar (xarajatning ${salaryShare}%)`, "salaryPct")}
        {pct("Boshqa xarajatlar", "otherPct")}
      </div>
    </section>
  );
}

// ── Tarkib va tavsiyalar ───────────────────────────────────────

function Composition({ data, cur }: { data: ForecastData; cur: string }) {
  const ahead = data.monthly.filter((m) => m.month >= data.currentMonth);
  const items = [
    { label: "Buyurtmalar qarzi (muddati bo'yicha)", value: ahead.reduce((s, m) => s + m.receivables, 0) },
    { label: "Muddati o'tgan buyurtma qarzlari", value: data.overdueReceivables },
    { label: "Sotuv rejasi (byudjet)", value: ahead.reduce((s, m) => s + m.incomePlan, 0) },
    { label: "Rejalangan kirimlar", value: ahead.reduce((s, m) => s + m.plannedIn, 0) },
  ];
  const outs = [
    { label: "Byudjet xarajatlari", value: ahead.reduce((s, m) => s + m.expensePlan, 0) },
    { label: "Rejalangan chiqimlar", value: ahead.reduce((s, m) => s + m.plannedOut, 0) },
    { label: "Ta'minotchilarga qarz", value: data.payables },
  ];
  return (
    <section className="panel p-5 h-full">
      <h3 className="font-bold text-[15px] mb-3">Yil oxirigacha (joriy oydan)</h3>
      <div className="grid sm:grid-cols-2 gap-5">
        <CompositionBlock title="Kutilayotgan tushum" list={items} cls="text-success" cur={cur} />
        <CompositionBlock title="Kutilayotgan to'lovlar" list={outs} cls="text-danger" cur={cur} />
      </div>
      {data.receivablesLater > 0 && (
        <p className="text-xs text-ink-soft mt-3">Keyingi yillarga o&apos;tadigan buyurtma qarzi: {formatMoney(data.receivablesLater, cur)}</p>
      )}
    </section>
  );
}

function CompositionBlock({ title, list, cls, cur }: { title: string; list: { label: string; value: number }[]; cls: string; cur: string }) {
  const total = list.reduce((s, x) => s + x.value, 0);
  return (
    <div>
      <p className="text-xs font-bold uppercase tracking-wider text-ink-soft mb-1.5">{title}</p>
      {list.map((x) => (
        <div key={x.label} className="flex justify-between gap-3 text-sm py-1 border-b border-border/50 last:border-0">
          <span className="text-ink-soft">{x.label}</span>
          <span className="tabular-nums font-medium whitespace-nowrap">{formatMoney(x.value, cur)}</span>
        </div>
      ))}
      <div className={cn("flex justify-between gap-3 text-sm pt-1.5 font-bold", cls)}>
        <span>Jami</span>
        <span className="tabular-nums whitespace-nowrap">{formatMoney(total, cur)}</span>
      </div>
    </div>
  );
}

function Advice({ advice, cur, data }: { advice: ReturnType<typeof deficitAdvice>; cur: string; data: ForecastData }) {
  if (!advice) return null;
  const ok = advice.deficit <= 0;
  return (
    <section className={cn("panel p-5 h-full", !ok && "border-rose-200")}>
      <h3 className="font-bold text-[15px] mb-2 flex items-center gap-2">
        {ok ? "Kassa yetarli" : "Kassa defitsiti"}
        <span className={cn("chip", ok ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700")}>{ok ? "Yaxshi" : "Diqqat"}</span>
      </h3>
      {ok ? (
        <p className="text-[13px] text-ink-soft">
          Yil oxirigacha kassa manfiyga tushmaydi. Kassadagi eng kam qoldiq {monthLabel(advice.minMonth)} oyida kutiladi:{" "}
          <b className="text-ink tabular-nums whitespace-nowrap">{formatMoney(advice.minCash, cur)}</b>.
        </p>
      ) : (
        <>
          <p className="text-sm mb-3">
            Kassa <b>{monthLabel(advice.firstNegativeMonth ?? advice.minMonth)}</b> oyida manfiyga tushadi, eng past nuqta{" "}
            <b>{monthLabel(advice.minMonth)}</b>: <span className="text-danger font-bold">{formatMoney(advice.minCash, cur)}</span>.
          </p>
          <p className="text-xs font-bold uppercase tracking-wider text-ink-soft mb-1.5">Balansni tiklash yo&apos;llari</p>
          <ul className="space-y-1.5 text-sm list-disc ml-5">
            {advice.collectOverdue > 0 && (
              <li>
                Muddati o&apos;tgan buyurtma qarzlarini undirish: {formatMoney(advice.collectOverdue, cur)} (jami {formatMoney(data.overdueReceivables, cur)})
              </li>
            )}
            {advice.cutOtherPct !== null && <li>Oyliksiz xarajatlarni taxminan {advice.cutOtherPct}% qisqartirish</li>}
            {advice.extraPerMonth !== null && (
              <li>
                {monthLabel(advice.minMonth)}gacha har oy qo&apos;shimcha {formatMoney(advice.extraPerMonth, cur)} sotuv
              </li>
            )}
            <li>Rejalangan chiqimlarni keyingi oylarga surish yoki kredit liniyasi</li>
          </ul>
        </>
      )}
    </section>
  );
}

/** 0 - neytral "-" (bo'sh oylar ko'zni chalg'itmasin) */
function nz(v: number, cur: string): string {
  return Math.abs(v) < 0.005 ? "-" : formatMoney(v, cur);
}

function MonthlyTable({ data, rows, cur }: { data: ForecastData; rows: Projection["rows"]; cur: string }) {
  const byMonth = new Map(data.monthly.map((m) => [m.month, m]));
  return (
    <section className="panel overflow-hidden mb-4">
      <div className="px-5 py-3 border-b border-border">
        <h3 className="font-bold text-[15px]">Oyma-oy jadval</h3>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
              <th className="text-left px-4 py-3">Oy</th>
              <th className="text-right px-4 py-3">Buyurtma qarzi</th>
              <th className="text-right px-4 py-3">Sotuv rejasi</th>
              <th className="text-right px-4 py-3">Rejalangan +/-</th>
              <th className="text-right px-4 py-3">Kirim</th>
              <th className="text-right px-4 py-3">Chiqim</th>
              <th className="text-right px-4 py-3">Farq</th>
              <th className="text-right px-4 py-3">Oy oxiri kassa</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const m = byMonth.get(r.month)!;
              const net = r.income - r.expense;
              return (
                <tr key={r.month} className={cn("border-b border-border last:border-0", r.current && "bg-blue-50/60", r.actual && "text-ink-soft")}>
                  <td className="px-4 py-2.5 font-semibold text-ink whitespace-nowrap">
                    {monthLabel(r.month)}
                    <span className="ml-2 text-[10px] font-bold uppercase text-ink-soft">{r.actual ? "haqiqat" : r.current ? "joriy" : "prognoz"}</span>
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">{r.actual ? "-" : nz(m.receivables + (r.current ? data.overdueReceivables : 0), cur)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">{r.actual ? "-" : nz(m.incomePlan, cur)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">
                    {r.actual || (!m.plannedIn && !m.plannedOut) ? (
                      "-"
                    ) : (
                      <>
                        {m.plannedIn > 0 && <span className="block text-success">+{formatMoney(m.plannedIn, cur)}</span>}
                        {m.plannedOut > 0 && <span className="block text-danger">-{formatMoney(m.plannedOut, cur)}</span>}
                      </>
                    )}
                  </td>
                  <td className={cn("px-4 py-2.5 text-right tabular-nums whitespace-nowrap", r.income && "text-success")}>{nz(r.income, cur)}</td>
                  <td className={cn("px-4 py-2.5 text-right tabular-nums whitespace-nowrap", r.expense && "text-danger")}>{nz(r.expense, cur)}</td>
                  <td className={cn("px-4 py-2.5 text-right tabular-nums whitespace-nowrap font-semibold", net < 0 && "text-danger")}>
                    {net === 0 ? "-" : `${net < 0 ? "-" : ""}${formatMoney(Math.abs(net), cur)}`}
                  </td>
                  <td className={cn("px-4 py-2.5 text-right tabular-nums whitespace-nowrap font-bold", (r.cash ?? 0) < 0 && "text-danger")}>
                    {r.cash === null ? "-" : formatMoney(r.cash, cur)}
                  </td>
                </tr>
              );
            })}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr className="border-t-2 border-border bg-panel-2 font-bold">
                <td className="px-4 py-2.5">Jami</td>
                <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">
                  {nz(rows.reduce((a, r) => a + (r.actual ? 0 : (byMonth.get(r.month)?.receivables ?? 0) + (r.current ? data.overdueReceivables : 0)), 0), cur)}
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">
                  {nz(rows.reduce((a, r) => a + (r.actual ? 0 : (byMonth.get(r.month)?.incomePlan ?? 0)), 0), cur)}
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">
                  {nz(rows.reduce((a, r) => a + (r.actual ? 0 : (byMonth.get(r.month)?.plannedIn ?? 0) - (byMonth.get(r.month)?.plannedOut ?? 0)), 0), cur)}
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap text-success">{nz(rows.reduce((a, r) => a + r.income, 0), cur)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap text-danger">{nz(rows.reduce((a, r) => a + r.expense, 0), cur)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">
                  {(() => {
                    const net = rows.reduce((a, r) => a + r.income - r.expense, 0);
                    return <span className={cn(net < 0 && "text-danger")}>{net === 0 ? "-" : `${net < 0 ? "-" : ""}${formatMoney(Math.abs(net), cur)}`}</span>;
                  })()}
                </td>
                <td className="px-4 py-2.5" />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </section>
  );
}

// ── Versiyalarni solishtirish ──────────────────────────────────

function CompareVersions({ data }: { data: ForecastData }) {
  const others = data.budgets.filter((b) => b.id !== data.budget!.id);
  const [otherId, setOtherId] = useState(others[0]?.id ?? "");
  const [views, setViews] = useState<{ a: BudgetView; b: BudgetView } | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!otherId) return;
    let cancelled = false;
    Promise.all([data.budget!.id, otherId].map((id) => fetch(`/api/moliya/byudjet/${id}`).then((r) => r.json())))
      .then(([a, b]) => {
        if (cancelled) return;
        if (!a.ok || !b.ok) setErr("Yuklab bo'lmadi");
        else {
          setErr("");
          setViews({ a: a.data.budget, b: b.data.budget });
        }
      })
      .catch(() => !cancelled && setErr("Yuklab bo'lmadi"));
    return () => {
      cancelled = true;
    };
  }, [otherId, data.budget]);

  const rows = useMemo(() => {
    if (!views) return [];
    const names = [...new Set([...views.a.lines.map((l) => `${l.type}|${l.name}`), ...views.b.lines.map((l) => `${l.type}|${l.name}`)])];
    const total = (v: BudgetView, key: string) => v.lines.filter((l) => `${l.type}|${l.name}` === key).reduce((s, l) => s + l.planTotal, 0);
    return names.map((key) => ({ key, type: key.split("|")[0], name: key.slice(key.indexOf("|") + 1), a: total(views.a, key), b: total(views.b, key) }));
  }, [views]);

  const cur = views?.a.currency ?? data.currency;
  return (
    <section className="panel overflow-hidden mb-4">
      <div className="p-4 border-b border-border flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">Versiyalarni solishtirish</h3>
        <div className="flex items-center gap-2 text-sm">
          <span className="text-ink-soft">v{data.budget!.version} bilan</span>
          <NativeSelect value={otherId} onChange={(e) => setOtherId(e.target.value)} className={cn(inputClass, "w-auto")} aria-label="Solishtiriladigan versiya">
            {others.map((b) => (
              <option key={b.id} value={b.id}>
                v{b.version} · {b.name}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>
      {err && <p className="p-4 text-sm text-danger">{err}</p>}
      {views && views.a.currency !== views.b.currency && (
        <p className="px-4 pt-3 text-xs text-amber-700">Versiyalar valyutasi har xil ({views.a.currency} va {views.b.currency}) - summalar to&apos;g&apos;ridan-to&apos;g&apos;ri solishtirilmaydi.</p>
      )}
      {views && (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                <th className="text-left px-4 py-3">Modda</th>
                <th className="text-right px-4 py-3">v{views.a.version}</th>
                <th className="text-right px-4 py-3">v{views.b.version}</th>
                <th className="text-right px-4 py-3">Farq</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const d = r.a - r.b;
                return (
                  <tr key={r.key} className="border-b border-border/50">
                    <td className="px-4 py-2">
                      <span className={cn("inline-block w-1.5 h-1.5 rounded-full mr-2", r.type === "income" ? "bg-success" : "bg-danger")} />
                      {r.name}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums whitespace-nowrap">{formatMoney(r.a, cur)}</td>
                    <td className="px-4 py-2 text-right tabular-nums whitespace-nowrap">{formatMoney(r.b, cur)}</td>
                    <td className={cn("px-4 py-2 text-right tabular-nums whitespace-nowrap font-semibold", Math.abs(d) < 0.5 ? "text-ink-soft" : d > 0 ? "text-ink" : "text-ink")}>
                      {Math.abs(d) < 0.5 ? "-" : `${d > 0 ? "+" : "-"}${formatMoney(Math.abs(d), cur)}`}
                    </td>
                  </tr>
                );
              })}
              <tr className="font-bold">
                <td className="px-4 py-2.5">Balans (reja)</td>
                <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">{formatMoney(views.a.totals.incomePlan - views.a.totals.expensePlan, cur)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">{formatMoney(views.b.totals.incomePlan - views.b.totals.expensePlan, cur)}</td>
                <td />
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ── Rejalangan to'lovlar ───────────────────────────────────────

type PlannedDraft = { id?: string; type: "income" | "expense"; title: string; amount: string; currency: string; dueDate: string; categoryId: string; note: string };

function PlannedManager({ data, categories, canWrite, options }: { data: ForecastData; categories: FinanceCategoryOption[]; canWrite: boolean; options?: FinanceOptions }) {
  const router = useRouter();
  const { confirm, Dialog } = useDialog();
  const saveRef = useRef(false);
  const todayStr = tashkentToday();
  const [status, setStatus] = useState<"all" | "PLANNED" | "PAID" | "CANCELLED">("PLANNED");
  const [draft, setDraft] = useState<PlannedDraft | null>(null);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const [payPreset, setPayPreset] = useState<PaymentPreset | null>(null);
  const items = data.planned.filter((p) => status === "all" || p.status === status);

  async function act(fn: () => Promise<unknown>, done?: string) {
    try {
      await fn();
      if (done) toast.success(done);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Xatolik");
    }
  }

  async function save() {
    if (!draft || saveRef.current) return;
    const amount = Number(draft.amount);
    if (!draft.title.trim()) return setErr("Nomini kiriting");
    if (!(amount > 0)) return setErr("Summa musbat bo'lishi kerak");
    if (!draft.dueDate) return setErr("Sanani kiriting");
    saveRef.current = true;
    setSaving(true);
    setErr("");
    try {
      const body = {
        type: draft.type,
        title: draft.title.trim(),
        amount,
        currency: draft.currency,
        dueDate: draft.dueDate,
        categoryId: draft.categoryId || null,
        note: draft.note.trim() || null,
      };
      if (draft.id) await postJson(`/api/moliya/rejalangan/${draft.id}`, body, "PATCH");
      else await postJson("/api/moliya/rejalangan", body);
      toast.success(draft.id ? `"${body.title}" saqlandi` : `"${body.title}" rejaga qo'shildi`);
      setDraft(null);
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Xatolik");
    } finally {
      saveRef.current = false;
      setSaving(false);
    }
  }

  const edit = (p: PlannedView) =>
    setDraft({
      id: p.id,
      type: p.type,
      title: p.title,
      amount: String(p.amount),
      currency: p.currency,
      dueDate: p.dueDate,
      categoryId: p.categoryId ?? "",
      note: p.note ?? "",
    });

  return (
    <section id="rejalangan" className="panel overflow-hidden mb-4 scroll-mt-20">
      {Dialog}
      <div className="p-4 border-b border-border flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-bold flex items-center gap-2">
            <CalendarClock size={16} /> Rejalangan to&apos;lovlar
          </h3>
          <p className="text-xs text-ink-soft">Kelajakdagi aniq bir martalik kirim yoki chiqim - prognozda o&apos;z oyida hisoblanadi</p>
        </div>
        <div className="flex items-center gap-2">
          <NativeSelect value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className={cn(inputClass, "w-auto")} aria-label="Holat">
            <option value="PLANNED">Rejada</option>
            <option value="PAID">To&apos;langan</option>
            <option value="CANCELLED">Bekor qilingan</option>
            <option value="all">Hammasi</option>
          </NativeSelect>
          {canWrite && (
            <button
              type="button"
              onClick={() => {
                setErr("");
                setDraft({ type: "expense", title: "", amount: "", currency: data.currency, dueDate: "", categoryId: "", note: "" });
              }}
              className="btn-primary"
            >
              <Plus size={15} aria-hidden /> Yangi rejalangan to&apos;lov
            </button>
          )}
        </div>
      </div>
      {items.length === 0 ? (
        <EmptyState
          title={status === "PLANNED" ? "Rejada to'lov yo'q" : "Ro'yxat bo'sh"}
          message="Kelajakdagi aniq bir martalik kirim yoki chiqimni rejalang - u prognozda o'z oyida hisoblanadi"
          icon={<CalendarClock size={22} />}
          action={
            canWrite ? (
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  setErr("");
                  setDraft({ type: "expense", title: "", amount: "", currency: data.currency, dueDate: "", categoryId: "", note: "" });
                }}
              >
                <Plus size={15} aria-hidden /> Qo&apos;shish
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                <th className="text-left px-4 py-3">Sana</th>
                <th className="text-left px-4 py-3">Nomi</th>
                <th className="text-left px-4 py-3">Kategoriya</th>
                <th className="text-right px-4 py-3">Summa</th>
                <th className="text-left px-4 py-3">Holat</th>
                {canWrite && (
                  <th className="px-4 py-3">
                    <span className="sr-only">Amallar</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id} className="border-b border-border/50">
                  <td className={cn("px-4 py-2.5 whitespace-nowrap", p.status === "PLANNED" && p.dueDate < todayStr && "text-danger font-semibold")}>
                    {formatDate(p.dueDate)}
                    {p.status === "PLANNED" && p.dueDate < todayStr && <span className="block text-[11px] font-bold">Muddati o&apos;tgan</span>}
                  </td>
                  <td className="px-4 py-2.5">
                    <p className="font-semibold">{p.title}</p>
                    {p.note && <p className="text-xs text-ink-soft">{p.note}</p>}
                  </td>
                  <td className="px-4 py-2.5 text-ink-soft">{p.categoryName ?? "-"}</td>
                  <td className={cn("px-4 py-2.5 text-right tabular-nums whitespace-nowrap font-bold whitespace-nowrap", p.type === "income" ? "text-success" : "text-danger")}>
                    {p.type === "income" ? "+" : "-"}
                    {formatMoney(p.amount, p.currency)}
                  </td>
                  <td className="px-4 py-2.5">
                    <span className={cn("chip", PLANNED_STATUS[p.status].cls)}>{PLANNED_STATUS[p.status].label}</span>
                    {p.paymentNumber && (
                      <Link
                        href={`/moliya/${p.paymentTrashed ? "korzina" : "tranzaksiyalar"}?q=${encodeURIComponent(p.paymentNumber)}`}
                        className="ml-1.5 text-[11px] text-primary hover:underline"
                        title={p.paymentTrashed ? "To'lov korzinada - tiklansa reja yana yopiladi" : "Rejani yopgan to'lov"}
                      >
                        {p.paymentNumber}
                        {p.paymentTrashed ? " (korzinada)" : ""}
                      </Link>
                    )}
                  </td>
                  {canWrite && (
                    <td className="px-4 py-2.5">
                      <div className="flex items-center justify-end gap-1">
                        {p.status === "PLANNED" && (
                          <>
                            {options && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPayPreset({
                                    kind: p.type === "income" ? "IN" : "OUT",
                                    amount: p.amount,
                                    currency: p.currency,
                                    categoryId: p.categoryId,
                                    description: p.title,
                                    plannedPaymentId: p.id,
                                    title: `To'landi - ${p.title}`,
                                  })
                                }
                                aria-label={`To'landi: ${p.title}`}
                                title="To'landi - to'lovni kiritish"
                                className="btn-soft h-8 px-2.5 text-xs text-success"
                              >
                                <Check size={14} aria-hidden /> To&apos;landi
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={async () => {
                                if (!(await confirm(`"${p.title}" rejasi bekor qilinsinmi? Keyin "Rejaga qaytarish" bilan tiklash mumkin.`, { title: "Rejani bekor qilish", confirmLabel: "Bekor qilish", cancelLabel: "Yo'q", danger: false }))) return;
                                await act(() => postJson(`/api/moliya/rejalangan/${p.id}`, { status: "CANCELLED" }, "PATCH"), `"${p.title}" bekor qilindi`);
                              }}
                              aria-label={`Bekor qilish: ${p.title}`}
                              title="Bekor qilish"
                              className="w-8 h-8 grid place-items-center rounded-lg hover:bg-panel-2 text-ink-soft"
                            >
                              <X size={14} aria-hidden />
                            </button>
                          </>
                        )}
                        {p.status !== "PLANNED" && (
                          <button
                            type="button"
                            onClick={() => act(() => postJson(`/api/moliya/rejalangan/${p.id}`, { status: "PLANNED" }, "PATCH"), `"${p.title}" rejaga qaytarildi`)}
                            title="Rejaga qaytarish"
                            aria-label={`Rejaga qaytarish: ${p.title}`}
                            className="w-8 h-8 grid place-items-center rounded-lg hover:bg-panel-2 text-ink-soft"
                          >
                            <RotateCcw size={14} aria-hidden />
                          </button>
                        )}
                        <button type="button" onClick={() => edit(p)} title="Tahrirlash" aria-label={`Tahrirlash: ${p.title}`} className="w-8 h-8 grid place-items-center rounded-lg hover:bg-panel-2 text-ink-soft">
                          <Pencil size={14} aria-hidden />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (!(await confirm(`"${p.title}" o'chirilsinmi?`, { title: "Rejalangan to'lovni o'chirish", confirmLabel: "O'chirish" }))) return;
                            await act(() => postJson(`/api/moliya/rejalangan/${p.id}`, undefined, "DELETE"), `"${p.title}" o'chirildi`);
                          }}
                          title="O'chirish"
                          aria-label={`O'chirish: ${p.title}`}
                          className="w-8 h-8 grid place-items-center rounded-lg hover:bg-danger/5 text-danger"
                        >
                          <Trash2 size={14} aria-hidden />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
            <tfoot>
              {[...new Set(items.map((x) => x.currency))].map((c) => {
                const inn = items.filter((x) => x.currency === c && x.type === "income").reduce((a, x) => a + x.amount, 0);
                const out = items.filter((x) => x.currency === c && x.type === "expense").reduce((a, x) => a + x.amount, 0);
                const net = inn - out;
                return (
                  <tr key={c} className="border-t-2 border-border bg-panel-2 font-bold">
                    <td className="px-4 py-2.5" colSpan={3}>
                      Jami ({c}){inn > 0 && out > 0 ? `: kirim ${formatMoney(inn, c)}, chiqim ${formatMoney(out, c)}` : ""}
                    </td>
                    <td className={cn("px-4 py-2.5 text-right tabular-nums whitespace-nowrap", net < 0 ? "text-danger" : "text-success")}>
                      {net < 0 ? "-" : "+"}
                      {formatMoney(Math.abs(net), c)}
                    </td>
                    <td colSpan={canWrite ? 2 : 1} />
                  </tr>
                );
              })}
            </tfoot>
          </table>
        </div>
      )}

      {options && (
        <PaymentModal open={!!payPreset} onClose={() => setPayPreset(null)} options={options} preset={payPreset} />
      )}

      {draft && (
        <Overlay
          title={draft.id ? "Rejalangan to'lovni tahrirlash" : "Yangi rejalangan to'lov"}
          onClose={() => setDraft(null)}
          size="max-w-lg"
          busy={saving}
          onSubmit={save}
          error={err}
          footer={
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDraft(null)} disabled={saving} className="btn-soft">
                Bekor qilish
              </button>
              <button type="submit" aria-busy={saving} disabled={saving} className="btn-primary">
                Saqlash
              </button>
            </div>
          }
        >
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Turi">
              <NativeSelect value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value as "income" | "expense", categoryId: "" })} className={inputClass}>
                <option value="expense">Chiqim</option>
                <option value="income">Kirim</option>
              </NativeSelect>
            </Field>
            <Field label="Sana">
              <DatePicker value={draft.dueDate} onChange={(v) => setDraft({ ...draft, dueDate: v })} />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Nomi" required>
                <input autoFocus value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} className={inputClass} placeholder="Masalan: Uskuna uchun oldindan to'lov" />
              </Field>
            </div>
            <Field label="Summa">
              <MoneyInput value={draft.amount} onChange={(v) => setDraft({ ...draft, amount: v })} className={inputClass} ariaLabel="Summa" decimals={draft.currency !== "UZS"} />
            </Field>
            <Field label="Valyuta">
              <NativeSelect value={draft.currency} onChange={(e) => setDraft({ ...draft, currency: e.target.value })} className={inputClass}>
                {["UZS", "USD", "EUR", "RUB"].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </NativeSelect>
            </Field>
            <div className="sm:col-span-2">
              <Field label="Kategoriya">
                <NativeSelect value={draft.categoryId} onChange={(e) => setDraft({ ...draft, categoryId: e.target.value })} className={inputClass}>
                  <option value="">Tanlanmagan</option>
                  {categories
                    .filter((c) => c.type === draft.type && (!c.archived || c.id === draft.categoryId) && !c.isSystem)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </NativeSelect>
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label="Izoh">
                <input value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} className={inputClass} />
              </Field>
            </div>
          </div>
        </Overlay>
      )}
    </section>
  );
}

// ── Chop etiladigan hisobot (ekranda yashirin) ─────────────────

function ForecastReport({
  data,
  p,
  advice,
  whatIf,
}: {
  data: ForecastData;
  p: Projection;
  advice: ReturnType<typeof deficitAdvice>;
  whatIf: WhatIf | null;
}) {
  const cur = data.currency;
  const expenseLines = data.lines.filter((l) => l.type === "expense");
  const incomeLines = data.lines.filter((l) => l.type === "income");
  const sumLine = (plan: number[]) => plan.reduce((a, b) => a + b, 0);
  const today = new Date().toLocaleDateString("ru-RU");
  return (
    <div className="forecast-report text-ink">
      <header className="mb-6 border-b border-border pb-4">
        <p className="text-xs uppercase tracking-widest text-ink-soft">OneShop · Moliya</p>
        <h1 className="text-2xl font-bold">Moliyaviy prognoz hisoboti - {data.year}</h1>
        <p className="text-sm text-ink-soft">
          Tuzilgan sana: {today}. Byudjet: {data.budget ? `v${data.budget.version} · ${data.budget.name} (${STATUS_LABEL[data.budget.status]})` : "yo'q"}. Valyuta:{" "}
          {cur}.
        </p>
      </header>

      <div className="grid grid-cols-4 gap-3 mb-6">
        {[
          ["Kutilayotgan tushum", p.income],
          ["Rejalashtirilgan xarajat", p.expense],
          ["Kutilayotgan balans", p.balance],
          ["Yil oxiri kassa", p.endCash],
        ].map(([l, v]) => (
          <div key={l as string} className="border border-border rounded-xl p-3">
            <p className="text-[11px] text-ink-soft">{l}</p>
            <p className="text-lg font-bold tabular-nums">{formatMoney(v as number, cur)}</p>
          </div>
        ))}
      </div>

      <h2 className="text-base font-bold mb-2">1. Pul oqimi oyma-oy</h2>
      <table className="w-full text-xs mb-6 border-collapse">
        <thead>
          <tr className="border-b border-border">
            <th className="text-left py-1">Oy</th>
            <th className="text-right py-1">Kirim</th>
            <th className="text-right py-1">Chiqim</th>
            <th className="text-right py-1">Farq</th>
            <th className="text-right py-1">Kassa</th>
          </tr>
        </thead>
        <tbody>
          {p.rows.map((r) => (
            <tr key={r.month} className="border-b border-border/50">
              <td className="py-1">
                {monthLabel(r.month)} {r.actual ? "(haqiqat)" : r.current ? "(joriy)" : ""}
              </td>
              <td className="text-right py-1 tabular-nums">{formatMoney(r.income, cur)}</td>
              <td className="text-right py-1 tabular-nums">{formatMoney(r.expense, cur)}</td>
              <td className="text-right py-1 tabular-nums">{formatMoney(r.income - r.expense, cur)}</td>
              <td className="text-right py-1 tabular-nums">{r.cash === null ? "-" : formatMoney(r.cash, cur)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2 className="text-base font-bold mb-2">2. Xarajatlar smetasi</h2>
      <table className="w-full text-xs mb-6 border-collapse">
        <tbody>
          {expenseLines.map((l) => (
            <tr key={l.name} className="border-b border-border/50">
              <td className="py-1">{l.name}</td>
              <td className="text-right py-1 tabular-nums">{formatMoney(sumLine(l.plan), cur)}</td>
            </tr>
          ))}
          {incomeLines.length > 0 && (
            <tr>
              <td colSpan={2} className="pt-3 pb-1 font-bold">
                Sotuv rejasi
              </td>
            </tr>
          )}
          {incomeLines.map((l) => (
            <tr key={l.name} className="border-b border-border/50">
              <td className="py-1">{l.name}</td>
              <td className="text-right py-1 tabular-nums">{formatMoney(sumLine(l.plan), cur)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2 className="text-base font-bold mb-2">3. Tavsiyalar</h2>
      <div className="text-sm mb-6">
        {!advice || advice.deficit <= 0 ? (
          <p>Yil oxirigacha kassa yetarli. Eng past nuqta: {advice ? `${monthLabel(advice.minMonth)} - ${formatMoney(advice.minCash, cur)}` : "-"}.</p>
        ) : (
          <ul className="list-disc ml-5 space-y-1">
            <li>
              Defitsit: {formatMoney(advice.deficit, cur)} ({monthLabel(advice.minMonth)})
            </li>
            {advice.collectOverdue > 0 && <li>Muddati o&apos;tgan qarzlarni undirish: {formatMoney(advice.collectOverdue, cur)}</li>}
            {advice.cutOtherPct !== null && <li>Oyliksiz xarajatlarni {advice.cutOtherPct}% qisqartirish</li>}
            {advice.extraPerMonth !== null && <li>Har oy qo&apos;shimcha {formatMoney(advice.extraPerMonth, cur)} sotuv</li>}
          </ul>
        )}
        {whatIf && (
          <p className="mt-2 text-xs text-ink-soft">
            Hisobot &quot;Agar...&quot; sozlamalari bilan: qo&apos;shimcha tushum {formatMoney(whatIf.extraIncome, cur)} ({monthLabel(whatIf.fromMonth)}dan), sotuv{" "}
            {whatIf.salesPct}%, oyliklar {whatIf.salaryPct}%, boshqa xarajatlar {whatIf.otherPct}%.
          </p>
        )}
      </div>

      <h2 className="text-base font-bold mb-2">Izohlar - hisob qanday tuzildi</h2>
      <ul className="text-xs text-ink-soft list-disc ml-5 space-y-0.5">
        <li>O&apos;tgan oylar - tasdiqlangan operatsiyalar (ko&apos;chirish va balans to&apos;g&apos;rilashsiz).</li>
        <li>Kelgusi tushum - buyurtmalarning to&apos;lanmagan qoldig&apos;i (bo&apos;lib to&apos;lash jadvali yoki yetkazish sanasi bo&apos;yicha) va byudjetdagi sotuv rejasi.</li>
        <li>Xarajat - byudjet moddalari: oyliklar hisob-kitobdan, takroriy to&apos;lovlar jadvaldan, qolgani qo&apos;lda.</li>
        <li>Rejalangan to&apos;lovlar va &quot;kutilmoqda&quot; holatidagi operatsiyalar o&apos;z oyida; muddati o&apos;tganlari joriy oyda.</li>
        <li>Kassa hozirgi faol hisoblar qoldig&apos;idan boshlanadi; ta&apos;minotchilarga qarz joriy oyda to&apos;lanadi deb olinadi.</li>
      </ul>
    </div>
  );
}
