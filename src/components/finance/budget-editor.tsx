"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Tip from "@/components/tip";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowDown, ArrowUp, Check, Copy, Pencil, Plus, Save, Trash2, X, ChevronDown, ChevronRight } from "lucide-react";
import { cn, formatDate, formatMoney } from "@/lib/utils";
import { toast } from "@/components/toast";
import { useDialog } from "@/components/use-dialog";
import MoneyInput from "@/components/money-input";
import { monthLabel, progressPct, type LineSource, type LineType } from "@/lib/forecast-core";
import type { BudgetSummary, BudgetView } from "@/lib/budget";
import type { FinanceCategoryOption } from "@/lib/finance-options";
import { Field, inputClass, postJson } from "./ui";
import Select, { NativeSelect } from "@/components/select";
import { FilterButton, FilterChips, FilterField, FilterPanel, type FilterChip } from "@/components/filters";

const STATUS: Record<BudgetSummary["status"], { label: string; cls: string }> = {
  DRAFT: { label: "Qoralama", cls: "bg-amber-100 text-amber-700" },
  APPROVED: { label: "Tasdiqlangan", cls: "bg-success/10 text-success" },
  ARCHIVED: { label: "Arxiv", cls: "bg-gray-100 text-ink-soft" },
};

const SOURCE_LABEL: Record<LineSource, string> = {
  MANUAL: "Qo'lda",
  PAYROLL: "Oyliklardan",
  RECURRING: "Takroriy to'lovlardan",
};

interface DraftLine {
  key: string;
  type: LineType;
  name: string;
  note: string;
  source: LineSource;
  monthlyAmount: string;
  months: string[];
  categoryIds: string[];
}

let keySeq = 0;
const newKey = () => `l${++keySeq}`;

