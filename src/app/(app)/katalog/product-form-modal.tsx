"use client";

import { useRef, useState } from "react";
import Tip from "@/components/tip";
import { Label } from "@/components/field";
import { useRouter } from "next/navigation";
import type { Currency, UnitType } from "@prisma/client";
import Modal from "@/components/modal";
import Select from "@/components/select";
import MoneyInput from "@/components/money-input";
import { toast } from "@/components/toast";
import { DecimalInput, FormFooter } from "../omborxona/fields";
import { parseDecimal } from "../omborxona/helpers";

export interface ProductFormProduct {
  id: string;
  sku: string;
  name: string;
  categoryId: string | null;
  unitType: UnitType;
  baseCost: number | null;
  basePrice: number | null;
  basePriceCurrency: Currency;
  color: string | null;
  lowStockThreshold: number;
  isSellable: boolean;
}

interface Props {
  open: boolean;
  onClose: () => void;
  /** Berilsa - tahrirlash, aks holda yangi mahsulot */
  product?: ProductFormProduct | null;
  categories: { id: string; name: string }[];
  defaultCategoryId?: string;
  /** Yangi mahsulotda boshlang'ich qoldiq kiritish uchun */
  warehouses?: { id: string; name: string }[];
  /** Yangi mahsulot nomi oldindan to'ldiriladi (masalan kirimdagi qidiruvdan) */
  defaultName?: string;
  /** Yangi mahsulot yaratilgach chaqiriladi (kirimda darrov tanlash uchun) */
  onCreated?: (p: { id: string; name: string; sku: string; unitType: UnitType; baseCost: number | null; baseCostCurrency: Currency }) => void;
}

const UNITS = [
  { value: "DONA", label: "dona" },
  { value: "METR", label: "metr" },
  { value: "M2", label: "m²" },
  { value: "MM", label: "mm" },
  { value: "KG", label: "kg" },
  { value: "LITR", label: "litr" },
];
const CURRENCIES = [
  { value: "UZS", label: "so'm" },
  { value: "USD", label: "$" },
  { value: "EUR", label: "€" },
  { value: "RUB", label: "₽" },
];

interface Draft {
  sku: string;
  name: string;
  categoryId: string;
  unitType: UnitType;
  baseCost: string;
  basePrice: string;
  baseCurrency: Currency;
  color: string;
  lowStockThreshold: string;
  isSellable: boolean;
  initialQty: string;
  initialWarehouseId: string;
}

/** Kam qoldiq chegarasining boshlang'ich qiymati: faqat donada 5, qolgan birliklarda 0 (kuzatilmaydi) */
function defaultThreshold(unit: UnitType): number {
  return unit === "DONA" ? 5 : 0;
}

/** SKU bo'sh qoldirilsa - nomidan yasaladi: "Bitum 90/40" -> "BITUM-90-40" */
function suggestSku(name: string): string {
  const base = name
    .normalize("NFKD")
    .replace(/[^\x00-\x7F]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 20)
    .replace(/-+$/g, "");
  return base || `P-${Date.now().toString(36).toUpperCase()}`;
}

function toDraft(p: ProductFormProduct | null | undefined, defCat?: string): Draft {
  return {
    sku: p?.sku ?? "",
    name: p?.name ?? "",
    categoryId: p ? (p.categoryId ?? "") : (defCat ?? ""),
    unitType: p?.unitType ?? "DONA",
    baseCost: p?.baseCost != null ? String(p.baseCost) : "",
    basePrice: p?.basePrice != null ? String(p.basePrice) : "",
    baseCurrency: p?.basePriceCurrency ?? "UZS",
    color: p?.color ?? "",
    lowStockThreshold: String(p?.lowStockThreshold ?? defaultThreshold(p?.unitType ?? "DONA")),
    isSellable: p?.isSellable ?? true,
    initialQty: "",
    initialWarehouseId: "",
  };
}

const INPUT = "w-full px-3 py-2 rounded-xl border border-border bg-panel text-[13px]";
const LABEL = "block text-xs text-ink-soft mb-1";

// Yagona mahsulot formasi: Katalog, Omborxona va mahsulot sahifasida bir xil.
export default function ProductFormModal(props: Props) {
  // Oyna yopilganda butunlay o'chadi - har ochilganda forma toza holatda boshlanadi
  if (!props.open) return null;
  return <ProductForm key={props.product?.id ?? "new"} {...props} />;
}

