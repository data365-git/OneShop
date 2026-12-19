"use client";

// Ombor oynalari bitta joyda: kirim (partiya/rulon), partiyani tahrirlash /
// hisobdan chiqarish / o'chirish, rulonni hisobdan chiqarish va mahsulot
// formasi. Sahifa <StockHost/>ni bir marta chiqaradi; tugmalar (Kirim,
// jadval qatoridagi amallar) oynalarni hodisa orqali ochadi.

import { useEffect, useId, useRef, useState } from "react";
import { Label } from "@/components/field";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, PackageMinus, PackagePlus, Pencil, Plus, X } from "lucide-react";
import type { Currency, UnitType } from "@prisma/client";
import Modal from "@/components/modal";
import Select from "@/components/select";
import SearchSelect from "@/components/search-select";
import MoneyInput from "@/components/money-input";
import DatePicker from "@/components/date-picker";
import { toast } from "@/components/toast";
import { useDialog } from "@/components/use-dialog";
import { unitTypeLabel } from "@/lib/labels";
import { formatDate, formatDateTime, formatMoney, formatNumber, formatQty } from "@/lib/utils";
import ProductFormModal, { type ProductFormProduct } from "../katalog/product-form-modal";
import { DecimalInput, FormFooter, INPUT, LABEL, ReasonChips } from "./fields";
import { ICON_BTN, parseDecimal, todayLocal } from "./helpers";
import ReceiptFinance, { emptyFinance, financePayload, type FinanceState } from "./receipt-finance";

export interface ProductOption {
  id: string;
  name: string;
  sku: string;
  unitType: UnitType;
  baseCost?: number | null;
  baseCostCurrency?: Currency;
}
export interface Option {
  id: string;
  name: string;
}

export interface LotData {
  id: string;
  productId: string;
  productName: string;
  warehouseId: string;
  warehouseName: string;
  qty: number;
  unitType: UnitType;
  cost: number | null;
  costCurrency: Currency;
  price: number | null;
  priceCurrency: Currency;
  supplierId: string | null;
  invoiceNo: string | null;
  purchaseDate: string | null;
  createdAt: string;
  movements: { type: string; qty: number; reason: string | null; at: string }[];
}

export interface RollData {
  id: string;
  productId: string;
  productName: string;
  warehouseName: string | null;
  totalWidthMm: number;
  totalLengthMm: number;
  remainingLengthMm: number;
  status: string;
  batchNumber: string | null;
  rollNumber: string | null;
  cost: number | null;
  costCurrency: Currency;
}

/** Hisobdan chiqarish oynasi uchun: mahsulotning qoldiqli partiyalari */
export interface WriteOffLot {
  id: string;
  label: string;
  qty: number;
}
export interface WriteOffTarget {
  productId: string;
  productName: string;
  unitType: UnitType;
  lots: WriteOffLot[];
}

const CURRENCIES = [
  { value: "UZS", label: "so'm" },
  { value: "USD", label: "$" },
  { value: "EUR", label: "€" },
  { value: "RUB", label: "₽" },
];
const LAST_WH_KEY = "oneshop:last-receive-warehouse";

const EV = {
  receive: "stock:receive",
  lot: "stock:lot",
  roll: "stock:roll",
  editProduct: "stock:edit-product",
  writeOff: "stock:write-off",
};
function fire<T>(name: string, detail?: T) {
  window.dispatchEvent(new CustomEvent(name, { detail }));
}

async function send(url: string, method: string, body?: unknown): Promise<{ ok: true; data?: { warning?: string | null } } | { ok: false; message: string }> {
  try {
    const res = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const d = await res.json();
    if (!d.ok) return { ok: false, message: d.error?.message ?? "Xato" };
    return { ok: true, data: d.data };
  } catch {
    return { ok: false, message: "Tarmoq xatosi - qaytadan urinib ko'ring" };
  }
}

/** Sichqonchali qurilmada fokus berish (telefonda klaviatura o'zi ochilib ketmasin) */
function finePointer(): boolean {
  return window.matchMedia?.("(pointer: fine)").matches ?? true;
}

// ---------------- Kirim oynasi ----------------

type ReceiveInitial = { productId?: string; warehouseId?: string; qty?: number; draftId?: string };

interface ExtraLine {
  key: number;
  productId: string;
  qty: string;
  cost: string;
  currency: Currency;
  error?: string;
}

function ReceiveModal(props: {
  open: boolean;
  onClose: () => void;
  products: ProductOption[];
  warehouses: Option[];
  suppliers: Option[];
  categories: Option[];
  initial: ReceiveInitial;
}) {
  // Yopilganda o'chadi - har ochilganda forma toza boshlanadi
  if (!props.open) return null;
  return <ReceiveForm {...props} />;
}

function startWarehouse(initial: ReceiveInitial, warehouses: Option[]): string {
  if (initial.warehouseId && warehouses.some((w) => w.id === initial.warehouseId)) return initial.warehouseId;
  try {
    const last = localStorage.getItem(LAST_WH_KEY);
    if (last && warehouses.some((w) => w.id === last)) return last;
  } catch {
    // saqlash o'chirilgan bo'lishi mumkin
  }
  return warehouses[0]?.id ?? "";
}