// Byudjet (smeta): versiyalar, moddalar reja/haqiqat bilan, oyma-oy jadval.
// Qoralama qalamcha bilan tahrirlanadi; tasdiqlangani o'zgarmaydi - undan nusxa ochiladi.
export default function BudgetEditor({
  year,
  budgets,
  budget,
  categories,
  canWrite,
  canManage,
}: {
  year: number;
  budgets: BudgetSummary[];
  budget: BudgetView | null;
  categories: FinanceCategoryOption[];
  canWrite: boolean;
  canManage: boolean;
}) {
  const router = useRouter();
  const { confirm, Dialog } = useDialog();
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [initialSnap, setInitialSnap] = useState("");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<{ name: string; note: string; currency: string; lines: DraftLine[] } | null>(null);
  const [typeFilter, setTypeFilter] = useState<"all" | LineType>("all");
  const [stateFilter, setStateFilter] = useState<"all" | "over" | "under">("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());

  const cur = budget?.currency ?? "UZS";
  const months = budget?.months ?? [];
  const idx = months.map((m, i) => ((!from || m >= from) && (!to || m <= to) ? i : -1)).filter((i) => i >= 0);
  const pick = (a: number[]) => idx.reduce((s, i) => s + (a[i] ?? 0), 0);

  async function run(fn: () => Promise<unknown>, after?: (r: unknown) => void, done?: string) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const r = await fn();
      after?.(r);
      if (done) toast.success(done);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Xatolik");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const dirty = editing && !!draft && JSON.stringify(draft) !== initialSnap;
  // Saqlanmagan o'zgarish bilan sahifadan chiqishdan oldin ogohlantirish
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [dirty]);

  async function cancelEdit() {
    if (dirty && !(await confirm("Saqlanmagan o'zgarishlar yo'qoladi. Bekor qilinsinmi?", { title: "Tahrirni bekor qilish", confirmLabel: "Bekor qilish", cancelLabel: "Davom etish" }))) return;
    setEditing(false);
    setDraft(null);
  }

  function startEdit() {
    if (!budget) return;
    const next = {
      name: budget.name,
      note: budget.note ?? "",
      currency: budget.currency,
      lines: budget.lines.map((l) => ({
        key: newKey(),
        type: l.type,
        name: l.name,
        note: l.note ?? "",
        source: l.source,
        monthlyAmount: String(l.monthlyAmount),
        months: l.months,
        categoryIds: l.categoryIds,
      })),
    };
    setInitialSnap(JSON.stringify(next));
    setDraft(next);
    setEditing(true);
  }

  async function create(copyFromId?: string) {
    await run(
      () => postJson<{ id: string }>("/api/moliya/byudjet", { year, copyFromId: copyFromId ?? null }),
      (r) => router.push(`/moliya/byudjet?year=${year}&id=${(r as { id: string }).id}`),
      copyFromId ? "Byudjet nusxasi ochildi" : "Yangi byudjet versiyasi yaratildi"
    );
  }

  async function save() {
    if (!budget || !draft) return;
    const bad = draft.lines.find((l) => !l.name.trim());
    if (bad) return void toast.error("Har bir moddaning nomi bo'lishi kerak");
    await run(
      () =>
        postJson(
          `/api/moliya/byudjet/${budget.id}`,
          {
            name: draft.name.trim() || budget.name,
            note: draft.note.trim() || null,
            currency: draft.currency,
            lines: draft.lines.map((l) => ({
              type: l.type,
              name: l.name.trim(),
              note: l.note.trim() || null,
              source: l.type === "income" ? "MANUAL" : l.source,
              monthlyAmount: Number(l.monthlyAmount) || 0,
              months: l.months,
              categoryIds: l.source === "MANUAL" ? l.categoryIds : [],
            })),
          },
          "PATCH"
        ),
      () => {
        setEditing(false);
        setDraft(null);
      },
      "Byudjet saqlandi"
    );
  }

  const lines = (budget?.lines ?? []).filter((l) => {
    if (typeFilter !== "all" && l.type !== typeFilter) return false;
    if (stateFilter === "all") return true;
    const plan = pick(l.plan);
    const actual = pick(l.actual);
    // Chiqimda rejadan oshish yomon, kirimda - rejadan kam bo'lish
    const over = l.type === "expense" ? actual > plan : actual < plan;
    return stateFilter === "over" ? over : !over;
  });

  const resetFilters = () => {
    setTypeFilter("all");
    setStateFilter("all");
    setFrom("");
    setTo("");
  };
  const chips: FilterChip[] = [];
  if (typeFilter !== "all") chips.push({ key: "type", label: `Moddalar: ${typeFilter === "income" ? "Kirim" : "Chiqim"}`, onRemove: () => setTypeFilter("all") });
  if (stateFilter !== "all")
    chips.push({ key: "state", label: stateFilter === "over" ? "Rejadan chetga chiqqan" : "Reja doirasida", onRemove: () => setStateFilter("all") });
  if (from) chips.push({ key: "from", label: `Oydan: ${monthLabel(from)}`, onRemove: () => setFrom("") });
  if (to) chips.push({ key: "to", label: `Oygacha: ${monthLabel(to)}`, onRemove: () => setTo("") });

  return (
    <div>
      {Dialog}
      {/* Yil va versiya */}
      <div className="panel p-4 mb-4 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          {[year - 1, year, year + 1].map((y) => (
            <Link
              key={y}
              href={`/moliya/byudjet?year=${y}`}
              aria-current={y === year ? "page" : undefined}
              className={cn(
                "px-3 py-1.5 inline-flex items-center rounded-lg text-[13px] font-semibold transition-colors",
                y === year ? "bg-ink text-panel" : "text-ink-soft hover:text-ink hover:bg-panel-2"
              )}
            >
              {y}
            </Link>
          ))}
        </div>
        {budgets.length > 0 && (
          <NativeSelect
            aria-label="Byudjet versiyasi"
            value={budget?.id ?? ""}
            onChange={(e) => router.push(`/moliya/byudjet?year=${year}&id=${e.target.value}`)}
            className={cn(inputClass, "w-auto min-w-[220px]")}
          >
            {budgets.map((b) => (
              <option key={b.id} value={b.id}>
                v{b.version} · {b.name} ({STATUS[b.status].label})
              </option>
            ))}
          </NativeSelect>
        )}
        {budget && <span className={cn("chip", STATUS[budget.status].cls)}>{STATUS[budget.status].label}</span>}
        <div className="flex-1" />
        {canWrite && !editing && (
          <>
            {budget?.status === "DRAFT" && (
              <button type="button" onClick={startEdit} className="btn-soft">
                <Pencil size={14} aria-hidden /> Tahrirlash
              </button>
            )}
            {budget && budget.status !== "DRAFT" && (
              <button type="button" onClick={() => create(budget.id)} disabled={busy} className="btn-soft" title="Tasdiqlangan versiya o'zgarmaydi - nusxasi ochiladi">
                <Pencil size={14} aria-hidden /> Nusxada tahrirlash
              </button>
            )}
            {budget?.status === "DRAFT" && (
              <button type="button" onClick={() => create(budget.id)} disabled={busy} className="btn-soft" title="Shu qoralamadan nusxa ochish">
                <Copy size={14} aria-hidden /> Nusxa ochish
              </button>
            )}
            <button type="button" onClick={() => create()} disabled={busy} className={budget?.status === "DRAFT" && canManage ? "btn-soft" : "btn-primary"}>
              <Plus size={15} aria-hidden /> Yangi versiya
            </button>
            {budget?.status === "DRAFT" && canManage && (
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  if (!(await confirm(`"${budget.name}" tasdiqlansinmi? Shu yilning oldingi tasdiqlangan versiyasi arxivga o'tadi. Bu amalni qaytarib bo'lmaydi.`, { title: "Byudjetni tasdiqlash", confirmLabel: "Tasdiqlash", danger: false }))) return;
                  await run(() => postJson(`/api/moliya/byudjet/${budget.id}/approve`), undefined, "Byudjet tasdiqlandi");
                }}
                className="btn-success"
              >
                <Check size={15} aria-hidden /> Tasdiqlash
              </button>
            )}
            {budget?.status === "DRAFT" && (
              <button
                type="button"
                disabled={busy}
                aria-label="Qoralamani o'chirish"
                title="Qoralamani o'chirish"
                onClick={async () => {
                  if (!(await confirm(`"${budget.name}" qoralamasi o'chirilsinmi?`, { title: "Qoralamani o'chirish", confirmLabel: "O'chirish" }))) return;
                  await run(() => postJson(`/api/moliya/byudjet/${budget.id}`, undefined, "DELETE"), () => router.push(`/moliya/byudjet?year=${year}`), "Qoralama o'chirildi");
                }}
                className="w-9 h-9 grid place-items-center rounded-xl text-danger hover:bg-danger/5"
              >
                <Trash2 size={16} aria-hidden />
              </button>
            )}
          </>
        )}
      </div>

      {!budget ? (
        <div className="panel p-10 text-center">
          <p className="font-semibold mb-1">{year} yil uchun byudjet yo&apos;q</p>
          <p className="text-sm text-ink-soft mb-4">
            Yangi versiya oylik, takroriy to&apos;lovlar va har kategoriya bo&apos;yicha moddalar bilan ochiladi (so&apos;nggi 3 oyning o&apos;rtachasi).
          </p>
          {canWrite && (
            <button type="button" onClick={() => create()} disabled={busy} className="btn-primary mx-auto">
              <Plus size={15} aria-hidden /> Byudjet yaratish
            </button>
          )}
        </div>
      ) : editing && draft ? (
        <LineEditor
          draft={draft}
          setDraft={setDraft}
          months={months}
          categories={categories}
          busy={busy}
          dirty={dirty}
          onCancel={cancelEdit}
          onSave={save}
        />
      ) : (
        <>
          {(budget.missingRate > 0 || budget.lines.some((l) => l.estimated)) && (
            <div className="panel p-3 mb-4 border-amber-200 bg-amber-50 text-sm text-amber-800 space-y-1">
              {budget.missingRate > 0 && (
                <p className="flex items-center gap-2">
                  <AlertTriangle size={15} /> {budget.missingRate} ta operatsiya kurs yo&apos;qligi uchun haqiqatga kirmadi.{" "}
                  <Link href="/moliya/tranzaksiyalar?norate=1" className="underline font-semibold">
                    Ko&apos;rish
                  </Link>
                </p>
              )}
              {budget.lines.some((l) => l.estimated) && (
                <p className="flex items-center gap-2">
                  <AlertTriangle size={15} /> Oyligi hali hisoblanmagan oylarda xodimlar okladi (yoki modda summasi) taxmin sifatida olindi.
                </p>
              )}
            </div>
          )}

          <Kpis budget={budget} pick={pick} />

          {/* Moddalar */}
          <section className="panel overflow-hidden mb-4">
            <div className="px-5 py-3 border-b border-border flex items-center justify-between gap-2">
              <h3 className="font-bold text-[15px] flex items-center gap-2">
                Moddalar <span className="chip bg-slate-100 text-slate-700">{lines.length} ta</span>
              </h3>
              <FilterButton open={filtersOpen} activeCount={chips.length} onToggle={() => setFiltersOpen((o) => !o)} />
            </div>
            {filtersOpen ? (
              <div className="p-4 border-b border-border">
                <FilterPanel activeCount={chips.length} onReset={resetFilters} onClose={() => setFiltersOpen(false)}>
                  <FilterField label="Moddalar">
                    <Select
                      value={typeFilter}
                      onChange={(v) => setTypeFilter(v as typeof typeFilter)}
                      options={[
                        { value: "all", label: "Hammasi" },
                        { value: "income", label: "Kirim" },
                        { value: "expense", label: "Chiqim" },
                      ]}
                    />
                  </FilterField>
                  <FilterField label="Bajarilishi">
                    <Select
                      value={stateFilter}
                      onChange={(v) => setStateFilter(v as typeof stateFilter)}
                      options={[
                        { value: "all", label: "Hammasi" },
                        { value: "over", label: "Rejadan chetga chiqqan" },
                        { value: "under", label: "Reja doirasida" },
                      ]}
                    />
                  </FilterField>
                  <FilterField label="Oydan">
                    <Select value={from} onChange={setFrom} options={[{ value: "", label: "Boshidan" }, ...months.map((m) => ({ value: m, label: monthLabel(m) }))]} />
                  </FilterField>
                  <FilterField label="Oygacha">
                    <Select value={to} onChange={setTo} options={[{ value: "", label: "Oxirigacha" }, ...months.map((m) => ({ value: m, label: monthLabel(m) }))]} />
                  </FilterField>
                </FilterPanel>
              </div>
            ) : (
              chips.length > 0 && (
                <div className="px-5 py-2.5 border-b border-border">
                  <FilterChips chips={chips} onReset={resetFilters} />
                </div>
              )
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                    <th className="text-left px-4 py-3">Modda</th>
                    <th className="text-left px-4 py-3">Manba</th>
                    <th className="text-right px-4 py-3">Oylik</th>
                    <th className="text-right px-4 py-3">Reja <Tip k="reja-fakt" /></th>
                    <th className="text-right px-4 py-3">Haqiqat</th>
                    <th className="px-4 py-3 w-40">Bajarilishi</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l) => {
                    const plan = pick(l.plan);
                    const actual = pick(l.actual);
                    const pct = progressPct(actual, plan);
                    const bad = l.type === "expense" ? actual > plan : actual < plan && idx.some((i) => months[i] < budget.currentMonth);
                    const isOpen = open.has(l.id);
                    return (
                      <FragmentRow key={l.id}>
                        <tr className="border-b border-border hover:bg-panel-2">
                          <td className="px-4 py-2.5">
                            <button
                              type="button"
                              onClick={() => setOpen((s) => {
                                const n = new Set(s);
                                if (n.has(l.id)) n.delete(l.id);
                                else n.add(l.id);
                                return n;
                              })}
                              className="flex items-center gap-1.5 text-left font-semibold"
                              aria-expanded={isOpen}
                            >
                              {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                              <span className={cn("w-1.5 h-1.5 rounded-full", l.type === "income" ? "bg-success" : "bg-danger")} />
                              {l.name}
                            </button>
                            {l.note && <p className="text-xs text-ink-soft ml-6">{l.note}</p>}
                          </td>
                          <td className="px-4 py-2.5 text-xs text-ink-soft">
                            {SOURCE_LABEL[l.source]}
                            {l.estimated && <span title="Oyligi hisoblanmagan oylarda taxminiy summa"> · taxmin</span>}
                          </td>
                          <MoneyCell v={l.source === "MANUAL" ? l.monthlyAmount : 0} cur={cur} />
                          <MoneyCell v={plan} cur={cur} />
                          <MoneyCell v={actual} cur={cur} cls="font-semibold" />
                          <td className="px-4 py-2.5">
                            {pct === null ? (
                              <span className="text-xs text-ink-soft">-</span>
                            ) : (
                              <div className="flex items-center gap-2">
                                <div className="flex-1 h-1.5 rounded-full bg-gray-100 overflow-hidden">
                                  <div className={cn("h-full rounded-full", bad ? "bg-danger" : "bg-primary")} style={{ width: `${Math.min(100, pct)}%` }} />
                                </div>
                                <span className={cn("text-xs tabular-nums w-10 text-right", bad && "text-danger font-semibold")}>{pct}%</span>
                              </div>
                            )}
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="border-b border-border/50 bg-gray-50/40">
                            <td colSpan={6} className="px-4 py-3">
                              <div className="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-12 gap-1.5 text-xs">
                                {idx.map((i) => (
                                  <div key={i} className="rounded-lg bg-panel border border-border px-2 py-1.5">
                                    <p className="font-semibold text-ink-soft">{monthLabel(months[i])}</p>
                                    <p className="tabular-nums">{formatMoney(l.plan[i], cur)}</p>
                                    <p className={cn("tabular-nums font-semibold", l.type === "expense" && l.actual[i] > l.plan[i] ? "text-danger" : "text-ink")}>
                                      {formatMoney(l.actual[i], cur)}
                                    </p>
                                  </div>
                                ))}
                              </div>
                              <p className="text-[11px] text-ink-soft mt-1.5">Har katakda: yuqorida reja, pastda haqiqat</p>
                            </td>
                          </tr>
                        )}
                      </FragmentRow>
                    );
                  })}
                  {lines.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-ink-soft">
                        Filtrga mos modda yo&apos;q
                      </td>
                    </tr>
                  )}
                </tbody>
                {lines.length > 0 && (
                  <tfoot>
                    {(["income", "expense"] as const).map((t) => {
                      const ls = lines.filter((l) => l.type === t);
                      if (ls.length === 0) return null;
                      return (
                        <tr key={t} className="border-t-2 border-border bg-panel-2 font-bold">
                          <td className="px-4 py-2.5" colSpan={3}>
                            Jami {t === "income" ? "kirim" : "chiqim"}
                          </td>
                          <MoneyCell v={ls.reduce((a, l) => a + pick(l.plan), 0)} cur={cur} cls="font-bold" />
                          <MoneyCell v={ls.reduce((a, l) => a + pick(l.actual), 0)} cur={cur} cls={cn("font-bold", t === "income" ? "text-success" : "text-danger")} />
                          <td />
                        </tr>
                      );
                    })}
                  </tfoot>
                )}
              </table>
            </div>
          </section>

          {/* Oyma-oy */}
          <section className="panel overflow-hidden">
            <div className="px-5 py-3 border-b border-border">
              <h3 className="font-bold text-[15px]">Oyma-oy</h3>
              <p className="text-xs text-ink-soft">&quot;Moddasiz&quot; - hech qaysi chiqim moddasiga tushmagan xarajat</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                    <th className="text-left px-4 py-3">Oy</th>
                    <th className="text-right px-4 py-3">Kirim reja</th>
                    <th className="text-right px-4 py-3">Kirim haqiqat</th>
                    <th className="text-right px-4 py-3">Chiqim reja</th>
                    <th className="text-right px-4 py-3">Chiqim haqiqat</th>
                    <th className="text-right px-4 py-3">Moddasiz</th>
                    <th className="text-right px-4 py-3">Farq (haqiqat)</th>
                  </tr>
                </thead>
                <tbody>
                  {idx.map((i) => {
                    const net = budget.income.actual[i] - budget.expense.actual[i];
                    return (
                      <tr key={i} className={cn("border-b border-border last:border-0", months[i] === budget.currentMonth && "bg-blue-50/60")}>
                        <td className="px-4 py-2.5 font-semibold">{monthLabel(months[i])}</td>
                        <MoneyCell v={budget.income.plan[i]} cur={cur} cls="text-ink-soft" />
                        <MoneyCell v={budget.income.actual[i]} cur={cur} cls="text-success" />
                        <MoneyCell v={budget.expense.plan[i]} cur={cur} cls="text-ink-soft" />
                        <MoneyCell v={budget.expense.actual[i]} cur={cur} cls="text-danger" />
                        <MoneyCell v={budget.expense.unlinked[i]} cur={cur} cls="text-ink-soft" />
                        <MoneyCell v={net} cur={cur} cls={cn("font-semibold", net < 0 && "text-danger")} />
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-border bg-panel-2 font-bold">
                    <td className="px-4 py-2.5">Jami</td>
                    <MoneyCell v={idx.reduce((a, i) => a + budget.income.plan[i], 0)} cur={cur} cls="font-bold" />
                    <MoneyCell v={idx.reduce((a, i) => a + budget.income.actual[i], 0)} cur={cur} cls="text-success font-bold" />
                    <MoneyCell v={idx.reduce((a, i) => a + budget.expense.plan[i], 0)} cur={cur} cls="font-bold" />
                    <MoneyCell v={idx.reduce((a, i) => a + budget.expense.actual[i], 0)} cur={cur} cls="text-danger font-bold" />
                    <MoneyCell v={idx.reduce((a, i) => a + budget.expense.unlinked[i], 0)} cur={cur} cls="font-bold" />
                    <MoneyCell
                      v={idx.reduce((a, i) => a + budget.income.actual[i] - budget.expense.actual[i], 0)}
                      cur={cur}
                      cls="font-bold"
                    />
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
          <p className="text-xs text-ink-soft mt-3">
            {budget.createdByName && <>Yaratgan: {budget.createdByName}. </>}
            {budget.approvedByName && budget.approvedAt && (
              <>
                Tasdiqlagan: {budget.approvedByName}, {formatDate(budget.approvedAt)}.
              </>
            )}
          </p>
        </>
      )}
    </div>
  );
}

