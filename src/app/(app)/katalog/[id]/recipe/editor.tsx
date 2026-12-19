"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatMoney, formatNumber } from "@/lib/utils";
import { unitTypeLabel } from "@/lib/labels";
import type { UnitType, Currency } from "@prisma/client";
import { Plus, Pencil, Trash2, Utensils, Calculator } from "lucide-react";
import { useDialog } from "@/components/use-dialog";
import { toast } from "@/components/toast";
import Select from "@/components/select";
import SearchSelect, { type SearchOption } from "@/components/search-select";
import MoneyInput from "@/components/money-input";
import Modal from "@/components/modal";
import { DecimalInput, FormFooter, INPUT } from "../../../omborxona/fields";
import { parseDecimal } from "../../../omborxona/helpers";

interface Material {
  id: string;
  name: string;
  sku: string;
  unit: UnitType;
  cost: number;
  costCurrency: Currency;
  /** true - tayyor mahsulot, false - xomashyo (ro'yxatda xomashyo birinchi) */
  isSellable: boolean;
}

interface Ingredient {
  id?: string;
  materialProductId: string;
  materialName: string;
  materialSku: string;
  quantity: number;
  unit: UnitType;
  wastePercent: number;
  cost: number;
  costCurrency: Currency;
}

interface Recipe {
  id: string;
  variantName: string;
  outputQty: number;
  outputUnit: UnitType;
  laborCost: number | null;
  note: string | null;
  isActive: boolean;
  ingredients: Ingredient[];
}

// Tahrirlash qoralamasi: sonlar matn sifatida turadi ("1,5" yozish mumkin)
interface DraftIngredient {
  key: number;
  materialProductId: string;
  materialName: string;
  materialSku: string;
  unit: UnitType;
  cost: number;
  costCurrency: Currency;
  quantity: string;
  wastePercent: string;
}

interface Draft {
  id?: string;
  variantName: string;
  outputQty: string;
  outputUnit: UnitType;
  laborCost: string;
  note: string;
  isActive: boolean;
  ingredients: DraftIngredient[];
}

interface Props {
  productId: string;
  productName: string;
  canWrite: boolean;
  /** 1 USD = X so'm (Sozlamalar > Valyuta kursi), yo'q bo'lsa null */
  usdRate: number | null;
  recipes: Recipe[];
  materials: Material[];
}

const UNITS: UnitType[] = ["DONA", "METR", "M2", "MM", "KG", "LITR"];

const toNum = (s: string): number => {
  const n = parseDecimal(s);
  return typeof n === "number" ? n : 0;
};

/** Bitta chiqish birligi uchun tannarx so'mda. Kursi yo'q valyutalar `skipped`ga tushadi. */
function calcCost(
  r: {
    ingredients: { quantity: number; wastePercent: number; cost: number; costCurrency: Currency }[];
    outputQty: number;
    laborCost: number | null;
  },
  usdRate: number | null
) {
  const out = r.outputQty > 0 ? r.outputQty : 1;
  let material = 0;
  let skipped = 0;
  for (const it of r.ingredients) {
    const line = (it.quantity * (1 + it.wastePercent / 100) * it.cost) / out;
    if (it.costCurrency === "UZS") material += line;
    else if (it.costCurrency === "USD" && usdRate) material += line * usdRate;
    else if (line > 0) skipped += 1;
  }
  return { total: material + (r.laborCost ?? 0), material, skipped };
}

const ICON = "h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-lg hover:bg-panel-2 disabled:opacity-50";