function ReceiveForm({
  open,
  onClose,
  products: productsProp,
  warehouses,
  suppliers,
  categories,
  initial,
}: {
  open: boolean;
  onClose: () => void;
  products: ProductOption[];
  warehouses: Option[];
  suppliers: Option[];
  categories: Option[];
  initial: ReceiveInitial;
}) {
  const router = useRouter();
  // Kirim ichidan yangi yaratilgan mahsulotlar (sahifa yangilanguncha ro'yxatda turadi)
  const [created, setCreated] = useState<ProductOption[]>([]);
  const products = [...productsProp, ...created.filter((c) => !productsProp.some((p) => p.id === c.id))];
  // Qidiruvda topilmagan nom bilan "Yangi mahsulot" oynasi: qaysi qatordan ochilgani (0 - asosiy)
  const [newProd, setNewProd] = useState<{ name: string; line: number } | null>(null);
  const [finance, setFinance] = useState<FinanceState>(emptyFinance);
  const [draftId, setDraftId] = useState<string | null>(initial.draftId ?? null);
  const p0 = products.find((x) => x.id === initial.productId);
  const [productId, setProductId] = useState(initial.productId ?? "");
  const [warehouseId, setWarehouseId] = useState(() => startWarehouse(initial, warehouses));
  const [mode, setMode] = useState<"lot" | "roll">("lot");
  const [qty, setQty] = useState(initial.qty ? String(initial.qty) : "");
  const [cost, setCost] = useState(p0?.baseCost != null ? String(p0.baseCost) : "");
  const [currency, setCurrency] = useState<Currency>(p0?.baseCostCurrency ?? "UZS");
  // Foydalanuvchi tannarx/valyutani o'zi o'zgartirgan bo'lsa, mahsulot almashganda tegmaymiz
  const [costEdited, setCostEdited] = useState(false);
  const [supplierId, setSupplierId] = useState("");
  const [invoiceNo, setInvoiceNo] = useState("");
  const [date, setDate] = useState(todayLocal);
  const [width, setWidth] = useState("");
  const [length, setLength] = useState("");
  const [batch, setBatch] = useState("");
  const [rollNo, setRollNo] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Bir kirimda bir nechta mahsulot: asosiy qator + qo'shimcha qatorlar (ombor, yetkazib beruvchi, faktura, sana umumiy)
  const [extras, setExtras] = useState<ExtraLine[]>([]);
  const lineKey = useRef(1);
  const inflight = useRef(false);
  const productWrap = useRef<HTMLDivElement>(null);
  const qtyRef = useRef<HTMLInputElement>(null);
  const widthRef = useRef<HTMLInputElement>(null);
  const qtyId = useId();

  const product = products.find((p) => p.id === productId);
  // Rulon faqat uzunlik/yuza birligidagi mahsulotlar uchun
  const rollAllowed = !product || product.unitType === "M2" || product.unitType === "METR";
  const effMode = rollAllowed ? mode : "lot";
  const lenNum = parseDecimal(length);

  // Oyna ochilganda: mahsulot tanlanmagan bo'lsa - mahsulot tanlovi, aks holda - miqdor
  useEffect(() => {
    if (!finePointer()) return;
    const t = setTimeout(() => {
      if (initial.productId) qtyRef.current?.focus();
      else productWrap.current?.querySelector<HTMLElement>("button")?.focus();
    }, 40);
    return () => clearTimeout(t);
    // faqat ochilganda
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Qoralamani ochish: saqlangan maydonlar formaga qaytadi
  useEffect(() => {
    if (!initial.draftId) return;
    let alive = true;
    fetch(`/api/receipts/${initial.draftId}`)
      .then((r) => r.json())
      .then((d) => {
        if (!alive) return;
        if (!d.ok) return setErr(d.error?.message ?? "Qoralama ochilmadi");
        const data = d.data.receipt.payload as {
          warehouseId?: string | null;
          supplierId?: string | null;
          invoiceNo?: string | null;
          purchaseDate?: string | null;
          lines: { catalogProductId: string; qty?: number | null; cost?: number | null; costCurrency: Currency }[];
          extras?: { amount: number; currency: Currency; note?: string | null }[];
          payment?: { accountId: string; amount: number; extrasPaid: boolean } | null;
        };
        if (data.warehouseId) setWarehouseId(data.warehouseId);
        setSupplierId(data.supplierId ?? "");
        setInvoiceNo(data.invoiceNo ?? "");
        if (data.purchaseDate) setDate(data.purchaseDate);
        const [first, ...rest] = data.lines;
        if (first) {
          setProductId(first.catalogProductId);
          setQty(first.qty ? String(first.qty) : "");
          setCost(first.cost != null ? String(first.cost) : "");
          setCurrency(first.costCurrency);
          setCostEdited(true);
        }
        setExtras(
          rest.map((l) => ({
            key: lineKey.current++,
            productId: l.catalogProductId,
            qty: l.qty ? String(l.qty) : "",
            cost: l.cost != null ? String(l.cost) : "",
            currency: l.costCurrency,
          }))
        );
        setFinance({
          extras: (data.extras ?? []).map((e) => ({ key: lineKey.current++, amount: String(e.amount), currency: e.currency, note: e.note ?? "" })),
          accountId: data.payment?.accountId ?? "",
          paid: data.payment?.amount ? String(data.payment.amount) : "",
          extrasPaid: data.payment?.extrasPaid ?? false,
        });
      })
      .catch(() => alive && setErr("Tarmoq xatosi - qoralama ochilmadi"));
    return () => {
      alive = false;
    };
    // faqat ochilganda
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function applyCost(p: ProductOption | undefined, m: "lot" | "roll") {
    // Rulonda tannarx - butun rulon uchun, mahsulotning birlik tannarxi mos kelmaydi
    if (m === "lot" && p?.baseCost != null) setCost(String(p.baseCost));
    else setCost("");
    setCurrency(p?.baseCostCurrency ?? "UZS");
  }

  function pickProduct(id: string) {
    setProductId(id);
    const p = products.find((x) => x.id === id);
    const canRoll = !p || p.unitType === "M2" || p.unitType === "METR";
    const m = canRoll ? mode : "lot";
    if (!canRoll) setMode("lot");
    // Tannarxni foydalanuvchi o'zgartirmagan bo'lsa - yangi mahsulotniki bilan almashtiramiz
    if (!costEdited) applyCost(p, m);
    setTimeout(() => (m === "lot" ? qtyRef.current : widthRef.current)?.focus(), 0);
  }

  function changeMode(v: string) {
    const m = v as "lot" | "roll";
    setMode(m);
    if (!costEdited) applyCost(product, m);
  }

  function addLine() {
    setExtras((l) => [...l, { key: lineKey.current++, productId: "", qty: "", cost: "", currency: "UZS" }]);
  }
  function patchLine(key: number, patch: Partial<ExtraLine>) {
    setExtras((l) => l.map((x) => (x.key === key ? { ...x, error: undefined, ...patch } : x)));
  }
  function pickLineProduct(key: number, id: string) {
    const p = products.find((x) => x.id === id);
    patchLine(key, { productId: id, cost: p?.baseCost != null ? String(p.baseCost) : "", currency: p?.baseCostCurrency ?? "UZS" });
  }

  const dirty =
    extras.length > 0 ||
    productId !== (initial.productId ?? "") ||
    qty !== (initial.qty ? String(initial.qty) : "") ||
    width !== "" ||
    length !== "" ||
    batch !== "" ||
    rollNo !== "" ||
    invoiceNo !== "" ||
    supplierId !== "" ||
    finance.extras.length > 0 ||
    finance.accountId !== "" ||
    costEdited;

  /** Formani tozalash: ombor va sana qoladi, fokus birinchi maydonda */
  function resetForm() {
    setProductId("");
    setQty("");
    setWidth("");
    setLength("");
    setBatch("");
    setRollNo("");
    setCost("");
    setCurrency("UZS");
    setCostEdited(false);
    setExtras([]);
    setFinance(emptyFinance());
    setSupplierId("");
    setInvoiceNo("");
    setDraftId(null);
    setErr(null);
    setTimeout(() => productWrap.current?.querySelector<HTMLElement>("button")?.focus(), 60);
  }

  /** Miqdor bilan kirim: asosiy qator + qo'shimcha qatorlar -> API qatorlari */
  function collectLines(asDraft: boolean): { lines: { catalogProductId: string; qty: number | null; cost: number | null; costCurrency: Currency }[] } | { error: string } {
    const raw = [{ productId, qty, cost, currency, main: true, key: 0 }, ...extras.map((l) => ({ productId: l.productId, qty: l.qty, cost: l.cost, currency: l.currency, main: false, key: l.key }))];
    const rows = asDraft ? raw.filter((r) => r.productId) : raw;
    if (asDraft && rows.length === 0) return { error: "Qoralamaga kamida bitta mahsulot qo'shing" };
    const out: { catalogProductId: string; qty: number | null; cost: number | null; costCurrency: Currency }[] = [];
    let bad = false;
    const flagged = new Map<number, string>();
    for (const r of rows) {
      const q = parseDecimal(r.qty);
      const c = parseDecimal(r.cost);
      const msg = !r.productId ? "Mahsulotni tanlang" : q === "bad" || (!asDraft && !q) ? "Miqdor 0 dan katta bo'lsin" : c === "bad" ? "Tannarx manfiy bo'lmagan son bo'lsin" : null;
      if (msg) {
        bad = true;
        if (!r.main) flagged.set(r.key, msg);
        else if (!productId) productWrap.current?.querySelector<HTMLElement>("button")?.focus();
        else qtyRef.current?.focus();
        if (r.main) flagged.set(0, msg);
        continue;
      }
      out.push({ catalogProductId: r.productId, qty: q === "bad" ? null : q, cost: c === "bad" ? null : c, costCurrency: r.currency });
    }
    if (bad) {
      setExtras((l) => l.map((x) => ({ ...x, error: flagged.get(x.key) })));
      return { error: flagged.get(0) ?? "Qo'shimcha qatorlarda mahsulot va miqdorni to'ldiring" };
    }
    return { lines: out };
  }

  async function submit(asDraft = false) {
    if (inflight.current) return;
    if (effMode === "lot" || asDraft) {
      if (!warehouseId && !asDraft) return setErr("Omborni tanlang");
    } else if (!productId || !product) return setErr("Mahsulotni tanlang");
    if (effMode === "lot" || asDraft) {
      const col = collectLines(asDraft);
      if ("error" in col) return setErr(col.error);
      const fin = financePayload(finance);
      if (fin.payment && !supplierId && (fin.payment.amount > 0)) return setErr("To'lov uchun yetkazib beruvchini tanlang");
      const data = {
        warehouseId: warehouseId || null,
        supplierId: supplierId || null,
        invoiceNo: invoiceNo.trim() || null,
        purchaseDate: date || null,
        lines: col.lines.map((l) => ({ ...l, qty: l.qty ?? 0 })),
        extras: fin.extras,
        payment: fin.payment,
      };
      inflight.current = true;
      setSaving(true);
      setErr(null);
      const r = asDraft
        ? draftId
          ? await send(`/api/receipts/${draftId}`, "PUT", { data })
          : await send("/api/receipts", "POST", { draft: true, data })
        : draftId
          ? await send(`/api/receipts/${draftId}/post`, "POST", { data })
          : await send("/api/receipts", "POST", { draft: false, data });
      inflight.current = false;
      setSaving(false);
      if (!r.ok) return setErr(r.message);
      try {
        if (warehouseId) localStorage.setItem(LAST_WH_KEY, warehouseId);
      } catch {
        // saqlash o'chirilgan bo'lishi mumkin
      }
      router.refresh();
      if (asDraft) {
        toast.success("Qoralama saqlandi - ombor va moliyaga ta'sir qilmaydi");
        return onClose();
      }
      const whName = warehouses.find((x) => x.id === warehouseId)?.name ?? "";
      toast.success(`Kirim saqlandi: ${col.lines.length} ta mahsulot${whName ? `, ${whName}` : ""}`);
      if (r.data?.warning) toast.info?.(r.data.warning);
      // Mahsulot sahifasidan ochilgan bo'lsa yopiladi; umumiy kirimda forma tozalanib davom ettiriladi
      if (initial.productId || draftId) return onClose();
      return resetForm();
    }
    if (!warehouseId) return setErr("Omborni tanlang");
    const c = parseDecimal(cost);
    if (c === "bad") return setErr("Tannarx manfiy bo'lmagan son bo'lsin");
    const w = parseDecimal(width);
    const l = parseDecimal(length);
    if (!w || w === "bad" || !l || l === "bad") {
      widthRef.current?.focus();
      return setErr("Rulon eni (mm) va uzunligini (m) kiriting");
    }
    inflight.current = true;
    setSaving(true);
    setErr(null);
    const r = await send("/api/inventory-rolls", "POST", {
      catalogProductId: productId,
      warehouseId,
      totalWidthMm: w,
      totalLengthMm: l * 1000,
      batchNumber: batch.trim() || null,
      rollNumber: rollNo.trim() || null,
      supplierId: supplierId || null,
      receivedDate: date || null,
      cost: c,
      costCurrency: currency,
    });
    inflight.current = false;
    setSaving(false);
    if (!r.ok) return setErr(r.message);
    try {
      localStorage.setItem(LAST_WH_KEY, warehouseId);
    } catch {
      // saqlash o'chirilgan bo'lishi mumkin
    }
    const whName = warehouses.find((x) => x.id === warehouseId)?.name ?? "";
    toast.success(`Rulon kirimi saqlandi: ${product!.name}, ${width} mm x ${length} m${whName ? `, ${whName}` : ""}`);
    router.refresh();
    if (initial.productId) return onClose();
    resetForm();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      onSubmit={() => void submit(false)}
      busy={saving}
      dirty={dirty}
      title={draftId ? "Kirim qoralamasi" : "Kirim (mahsulot qabul qilish)"}
      subtitle="Omborga yangi partiya yoki rulon qo'shiladi, harakat tarixiga yoziladi"
      footer={
        <FormFooter error={err}>
          <button type="button" className="btn-soft" onClick={onClose} disabled={saving}>
            Bekor qilish
          </button>
          {effMode === "lot" && (
            <button type="button" className="btn-soft" aria-busy={saving} disabled={saving} onClick={() => void submit(true)}>
              Qoralama
            </button>
          )}
          <button type="submit" className="btn-primary" aria-busy={saving} disabled={saving}>
            Kirim qilish
          </button>
        </FormFooter>
      }
    >
      <div className="space-y-3">
        <div ref={productWrap}>
          <Label required className={LABEL}>Mahsulot</Label>
          <SearchSelect
            value={productId}
            onChange={pickProduct}
            placeholder="Mahsulotni qidiring..."
            ariaLabel="Mahsulot"
            options={products.map((p) => ({ value: p.id, label: p.name, hint: p.sku }))}
            onCreate={(t) => setNewProd({ name: t, line: 0 })}
            createLabel="Yangi mahsulot qo'shish"
          />
        </div>
        <div className={`grid gap-2 ${rollAllowed ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1"}`}>
          <div>
            <Label required className={LABEL}>Ombor</Label>
            <Select
              value={warehouseId}
              onChange={setWarehouseId}
              placeholder="Tanlang"
              aria-label="Ombor"
              options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
            />
          </div>
          {rollAllowed && (
            <div>
              <label className={LABEL}>Qabul qilish usuli</label>
              <Select
                value={effMode}
                onChange={changeMode}
                disabled={extras.length > 0}
                aria-label="Qabul qilish usuli"
                options={[
                  { value: "lot", label: "Miqdor bilan" },
                  { value: "roll", label: "Rulon bilan" },
                ]}
              />
            </div>
          )}
        </div>
        {effMode === "lot" ? (
          <div>
            <Label htmlFor={qtyId} required className={LABEL}>
              Miqdor {product ? `(${unitTypeLabel[product.unitType]})` : ""}
            </Label>
            <DecimalInput id={qtyId} value={qty} onChange={setQty} inputRef={qtyRef} />
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label required className={LABEL}>Eni (mm)</Label>
              <DecimalInput value={width} onChange={setWidth} inputRef={widthRef} ariaLabel="Eni, millimetr" />
            </div>
            <div>
              <Label required className={LABEL}>Uzunligi (metr)</Label>
              <DecimalInput value={length} onChange={setLength} ariaLabel="Uzunligi, metr" />
              {typeof lenNum === "number" && lenNum > 0 ? <p className="text-[11px] text-ink-soft mt-1">= {formatNumber(lenNum * 1000)} mm</p> : null}
            </div>
            <div>
              <label className={LABEL}>Partiya raqami</label>
              <input value={batch} onChange={(e) => setBatch(e.target.value)} className={INPUT} />
            </div>
            <div>
              <label className={LABEL}>Rulon raqami</label>
              <input value={rollNo} onChange={(e) => setRollNo(e.target.value)} className={INPUT} />
            </div>
          </div>
        )}
        <div className="grid grid-cols-3 gap-2">
          <div className="col-span-2">
            <label className={LABEL}>{effMode === "lot" ? "Tannarx (birligiga)" : "Tannarx (butun rulon uchun)"}</label>
            <MoneyInput
              value={cost}
              onChange={(v) => {
                setCost(v);
                setCostEdited(true);
              }}
              currency={currency}
              ariaLabel="Tannarx"
              className={INPUT}
            />
          </div>
          <div>
            <label className={LABEL}>Valyuta</label>
            <Select
              value={currency}
              onChange={(v) => {
                setCurrency(v as Currency);
                setCostEdited(true);
              }}
              aria-label="Valyuta"
              options={CURRENCIES}
            />
          </div>
          {effMode === "lot" && product?.baseCost != null && (
            <p className="col-span-3 text-[11px] text-ink-soft -mt-1">
              Mahsulot tannarxi: {formatMoney(product.baseCost, product.baseCostCurrency ?? "UZS")}
            </p>
          )}
        </div>
        {effMode === "lot" && (
          <div className="space-y-2">
            {extras.map((l, i) => {
              const lp = products.find((x) => x.id === l.productId);
              return (
                <div key={l.key} className="rounded-xl border border-border p-2 space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-ink-soft w-5 text-center tabular-nums">{i + 2}</span>
                    <div className="flex-1 min-w-0">
                      <SearchSelect
                        value={l.productId}
                        onChange={(id) => pickLineProduct(l.key, id)}
                        placeholder="Mahsulotni qidiring..."
                        ariaLabel={`${i + 2}-qator: mahsulot`}
                        options={products.map((p) => ({ value: p.id, label: p.name, hint: p.sku }))}
                        onCreate={(t) => setNewProd({ name: t, line: l.key })}
                        createLabel="Yangi mahsulot qo'shish"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setExtras((x) => x.filter((y) => y.key !== l.key))}
                      className="size-8 grid place-items-center rounded-lg text-ink-soft hover:text-danger hover:bg-panel-2 shrink-0"
                      aria-label={`${i + 2}-qatorni olib tashlash`}
                    >
                      <X size={15} aria-hidden />
                    </button>
                  </div>
                  <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_5.5rem] gap-2">
                    <DecimalInput
                      value={l.qty}
                      onChange={(v) => patchLine(l.key, { qty: v })}
                      placeholder={lp ? `Miqdor (${unitTypeLabel[lp.unitType]})` : "Miqdor"}
                      ariaLabel={`${i + 2}-qator: miqdor`}
                      ariaInvalid={!!l.error}
                    />
                    <MoneyInput
                      value={l.cost}
                      onChange={(v) => patchLine(l.key, { cost: v })}
                      currency={l.currency}
                      ariaLabel={`${i + 2}-qator: tannarx`}
                      placeholder="Tannarx"
                      className={INPUT}
                    />
                    <Select
                      value={l.currency}
                      onChange={(v) => patchLine(l.key, { currency: v as Currency })}
                      aria-label={`${i + 2}-qator: valyuta`}
                      options={CURRENCIES}
                    />
                  </div>
                  {l.error && (
                    <p role="alert" className="text-xs text-danger">
                      {l.error}
                    </p>
                  )}
                </div>
              );
            })}
            <button type="button" onClick={addLine} className="btn-soft h-8 px-3 text-xs inline-flex items-center gap-1.5">
              <Plus size={14} aria-hidden /> Mahsulot qo&apos;shish
            </button>
            {extras.length > 0 && <p className="text-[11px] text-ink-soft">Ombor, yetkazib beruvchi, faktura va sana barcha qatorlar uchun umumiy.</p>}
          </div>
        )}
        <div>
          <label className={LABEL}>Yetkazib beruvchi</label>
          <SearchSelect
            value={supplierId}
            onChange={setSupplierId}
            clearable
            ariaLabel="Yetkazib beruvchi"
            placeholder="Tanlang (ixtiyoriy)"
            options={suppliers.map((s) => ({ value: s.id, label: s.name }))}
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div>
            <label className={LABEL}>Hisob-faktura raqami</label>
            <input value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} className={INPUT} placeholder="INV-123" />
          </div>
          <div>
            <label className={LABEL}>Sana</label>
            <DatePicker value={date} onChange={setDate} ariaLabel="Kirim sanasi" />
          </div>
        </div>
        {effMode === "lot" && (
          <ReceiptFinance
            value={finance}
            onChange={setFinance}
            hasSupplier={!!supplierId}
            nextKey={() => lineKey.current++}
            lines={[
              { productId, qty, cost, currency },
              ...extras.map((l) => ({ productId: l.productId, qty: l.qty, cost: l.cost, currency: l.currency })),
            ].map((l) => {
              const q = parseDecimal(l.qty);
              const c = parseDecimal(l.cost);
              return {
                label: products.find((x) => x.id === l.productId)?.name ?? "Mahsulot",
                qty: typeof q === "number" ? q : 0,
                cost: typeof c === "number" ? c : null,
                currency: l.currency,
              };
            })}
          />
        )}
      </div>
      <ProductFormModal
        open={newProd !== null}
        onClose={() => setNewProd(null)}
        categories={categories}
        warehouses={warehouses}
        defaultName={newProd?.name}
        onCreated={(np) => {
          const opt: ProductOption = { id: np.id, name: np.name, sku: np.sku, unitType: np.unitType, baseCost: np.baseCost, baseCostCurrency: np.baseCostCurrency };
          setCreated((c) => [...c, opt]);
          const c = np.baseCost != null ? String(np.baseCost) : "";
          if (newProd?.line) patchLine(newProd.line, { productId: np.id, cost: c, currency: np.baseCostCurrency });
          else {
            setProductId(np.id);
            if (!costEdited) {
              setCost(c);
              setCurrency(np.baseCostCurrency);
            }
            setTimeout(() => qtyRef.current?.focus(), 60);
          }
        }}
      />
    </Modal>
  );
}

// ---------------- Partiya oynasi ----------------

function LotModal({ lot, onClose, suppliers }: { lot: LotData | null; onClose: () => void; suppliers: Option[] }) {
  if (!lot) return null;
  return <LotForm key={lot.id} lot={lot} onClose={onClose} suppliers={suppliers} />;
}

function LotForm({ lot, onClose, suppliers }: { lot: LotData; onClose: () => void; suppliers: Option[] }) {
  const router = useRouter();
  const { confirm, Dialog } = useDialog();
  const costInit = lot.cost != null ? String(lot.cost) : "";
  const priceInit = lot.price != null ? String(lot.price) : "";
  const dateInit = (lot.purchaseDate ?? lot.createdAt).slice(0, 10);
  const [cost, setCost] = useState(costInit);
  const [currency, setCurrency] = useState<Currency>(lot.costCurrency);
  const [price, setPrice] = useState(priceInit);
  const [supplierId, setSupplierId] = useState(lot.supplierId ?? "");
  const [invoiceNo, setInvoiceNo] = useState(lot.invoiceNo ?? "");
  const [date, setDate] = useState(dateInit);
  // Asosiy yo'l: necha birlik chiqarilishini yozish. "Yangi qoldiq" - qo'shimcha (sanoq farqi)
  const [writeOff, setWriteOff] = useState("");
  const [newQty, setNewQty] = useState(String(lot.qty));
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inflight = useRef(false);

  const unit = unitTypeLabel[lot.unitType];
  const dirty =
    cost !== costInit ||
    currency !== lot.costCurrency ||
    price !== priceInit ||
    supplierId !== (lot.supplierId ?? "") ||
    invoiceNo !== (lot.invoiceNo ?? "") ||
    date !== dateInit ||
    writeOff !== "" ||
    newQty !== String(lot.qty) ||
    reason !== "";

  async function save(extra?: { newQty: number; reason: string }) {
    if (inflight.current) return;
    const c = parseDecimal(cost);
    const p = parseDecimal(price);
    if (c === "bad" || p === "bad") return setErr("Tannarx va narx manfiy bo'lmagan son bo'lsin");
    let target: number | null;
    if (extra) target = extra.newQty;
    else if (writeOff.trim() !== "") {
      const w = parseDecimal(writeOff);
      if (w === "bad" || !w) return setErr("Chiqariladigan miqdor 0 dan katta bo'lsin");
      if (w > lot.qty + 1e-9) return setErr(`Partiyada faqat ${formatNumber(lot.qty)} ${unit} bor`);
      target = Math.round((lot.qty - w) * 1e6) / 1e6;
    } else {
      const q = parseDecimal(newQty);
      if (q === "bad") return setErr("Qoldiq manfiy bo'lmagan son bo'lsin");
      target = q;
    }
    const changedQty = target !== null && Math.abs(target - lot.qty) > 1e-9;
    const why = extra ? extra.reason : reason.trim();
    if (changedQty && why.length < 2) return setErr("Qoldiq o'zgargani uchun sababni yozing yoki yuqoridagi tugmalardan tanlang");
    inflight.current = true;
    setBusy(true);
    setErr(null);
    const r = await send(`/api/inventory-lots/${lot.id}`, "PATCH", {
      cost: c,
      costCurrency: currency,
      price: p,
      supplierId: supplierId || null,
      invoiceNo: invoiceNo.trim() || null,
      purchaseDate: date || null,
      ...(changedQty ? { adjust: { newQty: target, reason: why } } : {}),
    });
    inflight.current = false;
    setBusy(false);
    if (!r.ok) return setErr(r.message);
    toast.success(
      changedQty && target! < lot.qty ? `Hisobdan chiqarildi: ${formatNumber(lot.qty - target!)} ${unit}, ${lot.productName}` : "Partiya saqlandi"
    );
    onClose();
    router.refresh();
  }

  async function writeOffAll() {
    if (reason.trim().length < 2) return setErr("Hisobdan chiqarish sababini yozing yoki tugmalardan tanlang");
    const ok = await confirm(
      `${formatNumber(lot.qty)} ${unit} "${lot.productName}" hisobdan chiqariladi (sabab: ${reason.trim()}). Qoldiq nolga tushadi va harakat tarixiga yoziladi.`,
      { title: "Hisobdan chiqarish", confirmLabel: "Hisobdan chiqarish", danger: true }
    );
    if (!ok) return;
    await save({ newQty: 0, reason: reason.trim() });
  }

  async function remove() {
    if (inflight.current) return;
    const ok = await confirm(
      `Partiya o'chiriladi (${formatNumber(lot.qty)} ${unit}). Faqat xato kiritilgan kirimni o'chirish mumkin - sotuv yoki ishlab chiqarishda ishlatilgan partiya o'chmaydi, uni hisobdan chiqaring.`,
      { title: "Partiyani o'chirish", confirmLabel: "O'chirish", danger: true }
    );
    if (!ok) return;
    inflight.current = true;
    setBusy(true);
    const r = await send(`/api/inventory-lots/${lot.id}`, "DELETE");
    inflight.current = false;
    setBusy(false);
    if (!r.ok) return setErr(r.message);
    toast.success(`Partiya o'chirildi: ${lot.productName}`);
    onClose();
    router.refresh();
  }

  return (
    <>
      <Modal
        open
        onClose={onClose}
        onSubmit={() => void save()}
        busy={busy}
        dirty={dirty}
        size="lg"
        title={`Partiya - ${lot.productName}`}
        subtitle={`${lot.warehouseName} - qoldiq ${formatNumber(lot.qty)} ${unit} - kirim ${formatDate(lot.createdAt)}`}
        footer={
          <FormFooter error={err}>
            <button type="button" className="btn-danger mr-auto" disabled={busy} onClick={remove}>
              O&apos;chirish
            </button>
            <button type="button" className="btn-soft" onClick={onClose} disabled={busy}>
              Yopish
            </button>
            <button type="submit" className="btn-primary" aria-busy={busy} disabled={busy}>
              Saqlash
            </button>
          </FormFooter>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label className={LABEL}>Tannarx (birligiga)</label>
              <MoneyInput value={cost} onChange={setCost} currency={currency} ariaLabel="Tannarx" className={INPUT} />
            </div>
            <div>
              <label className={LABEL}>Valyuta</label>
              <Select value={currency} onChange={(v) => setCurrency(v as Currency)} aria-label="Valyuta" options={CURRENCIES} />
            </div>
            <div className="col-span-3">
              <label className={LABEL}>Sotuv narxi (ixtiyoriy)</label>
              <MoneyInput value={price} onChange={setPrice} currency={currency} ariaLabel="Sotuv narxi" className={INPUT} />
            </div>
          </div>
          <div>
            <label className={LABEL}>Yetkazib beruvchi</label>
            <SearchSelect
              value={supplierId}
              onChange={setSupplierId}
              clearable
              ariaLabel="Yetkazib beruvchi"
              placeholder="Tanlanmagan"
              options={suppliers.map((s) => ({ value: s.id, label: s.name }))}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className={LABEL}>Hisob-faktura raqami</label>
              <input value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} className={INPUT} />
            </div>
            <div>
              <label className={LABEL}>Kirim sanasi</label>
              <DatePicker value={date} onChange={setDate} ariaLabel="Kirim sanasi" />
            </div>
          </div>

          <div className="rounded-xl border border-border p-3 space-y-3">
            <p className="text-[13px] font-bold">Hisobdan chiqarish</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <label className={LABEL}>Chiqarish miqdori ({unit})</label>
                <DecimalInput value={writeOff} onChange={setWriteOff} placeholder={`Masalan: 12`} ariaLabel="Chiqarish miqdori" />
              </div>
              <div className="sm:col-span-2">
                <label className={LABEL}>Sabab (qoldiq o&apos;zgarsa majburiy)</label>
                <input value={reason} onChange={(e) => setReason(e.target.value)} className={INPUT} placeholder="Singan, sanoq farqi, brak..." />
              </div>
            </div>
            <ReasonChips value={reason} onPick={setReason} />
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn-soft text-danger" disabled={busy || lot.qty <= 0} onClick={writeOffAll}>
                Hammasini hisobdan chiqarish
              </button>
              {writeOff.trim() !== "" && parseDecimal(writeOff) !== "bad" && (
                <span className="text-xs text-ink-soft tabular-nums">
                  Qoladi: {formatNumber(Math.max(0, Math.round((lot.qty - ((parseDecimal(writeOff) as number) || 0)) * 1e6) / 1e6))} {unit}
                </span>
              )}
            </div>
            <details>
              <summary className="text-xs font-semibold text-primary cursor-pointer">Qoldiqni to&apos;g&apos;ridan-to&apos;g&apos;ri o&apos;zgartirish (sanoq farqi)</summary>
              <div className="mt-2 max-w-[200px]">
                <label className={LABEL}>Yangi qoldiq ({unit})</label>
                <DecimalInput value={newQty} onChange={setNewQty} ariaLabel="Yangi qoldiq" />
              </div>
            </details>
          </div>

          {lot.movements.length > 0 && (
            <div>
              <p className="text-[13px] font-bold mb-1.5">Shu partiya harakatlari</p>
              <ul className="space-y-1">
                {lot.movements.map((m, i) => (
                  <li key={i} className="flex justify-between gap-3 text-xs text-ink-soft">
                    <span className="truncate">
                      {formatDateTime(m.at)} - {m.reason ?? "-"}
                    </span>
                    <span className={`tabular-nums font-semibold shrink-0 ${m.type === "IN" ? "text-success" : "text-danger"}`}>
                      {m.type === "IN" ? "+" : "-"}
                      {formatNumber(m.qty)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </Modal>
      {Dialog}
    </>
  );
}

// ---------------- Rulon oynasi ----------------

function RollModal({ roll, onClose }: { roll: RollData | null; onClose: () => void }) {
  if (!roll) return null;
  return <RollForm key={roll.id} roll={roll} onClose={onClose} />;
}

function RollForm({ roll, onClose }: { roll: RollData; onClose: () => void }) {
  const router = useRouter();
  const { confirm, Dialog } = useDialog();
  const [batch, setBatch] = useState(roll.batchNumber ?? "");
  const [rollNo, setRollNo] = useState(roll.rollNumber ?? "");
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inflight = useRef(false);
  const dirty = batch !== (roll.batchNumber ?? "") || rollNo !== (roll.rollNumber ?? "") || reason !== "";

  async function save() {
    if (inflight.current) return;
    inflight.current = true;
    setBusy(true);
    setErr(null);
    const r = await send(`/api/inventory-rolls/${roll.id}`, "PATCH", { batchNumber: batch.trim() || null, rollNumber: rollNo.trim() || null });
    inflight.current = false;
    setBusy(false);
    if (!r.ok) return setErr(r.message);
    toast.success("Rulon saqlandi");
    onClose();
    router.refresh();
  }
  async function writeOff() {
    if (reason.trim().length < 2) return setErr("Sababni yozing yoki tugmalardan tanlang");
    const ok = await confirm(
      `Rulonning qolgan ${formatQty(roll.remainingLengthMm / 1000, 1)} m qismi hisobdan chiqariladi (${reason.trim()}).`,
      { title: "Rulonni hisobdan chiqarish", confirmLabel: "Hisobdan chiqarish", danger: true }
    );
    if (!ok || inflight.current) return;
    inflight.current = true;
    setBusy(true);
    setErr(null);
    const r = await send(`/api/inventory-rolls/${roll.id}`, "PATCH", { writeOff: { reason: reason.trim() } });
    inflight.current = false;
    setBusy(false);
    if (!r.ok) return setErr(r.message);
    toast.success(`Rulon hisobdan chiqarildi: ${roll.productName}`);
    onClose();
    router.refresh();
  }
  async function remove() {
    const ok = await confirm("Rulon o'chiriladi. Faqat xato kiritilgan, hali ishlatilmagan rulonni o'chirish mumkin.", {
      title: "Rulonni o'chirish",
      confirmLabel: "O'chirish",
      danger: true,
    });
    if (!ok || inflight.current) return;
    inflight.current = true;
    setBusy(true);
    setErr(null);
    const r = await send(`/api/inventory-rolls/${roll.id}`, "DELETE");
    inflight.current = false;
    setBusy(false);
    if (!r.ok) return setErr(r.message);
    toast.success(`Rulon o'chirildi: ${roll.productName}`);
    onClose();
    router.refresh();
  }

  return (
    <>
      <Modal
        open
        onClose={onClose}
        onSubmit={() => void save()}
        busy={busy}
        dirty={dirty}
        title={`Rulon - ${roll.productName}`}
        subtitle={`${roll.totalWidthMm} mm x ${formatQty(roll.totalLengthMm / 1000, 1)} m - qolgan ${formatQty(roll.remainingLengthMm / 1000, 1)} m${roll.warehouseName ? ` - ${roll.warehouseName}` : ""}`}
        footer={
          <FormFooter error={err}>
            <button type="button" className="btn-danger mr-auto" disabled={busy} onClick={remove}>
              O&apos;chirish
            </button>
            <button type="button" className="btn-soft" onClick={onClose} disabled={busy}>
              Yopish
            </button>
            <button type="submit" className="btn-primary" aria-busy={busy} disabled={busy}>
              Saqlash
            </button>
          </FormFooter>
        }
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={LABEL}>Partiya raqami</label>
              <input value={batch} onChange={(e) => setBatch(e.target.value)} className={INPUT} />
            </div>
            <div>
              <label className={LABEL}>Rulon raqami</label>
              <input value={rollNo} onChange={(e) => setRollNo(e.target.value)} className={INPUT} />
            </div>
          </div>
          <div className="rounded-xl border border-border p-3 space-y-2">
            <p className="text-[13px] font-bold">Hisobdan chiqarish</p>
            <input value={reason} onChange={(e) => setReason(e.target.value)} className={INPUT} placeholder="Sabab: brak, yo'qolgan..." aria-label="Sabab" />
            <ReasonChips value={reason} onPick={setReason} />
            <button type="button" className="btn-soft text-danger" disabled={busy || roll.status === "DEPLETED"} onClick={writeOff}>
              Qolgan qismini hisobdan chiqarish
            </button>
          </div>
        </div>
      </Modal>
      {Dialog}
    </>
  );
}

// ---------------- Hisobdan chiqarish (qator tugmasidan) ----------------

function WriteOffModal({ target, onClose }: { target: WriteOffTarget | null; onClose: () => void }) {
  if (!target) return null;
  return <WriteOffForm key={target.productId} target={target} onClose={onClose} />;
}

function WriteOffForm({ target, onClose }: { target: WriteOffTarget; onClose: () => void }) {
  const router = useRouter();
  const [lotId, setLotId] = useState(target.lots[0]?.id ?? "");
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inflight = useRef(false);
  const qtyRef = useRef<HTMLInputElement>(null);
  const unit = unitTypeLabel[target.unitType];
  const lot = target.lots.find((l) => l.id === lotId);

  async function submit() {
    if (inflight.current) return;
    if (!lot) return setErr("Partiyani tanlang");
    const q = parseDecimal(qty);
    if (q === "bad" || !q) {
      qtyRef.current?.focus();
      return setErr("Chiqariladigan miqdor 0 dan katta bo'lsin");
    }
    if (q > lot.qty + 1e-9) {
      qtyRef.current?.focus();
      return setErr(`Bu partiyada faqat ${formatNumber(lot.qty)} ${unit} bor`);
    }
    if (reason.trim().length < 2) return setErr("Sababni yozing yoki tugmalardan tanlang");
    inflight.current = true;
    setBusy(true);
    setErr(null);
    const r = await send(`/api/inventory-lots/${lot.id}`, "PATCH", {
      adjust: { newQty: Math.round((lot.qty - q) * 1e6) / 1e6, reason: reason.trim() },
    });
    inflight.current = false;
    setBusy(false);
    if (!r.ok) return setErr(r.message);
    toast.success(`Hisobdan chiqarildi: ${formatNumber(q)} ${unit}, ${target.productName}`);
    onClose();
    router.refresh();
  }

  return (
    <Modal
      open
      onClose={onClose}
      onSubmit={() => void submit()}
      busy={busy}
      dirty={qty !== "" || reason !== ""}
      size="sm"
      title="Hisobdan chiqarish"
      subtitle={target.productName}
      footer={
        <FormFooter error={err}>
          <button type="button" className="btn-soft" onClick={onClose} disabled={busy}>
            Bekor qilish
          </button>
          <button type="submit" className="btn-danger" aria-busy={busy} disabled={busy}>
            Hisobdan chiqarish
          </button>
        </FormFooter>
      }
    >
      <div className="space-y-3">
        {target.lots.length > 1 ? (
          <div>
            <label className={LABEL}>Qaysi partiyadan</label>
            <Select
              value={lotId}
              onChange={setLotId}
              aria-label="Partiya"
              options={target.lots.map((l) => ({ value: l.id, label: `${l.label} - ${formatNumber(l.qty)} ${unit}` }))}
            />
          </div>
        ) : (
          lot && (
            <p className="text-[13px] text-ink-soft">
              {lot.label} - qoldiq <b className="tabular-nums text-ink">{formatNumber(lot.qty)} {unit}</b>
            </p>
          )
        )}
        <div>
          <Label required className={LABEL}>Chiqarish miqdori ({unit})</Label>
          <div className="flex gap-2">
            <DecimalInput value={qty} onChange={setQty} inputRef={qtyRef} autoFocus ariaLabel="Chiqarish miqdori" />
            {lot && (
              <button type="button" className="btn-soft shrink-0" onClick={() => setQty(String(lot.qty))}>
                Hammasi
              </button>
            )}
          </div>
          {lot && parseDecimal(qty) !== "bad" && parseDecimal(qty) ? (
            <p className="text-[11px] text-ink-soft mt-1 tabular-nums">
              Qoladi: {formatNumber(Math.max(0, Math.round((lot.qty - (parseDecimal(qty) as number)) * 1e6) / 1e6))} {unit}
            </p>
          ) : null}
        </div>
        <div>
          <Label required className={LABEL}>Sabab</Label>
          <input value={reason} onChange={(e) => setReason(e.target.value)} className={INPUT} placeholder="Singan, brak, sanoq farqi..." aria-label="Sabab" />
          <div className="mt-2">
            <ReasonChips value={reason} onPick={setReason} />
          </div>
        </div>
      </div>
    </Modal>
  );
}

// ---------------- Sahifa uchun yagona "host" ----------------

export function StockHost({
  products,
  warehouses,
  suppliers,
  categories,
}: {
  products: ProductOption[];
  warehouses: Option[];
  suppliers: Option[];
  categories: Option[];
}) {
  const [receive, setReceive] = useState<ReceiveInitial | null>(null);
  const [lot, setLot] = useState<LotData | null>(null);
  const [roll, setRoll] = useState<RollData | null>(null);
  const [edit, setEdit] = useState<ProductFormProduct | null>(null);
  const [writeOff, setWriteOff] = useState<WriteOffTarget | null>(null);
  const [newProduct, setNewProduct] = useState(false);

  useEffect(() => {
    const onReceive = (e: Event) => setReceive((e as CustomEvent).detail ?? {});
    const onLot = (e: Event) => setLot((e as CustomEvent).detail);
    const onRoll = (e: Event) => setRoll((e as CustomEvent).detail);
    const onEdit = (e: Event) => setEdit((e as CustomEvent).detail);
    const onWriteOff = (e: Event) => setWriteOff((e as CustomEvent).detail);
    const onNew = () => setNewProduct(true);
    window.addEventListener(EV.receive, onReceive);
    window.addEventListener(EV.lot, onLot);
    window.addEventListener(EV.roll, onRoll);
    window.addEventListener(EV.editProduct, onEdit);
    window.addEventListener(EV.writeOff, onWriteOff);
    window.addEventListener("katalog:new", onNew);
    return () => {
      window.removeEventListener(EV.receive, onReceive);
      window.removeEventListener(EV.lot, onLot);
      window.removeEventListener(EV.roll, onRoll);
      window.removeEventListener(EV.editProduct, onEdit);
      window.removeEventListener(EV.writeOff, onWriteOff);
      window.removeEventListener("katalog:new", onNew);
    };
  }, []);

  return (
    <>
      <ReceiveModal
        open={receive !== null}
        onClose={() => setReceive(null)}
        products={products}
        warehouses={warehouses}
        suppliers={suppliers}
        categories={categories}
        initial={receive ?? {}}
      />
      <LotModal lot={lot} onClose={() => setLot(null)} suppliers={suppliers} />
      <RollModal roll={roll} onClose={() => setRoll(null)} />
      <WriteOffModal target={writeOff} onClose={() => setWriteOff(null)} />
      <ProductFormModal open={edit !== null} onClose={() => setEdit(null)} product={edit} categories={categories} />
      <ProductFormModal open={newProduct} onClose={() => setNewProduct(false)} categories={categories} warehouses={warehouses} />
    </>
  );
}

// ---------------- Tugmalar ----------------

/** "Kirim" tugmasi - oynani ochadi (mahsulot tayyor tanlangan bo'lishi mumkin). `label=""` - faqat ikonka */
export function ReceiveButton({
  productId,
  warehouseId,
  qty,
  label = "Kirim",
  className = "btn-primary",
}: {
  productId?: string;
  warehouseId?: string;
  /** Oldindan to'ldiriladigan miqdor (masalan, prognoz tavsiyasi) */
  qty?: number;
  label?: string;
  className?: string;
}) {
  const iconOnly = label === "";
  return (
    <button
      type="button"
      className={className}
      aria-label={iconOnly ? "Kirim" : undefined}
      title={iconOnly ? "Kirim" : undefined}
      onClick={() => fire(EV.receive, { productId, warehouseId, qty })}
    >
      {iconOnly ? (
        <PackagePlus size={16} aria-hidden />
      ) : (
        <>
          <Plus size={14} aria-hidden /> {label}
        </>
      )}
    </button>
  );
}

/** Mahsulot qoldig'idan hisobdan chiqarish oynasini ochadi (ikonka tugma) */
/** Qoralamani ochadi (kirim oynasi qoralama maydonlari bilan) */
export function OpenDraft({ draftId, children, className }: { draftId: string; children: React.ReactNode; className?: string }) {
  return (
    <button type="button" className={className} onClick={() => fire(EV.receive, { draftId })}>
      {children}
    </button>
  );
}

export function WriteOffButton({ target }: { target: WriteOffTarget }) {
  return (
    <button
      type="button"
      className="h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-lg text-ink-soft hover:bg-panel-2 hover:text-danger disabled:opacity-50"
      aria-label="Hisobdan chiqarish"
      title="Hisobdan chiqarish"
      onClick={() => fire(EV.writeOff, target)}
    >
      <PackageMinus size={16} aria-hidden />
    </button>
  );
}

/** Partiya/rulon qatori bosilganda oynani ochadigan o'rovchi */
export function OpenLot({ lot, children, className }: { lot: LotData; children: React.ReactNode; className?: string }) {
  return (
    <button type="button" className={className} onClick={() => fire(EV.lot, lot)}>
      {children}
    </button>
  );
}
export function OpenRoll({ roll, children, className }: { roll: RollData; children: React.ReactNode; className?: string }) {
  return (
    <button type="button" className={className} onClick={() => fire(EV.roll, roll)}>
      {children}
    </button>
  );
}

/** Mahsulot formasini ochish (tahrirlash) */
export function EditProductButton({
  product,
  className = "btn-soft",
  children,
  ariaLabel,
}: {
  product: ProductFormProduct;
  className?: string;
  children?: React.ReactNode;
  /** Faqat ikonka bo'lsa - tugma nomi */
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      className={className}
      aria-label={ariaLabel}
      title={ariaLabel}
      onClick={() => fire(EV.editProduct, product)}
    >
      {children ?? (
        <>
          <Pencil size={14} aria-hidden /> Tahrirlash
        </>
      )}
    </button>
  );
}

/** Arxivlash / tiklash (tasdiq bilan) */
export function ArchiveButton({
  productId,
  productName,
  archived,
  stock,
  className = "btn-soft",
  iconOnly,
}: {
  productId: string;
  productName: string;
  archived: boolean;
  stock?: number;
  className?: string;
  iconOnly?: boolean;
}) {
  const router = useRouter();
  const { confirm, alert, Dialog } = useDialog();
  const [busy, setBusy] = useState(false);
  const inflight = useRef(false);

  async function run() {
    if (inflight.current) return;
    const msg = archived
      ? `"${productName}" arxivdan qaytariladi - Kassa va buyurtma ro'yxatlarida yana ko'rinadi.`
      : `"${productName}" arxivlanadi: Kassa va yangi buyurtma ro'yxatlaridan yo'qoladi, lekin tarix, buyurtmalar va qoldiq saqlanadi${stock && stock > 0 ? ` (omborda ${formatNumber(stock)} qoldiq bor)` : ""}. Keyin tiklash mumkin.`;
    const ok = await confirm(msg, {
      title: archived ? "Mahsulotni tiklash" : "Mahsulotni arxivlash",
      confirmLabel: archived ? "Tiklash" : "Arxivlash",
      danger: !archived,
    });
    if (!ok) return;
    inflight.current = true;
    setBusy(true);
    const r = await send(`/api/catalog-products/${productId}`, "PATCH", { status: archived ? "active" : "inactive" });
    inflight.current = false;
    setBusy(false);
    if (!r.ok) return void alert(r.message);
    toast.success(archived ? `Tiklandi: ${productName}` : `Arxivlandi: ${productName}`);
    router.refresh();
  }

  const label = archived ? "Tiklash" : "Arxivlash";
  return (
    <>
      <button
        type="button"
        onClick={run}
        disabled={busy}
        aria-busy={busy || undefined}
        className={iconOnly ? ICON_BTN : className}
        aria-label={iconOnly ? label : undefined}
        title={label}
      >
        {archived ? <ArchiveRestore size={16} aria-hidden /> : <Archive size={16} aria-hidden />}
        {!iconOnly && <span>{label}</span>}
      </button>
      {Dialog}
    </>
  );
}