/** Oyma-oy katagi: 0 - neytral "-" (bo'sh oylar ko'zni chalg'itmasin) */
function MoneyCell({ v, cur, cls }: { v: number; cur: string; cls?: string }) {
  const zero = Math.abs(v) < 0.005;
  return (
    <td className={cn("px-4 py-2.5 text-right tabular-nums whitespace-nowrap", zero ? "text-ink-soft" : cls)}>
      {zero ? "-" : `${v < 0 ? "-" : ""}${formatMoney(Math.abs(v), cur)}`}
    </td>
  );
}

function FragmentRow({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

function Kpis({ budget, pick }: { budget: BudgetView; pick: (a: number[]) => number }) {
  const cur = budget.currency;
  // Bajarilish shu oygacha bo'lgan reja bilan solishtiriladi; yillik reja alohida
  const toDate = (a: number[]) => pick(a.map((v, i) => (budget.months[i] <= budget.currentMonth ? v : 0)));
  const items = [
    { label: "Kirim", plan: budget.income.plan, actual: budget.income.actual, good: (a: number, p: number) => a >= p },
    { label: "Chiqim", plan: budget.expense.plan, actual: budget.expense.actual, good: (a: number, p: number) => a <= p },
    {
      label: "Balans",
      plan: budget.income.plan.map((v, i) => v - budget.expense.plan[i]),
      actual: budget.income.actual.map((v, i) => v - budget.expense.actual[i]),
      good: (a: number) => a >= 0,
    },
  ];
  return (
    <div className="grid sm:grid-cols-3 gap-4 mb-4">
      {items.map((k) => {
        const actual = pick(k.actual);
        const planToDate = toDate(k.plan);
        return (
          <div key={k.label} className="panel p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-ink-soft mb-1.5">{k.label} (haqiqat)</p>
            <p
              className={cn(
                "text-xl font-extrabold tabular-nums",
                // Kirim doim yashil; chiqim rejadan oshsa va balans manfiy bo'lsa - qizil
                k.label === "Kirim" ? "text-success" : !k.good(actual, planToDate) ? "text-danger" : "text-ink"
              )}
            >
              {actual < 0 ? "-" : ""}
              {formatMoney(Math.abs(actual), cur)}
            </p>
            {k.label === "Kirim" && !k.good(actual, planToDate) && planToDate > 0 && (
              <p className="text-xs text-amber-700 font-semibold">Rejadan {formatMoney(planToDate - actual, cur)} kam</p>
            )}
            <p className="text-xs text-ink-soft tabular-nums">
              Shu oygacha reja: {formatMoney(planToDate, cur)} · Yil: {formatMoney(pick(k.plan), cur)}
            </p>
          </div>
        );
      })}
    </div>
  );
}

// ── Tahrir ──────────────────────────────────────────────────────

function LineEditor({
  draft,
  setDraft,
  months,
  categories,
  busy,
  dirty,
  onCancel,
  onSave,
}: {
  dirty: boolean;
  draft: { name: string; note: string; currency: string; lines: DraftLine[] };
  setDraft: React.Dispatch<React.SetStateAction<{ name: string; note: string; currency: string; lines: DraftLine[] } | null>>;
  months: string[];
  categories: FinanceCategoryOption[];
  busy: boolean;
  onCancel: () => void;
  onSave: () => void;
}) {
  const setLine = (key: string, patch: Partial<DraftLine>) =>
    setDraft({ ...draft, lines: draft.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) });
  const move = (i: number, d: number) => {
    const lines = [...draft.lines];
    const j = i + d;
    if (j < 0 || j >= lines.length) return;
    [lines[i], lines[j]] = [lines[j], lines[i]];
    setDraft({ ...draft, lines });
  };
  const catName = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);
  const total = (t: LineType) =>
    draft.lines.filter((l) => l.type === t && l.source === "MANUAL").reduce((s, l) => s + (Number(l.monthlyAmount) || 0) * l.months.length, 0);

  return (
    <div className="space-y-4">
      <div className="panel p-4 grid sm:grid-cols-[1fr_1fr_140px] gap-3">
        <Field label="Nomi">
          <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Izoh">
          <input value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Valyuta">
          <NativeSelect value={draft.currency} onChange={(e) => setDraft({ ...draft, currency: e.target.value })} className={inputClass}>
            {["UZS", "USD", "EUR", "RUB"].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </NativeSelect>
        </Field>
      </div>

      <div className="space-y-2">
        {draft.lines.map((l, i) => (
          <div key={l.key} className="panel p-3">
            <div className="grid gap-2 lg:grid-cols-[110px_minmax(0,1.4fr)_170px_150px_auto] items-end">
              <Field label="Turi">
                <NativeSelect
                  value={l.type}
                  onChange={(e) => setLine(l.key, { type: e.target.value as LineType, source: "MANUAL", categoryIds: [] })}
                  className={inputClass}
                >
                  <option value="expense">Chiqim</option>
                  <option value="income">Kirim</option>
                </NativeSelect>
              </Field>
              <Field label="Nomi">
                <input value={l.name} onChange={(e) => setLine(l.key, { name: e.target.value })} className={inputClass} />
              </Field>
              <Field label="Manba">
                <NativeSelect
                  value={l.source}
                  disabled={l.type === "income"}
                  onChange={(e) => setLine(l.key, { source: e.target.value as LineSource })}
                  className={inputClass}
                >
                  {(Object.keys(SOURCE_LABEL) as LineSource[]).map((s) => (
                    <option key={s} value={s}>
                      {SOURCE_LABEL[s]}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label={l.source === "MANUAL" ? "Oylik summa" : "Taxminiy oylik"}>
                <MoneyInput
                  value={l.monthlyAmount}
                  onChange={(v) => setLine(l.key, { monthlyAmount: v })}
                  currency={draft.currency}
                  className={inputClass}
                  ariaLabel={`Oylik summa: ${l.name}`}
                  disabled={l.source === "RECURRING"}
                />
              </Field>
              <div className="flex items-center gap-1 pb-1">
                <button type="button" onClick={() => move(i, -1)} title="Yuqoriga" aria-label="Yuqoriga" className="w-8 h-8 grid place-items-center rounded-lg hover:bg-panel-2 text-ink-soft">
                  <ArrowUp size={14} aria-hidden />
                </button>
                <button type="button" onClick={() => move(i, 1)} title="Pastga" aria-label="Pastga" className="w-8 h-8 grid place-items-center rounded-lg hover:bg-panel-2 text-ink-soft">
                  <ArrowDown size={14} aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    // Olib tashlash darhol, lekin toastda "Qaytarish" bilan (o'sha joyiga qaytadi)
                    const idx = draft.lines.findIndex((x) => x.key === l.key);
                    const removed = l;
                    setDraft({ ...draft, lines: draft.lines.filter((x) => x.key !== l.key) });
                    toast.info(`"${l.name || "Modda"}" olib tashlandi`, {
                      action: {
                        label: "Qaytarish",
                        onClick: () =>
                          setDraft((d) =>
                            d && !d.lines.some((x) => x.key === removed.key)
                              ? { ...d, lines: [...d.lines.slice(0, idx), removed, ...d.lines.slice(idx)] }
                              : d
                          ),
                      },
                    });
                  }}
                  title="Moddani olib tashlash"
                  aria-label={`O'chirish: ${l.name || "modda"}`}
                  className="w-8 h-8 grid place-items-center rounded-lg hover:bg-danger/5 text-danger"
                >
                  <Trash2 size={14} aria-hidden />
                </button>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1">
              <span className="text-xs text-ink-soft mr-1">Oylar:</span>
              {months.map((m) => {
                const on = l.months.includes(m);
                return (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setLine(l.key, { months: on ? l.months.filter((x) => x !== m) : [...l.months, m].sort() })}
                    className={cn(
                      "px-2 py-0.5 rounded-md text-xs font-semibold border",
                      on ? "bg-primary/10 border-primary/40 text-primary" : "border-border text-ink-soft"
                    )}
                  >
                    {monthLabel(m)}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setLine(l.key, { months: l.months.length === 12 ? [] : months })}
                className="px-2 py-0.5 text-xs font-semibold text-primary"
              >
                {l.months.length === 12 ? "Hech biri" : "Hammasi"}
              </button>
            </div>
            {l.source === "MANUAL" && (
              <div className="mt-2 flex flex-wrap items-center gap-1">
                <span className="text-xs text-ink-soft mr-1">Haqiqat kategoriyalardan:</span>
                {l.categoryIds.map((c) => (
                  <span key={c} className="chip text-xs bg-gray-100 inline-flex items-center gap-1">
                    {catName.get(c) ?? "?"}
                    <button
                      type="button"
                      onClick={() => setLine(l.key, { categoryIds: l.categoryIds.filter((x) => x !== c) })}
                      aria-label="Kategoriyani olib tashlash"
                    >
                      <X size={12} aria-hidden />
                    </button>
                  </span>
                ))}
                <NativeSelect
                  aria-label="Kategoriya qo'shish"
                  value=""
                  onChange={(e) => e.target.value && setLine(l.key, { categoryIds: [...l.categoryIds, e.target.value] })}
                  className="h-7 rounded-lg border border-border text-xs px-2 bg-panel"
                >
                  <option value="">+ kategoriya</option>
                  {categories
                    .filter((c) => c.type === l.type && !c.archived && !l.categoryIds.includes(c.id))
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </NativeSelect>
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="sticky bottom-0 z-10 -mx-1 px-1 py-3 bg-bg/90 backdrop-blur border-t border-border flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() =>
            setDraft({
              ...draft,
              lines: [
                ...draft.lines,
                { key: newKey(), type: "expense", name: "", note: "", source: "MANUAL", monthlyAmount: "", months, categoryIds: [] },
              ],
            })
          }
          className="btn-soft"
        >
          <Plus size={14} aria-hidden /> Modda qo&apos;shish
        </button>
        <span className="text-xs text-ink-soft">
          Qo&apos;lda kiritilgan: kirim {formatMoney(total("income"), draft.currency)}, chiqim {formatMoney(total("expense"), draft.currency)} (yillik)
          {dirty && <b className="text-warning"> · saqlanmagan o&apos;zgarish bor</b>}
        </span>
        <div className="flex-1" />
        <button type="button" onClick={onCancel} disabled={busy} className="btn-soft">
          Bekor qilish
        </button>
        <button type="button" onClick={onSave} disabled={busy} aria-busy={busy} className="btn-primary">
          <Save size={15} aria-hidden /> Saqlash
        </button>
      </div>
    </div>
  );
}