export default function RecipeEditor({ productId, productName, canWrite, usdRate, recipes, materials }: Props) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft | null>(null);
  // Ochilgandagi holat - o'zgarish bor-yo'qligini bilish uchun
  const [baseline, setBaseline] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const inflight = useRef(false);
  const keySeq = useRef(0);
  const { confirm, alert, Dialog } = useDialog();

  // Ishlab chiqarishda ishlatiladigan asosiy retsept - birinchi faol variant
  const mainId = recipes.find((r) => r.isActive)?.id;

  // Xomashyo birinchi, tayyor mahsulotlar keyin (qidiruvli ro'yxatda guruh sarlavhalari bilan)
  const sortedMaterials = [...materials].sort((a, b) => Number(a.isSellable) - Number(b.isSellable) || a.name.localeCompare(b.name, "uz"));

  function begin(d: Draft) {
    setErr(null);
    setDraft(d);
    setBaseline(JSON.stringify(d));
  }

  function openNew() {
    begin({ variantName: recipes.length === 0 ? "Standart" : "", outputQty: "1", outputUnit: "DONA", laborCost: "", note: "", isActive: true, ingredients: [] });
  }

  function openEdit(r: Recipe) {
    begin({
      id: r.id,
      variantName: r.variantName,
      outputQty: String(r.outputQty),
      outputUnit: r.outputUnit,
      laborCost: r.laborCost ? String(r.laborCost) : "",
      note: r.note ?? "",
      isActive: r.isActive,
      ingredients: r.ingredients.map((it) => ({
        key: ++keySeq.current,
        materialProductId: it.materialProductId,
        materialName: it.materialName,
        materialSku: it.materialSku,
        unit: it.unit,
        cost: it.cost,
        costCurrency: it.costCurrency,
        quantity: String(it.quantity),
        wastePercent: it.wastePercent ? String(it.wastePercent) : "",
      })),
    });
  }

  // Bo'sh qator qo'shiladi: material qidiruvli ro'yxatdan tanlanadi (o'zi birinchisini tanlab qo'ymaydi)
  function addIngredient() {
    if (!draft) return;
    setDraft({
      ...draft,
      ingredients: [
        ...draft.ingredients,
        {
          key: ++keySeq.current,
          materialProductId: "",
          materialName: "",
          materialSku: "",
          unit: "DONA",
          cost: 0,
          costCurrency: "UZS",
          quantity: "",
          wastePercent: "",
        },
      ],
    });
  }

  function updateIngredient(i: number, patch: Partial<DraftIngredient>) {
    if (!draft) return;
    setDraft({ ...draft, ingredients: draft.ingredients.map((it, idx) => (idx === i ? { ...it, ...patch } : it)) });
  }

  function removeIngredient(i: number) {
    if (!draft) return;
    setDraft({ ...draft, ingredients: draft.ingredients.filter((_, idx) => idx !== i) });
  }

  function changeMaterial(i: number, id: string) {
    const m = materials.find((x) => x.id === id);
    if (!m) return;
    updateIngredient(i, {
      materialProductId: m.id,
      materialName: m.name,
      materialSku: m.sku,
      unit: m.unit,
      cost: m.cost,
      costCurrency: m.costCurrency,
    });
  }

  async function call(url: string, method: string, body?: unknown) {
    try {
      const res = await fetch(url, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      return (await res.json()) as { ok: boolean; error?: { message?: string } };
    } catch {
      return { ok: false, error: { message: "Tarmoq xatosi - qaytadan urinib ko'ring" } };
    }
  }

  async function save() {
    if (!draft || inflight.current) return;
    const outQty = toNum(draft.outputQty);
    if (!draft.variantName.trim()) return setErr("Variant nomini kiriting");
    if (!(outQty > 0)) return setErr("Chiqarish miqdori 0 dan katta bo'lsin");
    if (draft.ingredients.length === 0) return setErr("Kamida bitta xomashyo qo'shing");
    const noMaterial = draft.ingredients.findIndex((it) => !it.materialProductId);
    if (noMaterial >= 0) return setErr(`${noMaterial + 1}-qatorda xomashyo tanlanmagan - tanlang yoki qatorni olib tashlang`);
    const badQty = draft.ingredients.findIndex((it) => !(toNum(it.quantity) > 0));
    if (badQty >= 0) return setErr(`${badQty + 1}-qatorda xomashyo miqdori 0 dan katta bo'lsin`);
    setErr(null);
    inflight.current = true;
    setSaving(true);
    const labor = toNum(draft.laborCost);
    const payload = {
      variantName: draft.variantName.trim(),
      outputQty: outQty,
      outputUnit: draft.outputUnit,
      laborCost: labor > 0 ? labor : null,
      note: draft.note || undefined,
      isActive: draft.isActive,
      ingredients: draft.ingredients.map((it) => ({
        materialProductId: it.materialProductId,
        quantity: toNum(it.quantity),
        unit: it.unit,
        wastePercent: Math.min(100, toNum(it.wastePercent)),
      })),
    };
    const data = draft.id
      ? await call(`/api/recipes/${draft.id}`, "PATCH", payload)
      : await call("/api/recipes", "POST", { ...payload, catalogProductId: productId });
    inflight.current = false;
    setSaving(false);
    if (!data.ok) return setErr(data.error?.message ?? "Saqlab bo'lmadi");
    toast.success(draft.id ? `Retsept saqlandi: ${payload.variantName}` : `Retsept qo'shildi: ${payload.variantName}`);
    setDraft(null);
    router.refresh();
  }

  async function remove(r: Recipe) {
    if (busyId) return;
    const ok = await confirm(
      `"${r.variantName}" retsepti o'chiriladi. Agar u buyurtmada tanlangan bo'lsa o'chmaydi - u holda "Faol emas" qiling.`,
      { title: "Retseptni o'chirish", confirmLabel: "O'chirish", danger: true }
    );
    if (!ok) return;
    setBusyId(r.id);
    const d = await call(`/api/recipes/${r.id}`, "DELETE");
    setBusyId(null);
    if (!d.ok) return void (await alert(d.error?.message ?? "O'chirib bo'lmadi"));
    toast.success(`Retsept o'chirildi: ${r.variantName}`);
    router.refresh();
  }

  async function toggleActive(r: Recipe) {
    if (busyId) return;
    setBusyId(r.id);
    const d = await call(`/api/recipes/${r.id}`, "PATCH", { isActive: !r.isActive });
    setBusyId(null);
    if (!d.ok) return void (await alert(d.error?.message ?? "O'zgartirib bo'lmadi"));
    toast.success(r.isActive ? `Faol emas qilindi: ${r.variantName}` : `Faollashtirildi: ${r.variantName}`);
    router.refresh();
  }

  const draftNums = draft
    ? {
        outputQty: toNum(draft.outputQty),
        laborCost: toNum(draft.laborCost),
        ingredients: draft.ingredients.map((it) => ({
          quantity: toNum(it.quantity),
          wastePercent: Math.min(100, toNum(it.wastePercent)),
          cost: it.cost,
          costCurrency: it.costCurrency,
        })),
      }
    : null;
  const draftCost = draftNums ? calcCost(draftNums, usdRate) : null;
  const unitMismatch = draft
    ? draft.ingredients.some((it) => {
        const m = materials.find((x) => x.id === it.materialProductId);
        return m ? m.unit !== it.unit : false;
      })
    : false;

  // Qatordagi tanlov: boshqa qatorlarda tanlangan xomashyo ko'rinmaydi; arxivga tushgan joriy xomashyo saqlanadi
  function optionsFor(i: number): SearchOption[] {
    if (!draft) return [];
    const taken = new Set(draft.ingredients.filter((_, k) => k !== i).map((it) => it.materialProductId));
    const own = draft.ingredients[i];
    const list: SearchOption[] = sortedMaterials
      .filter((m) => !taken.has(m.id))
      .map((m) => ({ value: m.id, label: m.name, hint: m.sku, group: m.isSellable ? "Tayyor mahsulotlar" : "Xomashyo" }));
    if (own.materialProductId && !materials.some((m) => m.id === own.materialProductId)) {
      list.unshift({ value: own.materialProductId, label: own.materialName, hint: own.materialSku, group: "Joriy" });
    }
    return list;
  }

  return (
    <div>
      <div className="flex justify-between items-center gap-2 mb-3 flex-wrap">
        <Link href={`/katalog/${productId}`} className="text-[13px] text-primary font-semibold min-w-0 break-words">
          {productName} sahifasiga qaytish
        </Link>
        {/* Ro'yxat bo'sh bo'lsa - tugma pastdagi kartochkada, bu yerda takrorlanmaydi */}
        {canWrite && recipes.length > 0 && (
          <button type="button" onClick={openNew} className="btn-primary">
            <Plus size={16} aria-hidden /> Yangi retsept variant
          </button>
        )}
      </div>

      {recipes.length === 0 ? (
        <div className="panel p-10 text-center">
          <div className="mx-auto w-14 h-14 rounded-full bg-panel-2 grid place-items-center text-ink-soft mb-4">
            <Utensils size={22} aria-hidden />
          </div>
          <h3 className="font-semibold">Retsept yo&apos;q</h3>
          <p className="text-sm text-ink-soft mt-1">Bu mahsulotga xomashyo bog&apos;lash uchun retsept qo&apos;shing</p>
          {canWrite && (
            <button type="button" onClick={openNew} className="btn-primary mt-4">
              <Plus size={16} aria-hidden /> Retsept qo&apos;shish
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {recipes.map((r) => {
            const c = calcCost(r, usdRate);
            const unit = unitTypeLabel[r.outputUnit];
            return (
              <div key={r.id} className={`panel p-4 sm:p-5 ${r.isActive ? "" : "opacity-70"}`}>
                <div className="flex justify-between items-start gap-3 mb-4 flex-wrap">
                  <div className="min-w-0">
                    <h3 className="font-bold text-lg flex items-center gap-2 flex-wrap">
                      {r.variantName}
                      {r.id === mainId && <span className="chip bg-emerald-50 text-emerald-700 border border-emerald-200">Asosiy</span>}
                      {!r.isActive && <span className="chip bg-slate-100 text-slate-700 border border-slate-200">Faol emas</span>}
                    </h3>
                    <p className="text-sm text-ink-soft">
                      Chiqarish: {formatNumber(r.outputQty)} {unit} - Ish haqi: {formatMoney(r.laborCost ?? 0, "UZS")}/{unit}
                    </p>
                  </div>
                  <div className="flex gap-1.5 items-center flex-wrap">
                    <div
                      className="chip bg-blue-50 text-blue-700 border border-blue-200 py-1 px-3 mr-1"
                      title={c.skipped > 0 ? `${c.skipped} ta xomashyo narxi valyuta kursi yo'qligi uchun hisobga olinmadi` : "Xomashyo + ish haqi, 1 birlik uchun"}
                    >
                      <Calculator size={12} aria-hidden />
                      <span className="font-bold ml-1">
                        Tannarx: {formatMoney(c.total, "UZS")}/{unit}
                        {c.skipped > 0 ? " *" : ""}
                      </span>
                    </div>
                    {canWrite && (
                      <>
                        <button
                          type="button"
                          onClick={() => toggleActive(r)}
                          disabled={busyId === r.id}
                          aria-busy={busyId === r.id || undefined}
                          className="btn-soft h-9 px-3 text-xs"
                        >
                          {r.isActive ? "Faol emas qilish" : "Faollashtirish"}
                        </button>
                        <button type="button" onClick={() => openEdit(r)} className={`${ICON} text-primary`} aria-label="Tahrirlash" title="Tahrirlash">
                          <Pencil size={16} aria-hidden />
                        </button>
                        <button
                          type="button"
                          onClick={() => remove(r)}
                          disabled={busyId === r.id}
                          aria-busy={busyId === r.id || undefined}
                          className={`${ICON} text-danger`}
                          aria-label="O'chirish"
                          title="O'chirish"
                        >
                          <Trash2 size={16} aria-hidden />
                        </button>
                      </>
                    )}
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-[13px]">
                    <thead>
                      <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                        <th className="text-left py-2 px-2">Xomashyo</th>
                        <th className="text-right py-2 px-2">Miqdor</th>
                        <th className="text-right py-2 px-2">Chiqindi %</th>
                        <th className="text-right py-2 px-2 whitespace-nowrap">Chiqindi bilan</th>
                        <th className="text-right py-2 px-2 whitespace-nowrap">Narxi/birlik</th>
                        <th className="text-right py-2 px-2">Summa</th>
                      </tr>
                    </thead>
                    <tbody>
                      {r.ingredients.map((it) => {
                        const withWaste = it.quantity * (1 + it.wastePercent / 100);
                        return (
                          <tr key={it.id ?? it.materialProductId} className="border-b border-border/50">
                            <td className="py-2 px-2 min-w-[160px]">
                              <Link href={`/katalog/${it.materialProductId}`} className="font-semibold hover:text-primary">
                                {it.materialName}
                              </Link>{" "}
                              <span className="text-xs text-ink-soft font-mono">({it.materialSku})</span>
                            </td>
                            <td className="py-2 px-2 text-right tabular-nums whitespace-nowrap">
                              {formatNumber(it.quantity)} {unitTypeLabel[it.unit]}
                            </td>
                            <td className="py-2 px-2 text-right tabular-nums">{it.wastePercent > 0 ? `+${it.wastePercent}%` : "-"}</td>
                            <td className="py-2 px-2 text-right tabular-nums whitespace-nowrap">
                              {it.wastePercent > 0 ? `${formatNumber(withWaste)} ${unitTypeLabel[it.unit]}` : "-"}
                            </td>
                            <td className="py-2 px-2 text-right tabular-nums whitespace-nowrap">{formatMoney(it.cost, it.costCurrency)}</td>
                            <td className="py-2 px-2 text-right font-semibold tabular-nums whitespace-nowrap">{formatMoney(withWaste * it.cost, it.costCurrency)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {c.skipped > 0 && <p className="text-[11px] text-ink-soft mt-2">* {c.skipped} ta xomashyoning valyutasi uchun kurs yo&apos;q - tannarxga kirmagan. Sozlamalar bo&apos;limida kursni kiriting.</p>}
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={draft !== null}
        onClose={() => setDraft(null)}
        onSubmit={() => void save()}
        busy={saving}
        dirty={draft !== null && JSON.stringify(draft) !== baseline}
        size="lg"
        title={draft?.id ? "Retseptni tahrirlash" : "Yangi retsept"}
        subtitle={productName}
        footer={
          <FormFooter error={err}>
            <button type="button" onClick={() => setDraft(null)} className="btn-soft" disabled={saving}>
              Bekor qilish
            </button>
            <button type="submit" className="btn-primary" aria-busy={saving} disabled={saving}>
              Saqlash
            </button>
          </FormFooter>
        }
      >
        {draft && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="col-span-2 sm:col-span-1">
                <label className="block text-xs text-ink-soft mb-1">Variant nomi</label>
                <input
                  value={draft.variantName}
                  onChange={(e) => setDraft({ ...draft, variantName: e.target.value })}
                  className={INPUT}
                  placeholder="Standart"
                  aria-label="Variant nomi"
                />
              </div>
              <div>
                <label className="block text-xs text-ink-soft mb-1">Chiqarish miqdori</label>
                <DecimalInput value={draft.outputQty} onChange={(v) => setDraft({ ...draft, outputQty: v })} ariaLabel="Chiqarish miqdori" />
              </div>
              <div>
                <label className="block text-xs text-ink-soft mb-1">Birligi</label>
                <Select
                  value={draft.outputUnit}
                  aria-label="Chiqarish birligi"
                  onChange={(v) => setDraft({ ...draft, outputUnit: v as UnitType })}
                  options={UNITS.map((u) => ({ value: u, label: unitTypeLabel[u] }))}
                />
              </div>
              <div className="col-span-2 sm:col-span-1">
                <label className="block text-xs text-ink-soft mb-1">Ish haqi (so&apos;m/{unitTypeLabel[draft.outputUnit]})</label>
                <MoneyInput value={draft.laborCost} onChange={(v) => setDraft({ ...draft, laborCost: v })} ariaLabel="Ish haqi" className={INPUT} />
              </div>
            </div>
            <p className="text-[11px] text-ink-soft">
              Xomashyo miqdorlari shu chiqarish miqdori ({formatNumber(toNum(draft.outputQty))} {unitTypeLabel[draft.outputUnit]}) uchun kiritiladi. Buyurtmada miqdor boshqacha bo&apos;lsa, sarf proporsional hisoblanadi.
            </p>

            <label className="inline-flex items-center gap-2 text-sm min-h-8">
              <input type="checkbox" checked={draft.isActive} onChange={(e) => setDraft({ ...draft, isActive: e.target.checked })} />
              Faol (faol emas variant buyurtmada avtomatik tanlanmaydi)
            </label>

            <div className="border-t border-border pt-3">
              <div className="flex justify-between items-center mb-2 gap-2">
                <h4 className="font-semibold">Xomashyo tarkibi</h4>
                <button
                  type="button"
                  onClick={addIngredient}
                  className="min-h-8 px-2 text-sm text-primary font-semibold hover:underline inline-flex items-center gap-1"
                >
                  <Plus size={14} aria-hidden /> Xomashyo qo&apos;shish
                </button>
              </div>

              {draft.ingredients.length === 0 ? (
                <p className="text-sm text-ink-soft text-center py-4">Hali xomashyo qo&apos;shilmagan</p>
              ) : (
                <div className="space-y-2">
                  {draft.ingredients.map((it, i) => (
                    <div key={it.key} className="p-2 rounded-xl bg-panel-2 space-y-2">
                      {/* 1-qator: xomashyo (qidiruvli) va olib tashlash */}
                      <div className="flex items-center gap-2">
                        <div className="flex-1 min-w-0">
                          <SearchSelect
                            value={it.materialProductId}
                            onChange={(v) => changeMaterial(i, v)}
                            options={optionsFor(i)}
                            placeholder="Xomashyo tanlang..."
                            ariaLabel={`${i + 1}-xomashyo`}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => removeIngredient(i)}
                          className={`${ICON} text-danger hover:bg-panel`}
                          aria-label={`${i + 1}-xomashyoni olib tashlash`}
                          title="Olib tashlash"
                        >
                          <Trash2 size={16} aria-hidden />
                        </button>
                      </div>
                      {/* 2-qator: miqdor va chiqindi */}
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <span className="block text-[10px] text-ink-soft mb-0.5">
                            Miqdor{it.materialProductId ? ` (${unitTypeLabel[it.unit]})` : ""}
                          </span>
                          <DecimalInput
                            value={it.quantity}
                            onChange={(v) => updateIngredient(i, { quantity: v })}
                            ariaLabel={`${i + 1}-xomashyo miqdori`}
                            placeholder="0"
                          />
                        </div>
                        <div>
                          <span className="block text-[10px] text-ink-soft mb-0.5">Chiqindi, %</span>
                          <DecimalInput
                            value={it.wastePercent}
                            onChange={(v) => updateIngredient(i, { wastePercent: v })}
                            ariaLabel={`${i + 1}-xomashyo chiqindisi, foiz`}
                            placeholder="0"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {draftCost && draft.ingredients.length > 0 && (
                <div className="mt-3 p-3 rounded-xl bg-blue-50 border border-blue-200 flex justify-between gap-3">
                  <span className="text-sm text-ink-soft">Hisoblangan tannarx (1 {unitTypeLabel[draft.outputUnit]} uchun):</span>
                  <span className="font-bold text-primary tabular-nums text-right">
                    {formatMoney(draftCost.total, "UZS")}
                    {draftCost.skipped > 0 ? " *" : ""}
                  </span>
                </div>
              )}
              {draftCost && draftCost.skipped > 0 && <p className="text-[11px] text-ink-soft mt-1">* Valyuta kursi yo&apos;q xomashyolar hisobga olinmadi.</p>}
              {unitMismatch && <p className="text-[11px] text-warning mt-1">Xomashyo birligi ombordagi birlikka mos kelmasa saqlab bo&apos;lmaydi.</p>}
            </div>

            <textarea
              value={draft.note}
              onChange={(e) => setDraft({ ...draft, note: e.target.value })}
              placeholder="Izoh (ixtiyoriy)"
              aria-label="Izoh"
              rows={2}
              className="w-full px-3 py-2 rounded-xl border border-border bg-panel text-sm"
            />
          </div>
        )}
      </Modal>
      {Dialog}
    </div>
  );
}