function ProductForm({ open, onClose, product, categories, defaultCategoryId, warehouses, defaultName, onCreated }: Props) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>(() => ({ ...toDraft(product, defaultCategoryId), ...(!product && defaultName ? { name: defaultName } : {}) }));
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const inflight = useRef(false);
  // Birlik o'zgarganda chegara faqat foydalanuvchi qo'lda o'zgartirmagan bo'lsa almashadi
  const [thrEdited, setThrEdited] = useState(false);
  const [extraCats, setExtraCats] = useState<{ id: string; name: string }[]>([]);
  const [newCat, setNewCat] = useState<string | null>(null);

  const allCats = [...categories, ...extraCats.filter((e) => !categories.some((c) => c.id === e.id))];
  const editing = !!product;
  const skuChanged = editing && draft.sku.trim() !== product!.sku;
  const currencyChanged = editing && draft.baseCurrency !== product!.basePriceCurrency;

  async function addCategory() {
    const name = (newCat ?? "").trim();
    if (!name) return;
    try {
      const res = await fetch("/api/product-categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, sortOrder: allCats.length }),
      });
      const d = await res.json();
      if (!d.ok) return setErr(d.error?.message ?? "Kategoriya yaratilmadi");
      setExtraCats((c) => [...c, { id: d.data.category.id, name: d.data.category.name }]);
      setDraft((x) => ({ ...x, categoryId: d.data.category.id }));
      setNewCat(null);
    } catch {
      setErr("Tarmoq xatosi - qaytadan urinib ko'ring");
    }
  }

  const [initialDraft] = useState(draft);
  const dirty = (Object.keys(draft) as (keyof Draft)[]).some((k) => draft[k] !== initialDraft[k]);

  async function save() {
    if (inflight.current) return;
    if (!draft.name.trim()) return setErr("Nomini yozing - masalan: Bitum 90/40");
    const sku = draft.sku.trim() || suggestSku(draft.name);
    const cost = parseDecimal(draft.baseCost);
    const price = parseDecimal(draft.basePrice);
    const thr = parseDecimal(draft.lowStockThreshold);
    if (cost === "bad" || price === "bad" || thr === "bad") return setErr("Tannarx, narx va chegara manfiy bo'lmagan son bo'lsin");
    const initQty = parseDecimal(draft.initialQty);
    if (initQty === "bad") return setErr("Boshlang'ich qoldiq noto'g'ri");
    if (!editing && initQty && !draft.initialWarehouseId) return setErr("Boshlang'ich qoldiq uchun omborni tanlang");

    inflight.current = true;
    setSaving(true);
    setErr(null);
    try {
      const payload: Record<string, unknown> = {
        sku,
        name: draft.name.trim(),
        categoryId: draft.categoryId || null,
        unitType: draft.unitType,
        baseCost: cost,
        basePrice: price,
        baseCurrency: draft.baseCurrency,
        color: draft.color.trim() || null,
        lowStockThreshold: thr ?? 0,
        isSellable: draft.isSellable,
      };
      if (!editing && initQty) {
        payload.initialQty = initQty;
        payload.initialWarehouseId = draft.initialWarehouseId;
      }
      const res = await fetch(editing ? `/api/catalog-products/${product!.id}` : "/api/catalog-products", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d = await res.json();
      if (!d.ok) return setErr(d.error?.message ?? "Saqlab bo'lmadi");
      toast.success(editing ? `Saqlandi: ${draft.name.trim()}` : `Mahsulot qo'shildi: ${draft.name.trim()}`);
      if (!editing && onCreated && d.data?.product) {
        const np = d.data.product;
        onCreated({
          id: np.id,
          name: np.name,
          sku: np.sku,
          unitType: np.unitType,
          baseCost: np.baseCost ?? null,
          baseCostCurrency: np.baseCostCurrency ?? np.basePriceCurrency ?? "UZS",
        });
      }
      onClose();
      router.refresh();
    } catch {
      setErr("Tarmoq xatosi - qaytadan urinib ko'ring");
    } finally {
      inflight.current = false;
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      onSubmit={() => void save()}
      busy={saving}
      dirty={dirty}
      title={editing ? "Mahsulotni tahrirlash" : "Yangi mahsulot"}
      footer={
        <FormFooter error={err}>
          <button type="button" onClick={onClose} className="btn-soft" disabled={saving}>
            Bekor qilish
          </button>
          <button type="submit" className="btn-primary" aria-busy={saving} disabled={saving}>
            Saqlash
          </button>
        </FormFooter>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div>
            <label className={LABEL}>SKU</label>
            <input
              value={draft.sku}
              onChange={(e) => setDraft({ ...draft, sku: e.target.value })}
              className={`${INPUT} font-mono`}
              placeholder="BITUM-90"
              aria-label="SKU"
            />
          </div>
          <div>
            <label className={LABEL}>Birligi</label>
            <Select
              value={draft.unitType}
              aria-label="Birligi"
              onChange={(v) =>
                setDraft({
                  ...draft,
                  unitType: v as UnitType,
                  lowStockThreshold: thrEdited ? draft.lowStockThreshold : String(defaultThreshold(v as UnitType)),
                })
              }
              options={UNITS}
            />
          </div>
        </div>
        {!editing && !draft.sku.trim() && draft.name.trim() && (
          <p className="text-[11px] text-ink-soft -mt-1">SKU bo&apos;sh - saqlaganda nomidan yaratiladi: {suggestSku(draft.name)}</p>
        )}
        {skuChanged && (
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            SKU o&apos;zgartirilmoqda. Eski buyurtma va hisobotlarda mahsulot nomi saqlanadi, lekin boshqa tizimlar eski SKU bilan ishlayotgan bo&apos;lsa, ularni ham yangilang.
          </p>
        )}
        <div>
          <Label required className={LABEL}>Nomi</Label>
          <input
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            className={INPUT}
            placeholder="Masalan: Bitum 90/40"
            aria-label="Nomi"
            autoFocus
          />
        </div>
        <div>
          <div className="flex items-center justify-between">
            <label className={LABEL}>Kategoriya</label>
            {newCat === null && (
              <button type="button" className="text-xs text-primary font-semibold mb-1" onClick={() => setNewCat("")}>
                + Yangi kategoriya
              </button>
            )}
          </div>
          {newCat !== null ? (
            <div className="flex gap-2">
              <input
                value={newCat}
                onChange={(e) => setNewCat(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void addCategory();
                  }
                }}
                className={INPUT}
                placeholder="Kategoriya nomi"
                autoFocus
              />
              <button type="button" className="btn-soft shrink-0" onClick={addCategory}>
                Qo&apos;shish
              </button>
              <button type="button" className="btn-soft shrink-0" onClick={() => setNewCat(null)}>
                Bekor
              </button>
            </div>
          ) : (
            <Select
              value={draft.categoryId}
              onChange={(v) => setDraft({ ...draft, categoryId: v })}
              placeholder="Tanlang"
              options={[{ value: "", label: "Kategoriyasiz" }, ...allCats.map((c) => ({ value: c.id, label: c.name }))]}
            />
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          <div>
            <label className={LABEL}>Tannarx <Tip k="tannarx" /></label>
            <MoneyInput
              value={draft.baseCost}
              onChange={(v) => setDraft({ ...draft, baseCost: v })}
              currency={draft.baseCurrency}
              ariaLabel="Tannarx"
              className={INPUT}
            />
          </div>
          <div>
            <label className={LABEL}>Narx</label>
            <MoneyInput
              value={draft.basePrice}
              onChange={(v) => setDraft({ ...draft, basePrice: v })}
              currency={draft.baseCurrency}
              ariaLabel="Narx"
              className={INPUT}
            />
          </div>
          <div className="col-span-2 sm:col-span-1">
            <label className={LABEL}>Valyuta (tannarx va narx)</label>
            <Select
              value={draft.baseCurrency}
              aria-label="Valyuta"
              onChange={(v) => setDraft({ ...draft, baseCurrency: v as Currency })}
              options={CURRENCIES}
            />
          </div>
        </div>
        {currencyChanged && (
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            Valyuta o&apos;zgarsa tannarx va narx birdaniga shu valyutada saqlanadi - summalar avtomatik konvertatsiya qilinmaydi, ularni qo&apos;lda tekshiring.
          </p>
        )}
        <div>
          <label className={LABEL}>Kam qoldiq chegarasi ({UNITS.find((u) => u.value === draft.unitType)?.label})</label>
          <DecimalInput
            value={draft.lowStockThreshold}
            onChange={(v) => {
              setThrEdited(true);
              setDraft({ ...draft, lowStockThreshold: v });
            }}
            ariaLabel="Kam qoldiq chegarasi"
          />
          <p className="text-[11px] text-ink-soft mt-1">Umumiy qoldiq shu qiymatga yetsa, mahsulot &quot;Kam qoldiq&quot; deb belgilanadi. 0 - kuzatilmaydi.</p>
        </div>
        {!editing && warehouses && warehouses.length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={LABEL}>Boshlang&apos;ich qoldiq (ixtiyoriy)</label>
              <DecimalInput value={draft.initialQty} onChange={(v) => setDraft({ ...draft, initialQty: v })} ariaLabel="Boshlang'ich qoldiq" />
            </div>
            <div>
              <label className={LABEL}>Qaysi omborda</label>
              <Select
                value={draft.initialWarehouseId}
                onChange={(v) => setDraft({ ...draft, initialWarehouseId: v })}
                placeholder="Tanlang"
                aria-label="Ombor"
                options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
              />
            </div>
          </div>
        )}
        <label className="flex items-center gap-2 p-3 rounded-xl bg-panel-2 cursor-pointer">
          <input
            type="checkbox"
            checked={draft.isSellable}
            onChange={(e) => setDraft({ ...draft, isSellable: e.target.checked })}
            className="w-4 h-4"
          />
          <span className="text-sm">
            <span className="font-semibold">Mijozga sotiladi</span>
            <br />
            <span className="text-xs text-ink-soft">
              O&apos;chirilsa - bu mahsulot faqat Retsept (BOM) xomashyosi sifatida ishlatiladi, &quot;Yangi buyurtma&quot; va &quot;Kassa&quot; ro&apos;yxatida ko&apos;rinmaydi.
            </span>
          </span>
        </label>
      </div>
    </Modal>
  );
}
