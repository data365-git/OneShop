"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ClipboardList, PackageCheck, Plus, Search, Trash2 } from "lucide-react";
import type { Currency, UnitType } from "@prisma/client";
import Modal from "@/components/modal";
import Select from "@/components/select";
import SearchSelect from "@/components/search-select";
import MoneyInput from "@/components/money-input";
import DatePicker from "@/components/date-picker";
import { toast } from "@/components/toast";
import { unitTypeLabel } from "@/lib/labels";
import { cn, formatDate, formatDateTime, formatMoney, formatNumber } from "@/lib/utils";
import { DecimalInput, FormFooter, INPUT, LABEL } from "../fields";
import { PO_SOURCES, PO_SOURCE_LABEL, PO_STATUS_LABEL, poSourceLabel } from "@/lib/purchase-orders-labels";
import ReceiptFinance, { emptyFinance, financePayload, type FinanceState } from "../receipt-finance";

type Status = "ORDERED" | "PARTIAL" | "RECEIVED" | "CANCELLED";
interface ProductOption {
  id: string;
  name: string;
  sku: string;
  unitType: UnitType;
  baseCost: number | null;
  baseCostCurrency: Currency;
}
interface Option {
  id: string;
  name: string;
}
interface OrderRow {
  id: string;
  orderNumber: string | number;
  status: Status;
  source?: string | null;
  supplier: Option | null;
  warehouse: Option;
  expectedDate: string | null;
  createdAt: string;
  itemsCount: number;
  totalQty: number;
  receivedQty: number;
  totals: { currency: string; amount: number }[];
}
interface OrderItem {
  id: string;
  product: { id: string; name: string; unitType: UnitType };
  qty: number;
  receivedQty: number;
  remaining: number;
  cost: number | null;
  costCurrency: Currency;
  lots?: { id: string; date: string; qty: number; invoiceNo: string | null }[];
}
interface OrderDetail extends OrderRow {
  note?: string | null;
  items: OrderItem[];
}

const STATUS_LABEL: Record<Status, string> = PO_STATUS_LABEL;
const STATUS_CHIP: Record<Status, string> = {
  ORDERED: "bg-amber-50 text-amber-700 border border-amber-200",
  PARTIAL: "bg-sky-50 text-sky-700 border border-sky-200",
  RECEIVED: "bg-emerald-50 text-emerald-700 border border-emerald-200",
  CANCELLED: "bg-rose-50 text-rose-700 border border-rose-200",
};
const FILTERS: { value: "" | Status; label: string }[] = [
  { value: "", label: "Hammasi" },
  { value: "ORDERED", label: PO_STATUS_LABEL.ORDERED },
  { value: "PARTIAL", label: "Qisman keldi" },
  { value: "RECEIVED", label: "Keldi" },
  { value: "CANCELLED", label: "Bekor" },
];
const CURRENCIES = [
  { value: "UZS", label: "so'm" },
  { value: "USD", label: "$" },
  { value: "EUR", label: "€" },
  { value: "RUB", label: "₽" },
];

type Res<T> = { ok: true; data: T } | { ok: false; message: string };
async function api<T = unknown>(url: string, method = "GET", body?: unknown): Promise<Res<T>> {
  try {
    const res = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const d = await res.json();
    if (!d.ok) return { ok: false, message: d.error?.message ?? "Xato" };
    return { ok: true, data: d.data as T };
  } catch {
    return { ok: false, message: "Tarmoq xatosi - qaytadan urinib ko'ring" };
  }
}

function num(v: string): number {
  const n = Number(v.replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}
function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}
function totalsText(t: { currency: string; amount: number }[]): string {
  const parts = t.filter((x) => x.amount > 0).map((x) => formatMoney(x.amount, x.currency));
  return parts.length ? parts.join(" + ") : "-";
}
function isOverdue(o: Pick<OrderRow, "status" | "expectedDate">): boolean {
  if (!o.expectedDate || (o.status !== "ORDERED" && o.status !== "PARTIAL")) return false;
  return o.expectedDate.slice(0, 10) < new Date().toISOString().slice(0, 10);
}
function StatusChip({ status }: { status: Status }) {
  return <span className={cn("px-2 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap", STATUS_CHIP[status])}>{STATUS_LABEL[status]}</span>;
}
function Progress({ done, total, unit }: { done: number; total: number; unit?: string }) {
  const pct = total > 0 ? Math.min(100, (done / total) * 100) : 0;
  return (
    <div className="min-w-[110px]">
      <p className="text-xs tabular-nums">
        keldi {formatNumber(round3(done))} / {formatNumber(round3(total))}
        {unit ? ` ${unit}` : ""}
      </p>
      <div className="h-1.5 rounded-full bg-panel-2 mt-1 overflow-hidden">
        <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export default function OrdersClient({
  canWrite,
  products,
  warehouses,
  suppliers,
}: {
  canWrite: boolean;
  products: ProductOption[];
  warehouses: Option[];
  suppliers: Option[];
}) {
  const [status, setStatus] = useState<"" | Status>("");
  const [q, setQ] = useState("");
  const [source, setSource] = useState("");
  const [orders, setOrders] = useState<OrderRow[] | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const n = ++seq.current;
    const sp = new URLSearchParams();
    if (status) sp.set("status", status);
    if (q.trim()) sp.set("q", q.trim());
    if (source) sp.set("source", source);
    const r = await api<{ orders: OrderRow[] }>(`/api/purchase-orders?${sp}`);
    if (n !== seq.current) return;
    if (r.ok) {
      setOrders(r.data.orders);
      setLoadErr(null);
    } else setLoadErr(r.message);
  }, [status, q, source]);

  useEffect(() => {
    const t = setTimeout(() => void load(), q ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  const newBtn = canWrite && (
    <button type="button" className="btn-primary" onClick={() => setCreating(true)}>
      <Plus size={16} /> Yangi zakaz
    </button>
  );

  return (
    <div>
      <div className="flex flex-col md:flex-row md:items-center gap-3 mb-4">
        <div className="flex gap-1.5 overflow-x-auto -mx-1 px-1 pb-1 md:pb-0">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              aria-pressed={status === f.value}
              onClick={() => setStatus(f.value)}
              className={cn(
                "px-3 min-h-9 rounded-full border text-xs font-semibold whitespace-nowrap transition-colors",
                status === f.value ? "border-primary bg-primary/10 text-primary" : "border-border text-ink-soft hover:bg-panel-2"
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="md:ml-auto md:w-44">
          <Select
            value={source}
            onChange={setSource}
            aria-label="Manba bo'yicha filtr"
            options={[{ value: "", label: "Barcha manbalar" }, ...PO_SOURCES.map((v) => ({ value: v, label: PO_SOURCE_LABEL[v] }))]}
          />
        </div>
        <div className="relative md:w-72">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Raqam yoki ta'minotchi..."
            aria-label="Qidirish"
            className={cn(INPUT, "pl-9")}
          />
        </div>
        {newBtn}
      </div>

      {loadErr && (
        <p role="alert" className="mb-3 p-2 rounded-lg bg-rose-50 border border-rose-200 text-danger text-sm">
          {loadErr}
        </p>
      )}

      {orders === null && !loadErr ? (
        <div className="panel p-6 text-sm text-ink-soft">Yuklanmoqda...</div>
      ) : orders && orders.length === 0 ? (
        <div className="panel p-8 text-center">
          <ClipboardList size={32} className="mx-auto text-ink-soft mb-2" />
          <p className="font-bold">{status || q || source ? "Zakaz topilmadi" : "Hali zakaz yo'q"}</p>
          <p className="text-sm text-ink-soft mt-1 mb-4">Ta&apos;minotchiga zakaz bering, tovar kelganda shu yerdan kirim qilasiz</p>
          {canWrite && <div className="flex justify-center">{newBtn}</div>}
        </div>
      ) : orders ? (
        <>
          {/* Telefon: kartochkalar */}
          <div className="md:hidden space-y-2">
            {orders.map((o) => (
              <button key={o.id} type="button" onClick={() => setOpenId(o.id)} className="panel w-full text-left p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold">№ {o.orderNumber}</span>
                  <StatusChip status={o.status} />
                </div>
                <p className="text-sm">
                  {o.supplier?.name ?? "Ta'minotchisiz"} - {o.warehouse.name}{o.source ? ` - ${poSourceLabel(o.source)}` : ""}
                </p>
                <Progress done={o.receivedQty} total={o.totalQty} />
                <div className="flex justify-between gap-2 text-xs text-ink-soft">
                  <span className={cn(isOverdue(o) && "text-danger font-semibold")}>
                    {o.expectedDate ? `Kutilmoqda: ${formatDate(o.expectedDate)}${isOverdue(o) ? " (kechikdi)" : ""}` : "Sana yo'q"}
                  </span>
                  <span className="tabular-nums">{totalsText(o.totals)}</span>
                </div>
              </button>
            ))}
          </div>
          {/* Kompyuter: jadval */}
          <div className="hidden md:block panel overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-left text-xs text-ink-soft border-b border-border">
                  <th className="px-3 py-2 font-semibold">Zakaz</th>
                  <th className="px-3 py-2 font-semibold">Ta&apos;minotchi</th>
                  <th className="px-3 py-2 font-semibold">Manba</th>
                  <th className="px-3 py-2 font-semibold">Ombor</th>
                  <th className="px-3 py-2 font-semibold">Holati</th>
                  <th className="px-3 py-2 font-semibold">Kelishi</th>
                  <th className="px-3 py-2 font-semibold">Kutilgan sana</th>
                  <th className="px-3 py-2 font-semibold text-right">Summa</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.id} onClick={() => setOpenId(o.id)} className="border-b border-border last:border-0 hover:bg-panel-2 cursor-pointer">
                    <td className="px-3 py-2.5 font-bold">
                      № {o.orderNumber}
                      <span className="block text-xs font-normal text-ink-soft">
                        {formatDate(o.createdAt)} - {o.itemsCount} ta mahsulot
                      </span>
                    </td>
                    <td className="px-3 py-2.5">{o.supplier?.name ?? "-"}</td>
                    <td className="px-3 py-2.5">{poSourceLabel(o.source) || "-"}</td>
                    <td className="px-3 py-2.5">{o.warehouse.name}</td>
                    <td className="px-3 py-2.5">
                      <StatusChip status={o.status} />
                    </td>
                    <td className="px-3 py-2.5">
                      <Progress done={o.receivedQty} total={o.totalQty} />
                    </td>
                    <td className={cn("px-3 py-2.5", isOverdue(o) && "text-danger font-semibold")}>
                      {o.expectedDate ? formatDate(o.expectedDate) : "-"}
                      {isOverdue(o) && <span className="block text-xs">kechikdi</span>}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{totalsText(o.totals)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      {creating && (
        <NewOrderModal
          products={products}
          warehouses={warehouses}
          suppliers={suppliers}
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            void load();
          }}
        />
      )}
      {openId && <DetailModal id={openId} canWrite={canWrite} onClose={() => setOpenId(null)} onChanged={() => void load()} />}
    </div>
  );
}

// ---------------- Yangi zakaz ----------------

interface Line {
  key: number;
  productId: string;
  qty: string;
  cost: string;
  currency: Currency;
}

function NewOrderModal({
  products,
  warehouses,
  suppliers,
  onClose,
  onSaved,
}: {
  products: ProductOption[];
  warehouses: Option[];
  suppliers: Option[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const key = useRef(2);
  const [supplierId, setSupplierId] = useState("");
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id ?? "");
  const [source, setSource] = useState("");
  const [expectedDate, setExpectedDate] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<Line[]>([{ key: 1, productId: "", qty: "", cost: "", currency: "UZS" }]);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  const patch = (k: number, p: Partial<Line>) => {
    setDirty(true);
    setLines((ls) => ls.map((l) => (l.key === k ? { ...l, ...p } : l)));
  };
  const pick = (k: number, id: string) => {
    const p = products.find((x) => x.id === id);
    patch(k, { productId: id, ...(p?.baseCost != null ? { cost: String(p.baseCost), currency: p.baseCostCurrency } : {}) });
  };

  const totals = new Map<string, number>();
  for (const l of lines) {
    const c = num(l.cost);
    if (c > 0 && num(l.qty) > 0) totals.set(l.currency, (totals.get(l.currency) ?? 0) + c * num(l.qty));
  }

  async function submit() {
    if (saving) return;
    if (!warehouseId) return setErr("Omborni tanlang");
    const filled = lines.filter((l) => l.productId || l.qty || l.cost);
    if (filled.length === 0) return setErr("Kamida bitta mahsulot qo'shing");
    for (const l of filled) {
      if (!l.productId) return setErr("Har qatorda mahsulotni tanlang");
      if (!(num(l.qty) > 0)) return setErr("Miqdor noldan katta bo'lishi kerak");
    }
    if (new Set(filled.map((l) => l.productId)).size !== filled.length) return setErr("Bir mahsulot ikki marta kiritilgan - qatorlarni birlashtiring");
    setErr(null);
    setSaving(true);
    const r = await api("/api/purchase-orders", "POST", {
      supplierId: supplierId || undefined,
      warehouseId,
      expectedDate: expectedDate || undefined,
      note: note.trim() || undefined,
      source: source || undefined,
      items: filled.map((l) => ({
        catalogProductId: l.productId,
        qty: num(l.qty),
        ...(num(l.cost) > 0 ? { cost: num(l.cost), costCurrency: l.currency } : {}),
      })),
    });
    setSaving(false);
    if (!r.ok) return setErr(r.message);
    toast.success("Zakaz yaratildi");
    onSaved();
  }

  return (
    <Modal
      open
      onClose={onClose}
      onSubmit={() => void submit()}
      busy={saving}
      dirty={dirty}
      size="lg"
      title="Yangi zakaz"
      subtitle="Ta'minotchiga buyurtma - tovar kelganda shu zakaz bo'yicha kirim qilinadi"
      footer={
        <FormFooter error={err}>
          <button type="button" className="btn-soft" onClick={onClose} disabled={saving}>
            Bekor qilish
          </button>
          <button type="submit" className="btn-primary" disabled={saving}>
            {saving ? "Saqlanmoqda..." : "Zakaz berish"}
          </button>
        </FormFooter>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={LABEL}>Ta&apos;minotchi</label>
            <SearchSelect
              value={supplierId}
              onChange={(v) => {
                setDirty(true);
                setSupplierId(v);
              }}
              clearable
              ariaLabel="Ta'minotchi"
              placeholder="Tanlang (ixtiyoriy)"
              options={suppliers.map((s) => ({ value: s.id, label: s.name }))}
            />
          </div>
          <div>
            <label className={LABEL}>Qaysi omborga</label>
            <Select
              value={warehouseId}
              onChange={(v) => {
                setDirty(true);
                setWarehouseId(v);
              }}
              options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
              placeholder="Omborni tanlang"
            />
          </div>
          <div>
            <label className={LABEL}>Manba</label>
            <Select
              value={source}
              onChange={(v) => {
                setDirty(true);
                setSource(v);
              }}
              aria-label="Manba"
              placeholder="Tanlang (ixtiyoriy)"
              options={[{ value: "", label: "Tanlanmagan" }, ...PO_SOURCES.map((v) => ({ value: v, label: PO_SOURCE_LABEL[v] }))]}
            />
          </div>
          <div>
            <label className={LABEL}>Kutilayotgan sana</label>
            <DatePicker
              value={expectedDate}
              onChange={(v) => {
                setDirty(true);
                setExpectedDate(v);
              }}
              ariaLabel="Kutilayotgan sana"
            />
          </div>
          <div>
            <label className={LABEL}>Izoh</label>
            <input
              value={note}
              onChange={(e) => {
                setDirty(true);
                setNote(e.target.value);
              }}
              className={INPUT}
              placeholder="Ixtiyoriy"
            />
          </div>
        </div>

        <div>
          <p className={LABEL}>Mahsulotlar</p>
          <div className="space-y-2">
            {lines.map((l, i) => {
              const unit = products.find((p) => p.id === l.productId)?.unitType;
              return (
                <div key={l.key} className="rounded-xl border border-border p-2 space-y-2">
                  <div className="flex gap-2 items-start">
                    <div className="flex-1 min-w-0">
                      <SearchSelect
                        value={l.productId}
                        onChange={(id) => pick(l.key, id)}
                        placeholder="Mahsulotni qidiring..."
                        ariaLabel={`${i + 1}-qator: mahsulot`}
                        options={products.map((p) => ({ value: p.id, label: p.name, hint: p.sku }))}
                      />
                    </div>
                    {lines.length > 1 && (
                      <button
                        type="button"
                        aria-label="Qatorni o'chirish"
                        className="h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-lg text-ink-soft hover:bg-panel-2 hover:text-danger"
                        onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-[1fr_1.4fr_auto] gap-2">
                    <div className="relative">
                      <DecimalInput
                        value={l.qty}
                        onChange={(v) => patch(l.key, { qty: v })}
                        ariaLabel={`${i + 1}-qator: miqdor`}
                        placeholder="Miqdor"
                        className={unit ? "pr-10" : undefined}
                      />
                      {unit && <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-ink-soft pointer-events-none">{unitTypeLabel[unit]}</span>}
                    </div>
                    <MoneyInput
                      value={l.cost}
                      onChange={(v) => patch(l.key, { cost: v })}
                      currency={l.currency}
                      ariaLabel={`${i + 1}-qator: narx`}
                      placeholder="Narx (ixtiyoriy)"
                      className={INPUT}
                    />
                    <Select value={l.currency} onChange={(v) => patch(l.key, { currency: v as Currency })} options={CURRENCIES} className="w-20" />
                  </div>
                </div>
              );
            })}
          </div>
          <button
            type="button"
            className="btn-soft mt-2"
            onClick={() => {
              setDirty(true);
              setLines((ls) => [...ls, { key: key.current++, productId: "", qty: "", cost: "", currency: "UZS" }]);
            }}
          >
            <Plus size={16} /> Mahsulot qo&apos;shish
          </button>
        </div>

        <p className="text-sm font-bold text-right">Jami: {totals.size ? [...totals].map(([c, a]) => formatMoney(a, c)).join(" + ") : "-"}</p>
      </div>
    </Modal>
  );
}

// ---------------- Zakaz tafsiloti ----------------

function DetailModal({ id, canWrite, onClose, onChanged }: { id: string; canWrite: boolean; onClose: () => void; onChanged: () => void }) {
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [mode, setMode] = useState<null | "receive" | "cancel" | "close">(null);

  const load = useCallback(async () => {
    const r = await api<{ order: OrderDetail }>(`/api/purchase-orders/${id}`);
    if (r.ok) {
      setOrder(r.data.order);
      setErr(null);
    } else setErr(r.message);
  }, [id]);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const done = () => {
    setMode(null);
    void load();
    onChanged();
  };

  const o = order;
  const history = (o?.items ?? [])
    .flatMap((it) => (it.lots ?? []).map((l) => ({ ...l, productName: it.product.name })))
    .sort((a, b) => b.date.localeCompare(a.date));
  const open = o && (o.status === "ORDERED" || o.status === "PARTIAL");

  return (
    <>
      <Modal
        open
        onClose={onClose}
        size="lg"
        title={o ? `Zakaz № ${o.orderNumber}` : "Zakaz"}
        subtitle={o ? `${o.supplier?.name ?? "Ta'minotchisiz"} - ${o.warehouse.name}${o.source ? ` - Manba: ${poSourceLabel(o.source)}` : ""}` : undefined}
        footer={
          o && canWrite && open ? (
            <FormFooter error={null}>
              {o.receivedQty === 0 && (
                <button type="button" className="btn-danger sm:mr-auto" onClick={() => setMode("cancel")}>
                  Bekor qilish
                </button>
              )}
              {o.status === "PARTIAL" && (
                <button type="button" className="btn-soft sm:mr-auto" onClick={() => setMode("close")}>
                  Yopish
                </button>
              )}
              <button type="button" className="btn-primary" onClick={() => setMode("receive")}>
                <PackageCheck size={16} /> Kirim qilish
              </button>
            </FormFooter>
          ) : undefined
        }
      >
        {err && (
          <p role="alert" className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-danger text-sm">
            {err}
          </p>
        )}
        {!o && !err && <p className="text-sm text-ink-soft">Yuklanmoqda...</p>}
        {o && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <StatusChip status={o.status} />
              <Progress done={o.receivedQty} total={o.totalQty} />
              <span className="text-xs text-ink-soft">Berilgan: {formatDate(o.createdAt)}</span>
              {o.expectedDate && (
                <span className={cn("text-xs", isOverdue(o) ? "text-danger font-semibold" : "text-ink-soft")}>
                  Kutilgan: {formatDate(o.expectedDate)}
                  {isOverdue(o) ? " (kechikdi)" : ""}
                </span>
              )}
              <span className="text-sm font-bold ml-auto tabular-nums">{totalsText(o.totals)}</span>
            </div>
            {o.note && <p className="text-sm text-ink-soft">{o.note}</p>}

            <div className="space-y-2">
              {o.items.map((it) => (
                <div key={it.id} className="rounded-xl border border-border p-3 space-y-1.5">
                  <div className="flex justify-between gap-2 text-sm">
                    <span className="font-semibold min-w-0 break-words">{it.product.name}</span>
                    {it.cost != null && <span className="text-xs text-ink-soft tabular-nums whitespace-nowrap">{formatMoney(it.cost, it.costCurrency)}</span>}
                  </div>
                  <Progress done={it.receivedQty} total={it.qty} unit={unitTypeLabel[it.product.unitType]} />
                  {it.remaining > 0 && o.status !== "CANCELLED" && (
                    <p className="text-xs text-ink-soft">
                      Qoldi: {formatNumber(round3(it.remaining))} {unitTypeLabel[it.product.unitType]}
                    </p>
                  )}
                </div>
              ))}
            </div>

            <div>
              <p className={LABEL}>Kelganlar tarixi</p>
              {history.length === 0 ? (
                <p className="text-sm text-ink-soft">Hali tovar kelmagan</p>
              ) : (
                <ul className="divide-y divide-border rounded-xl border border-border">
                  {history.map((l, i) => (
                    <li key={i} className="px-3 py-2 text-sm flex flex-wrap justify-between gap-x-3">
                      <span className="min-w-0 break-words">{l.productName}</span>
                      <span className="tabular-nums font-semibold">+{formatNumber(round3(l.qty))}</span>
                      <span className="w-full text-xs text-ink-soft">
                        {formatDateTime(l.date)}
                        {l.invoiceNo ? ` - faktura ${l.invoiceNo}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Modal>

      {o && mode === "receive" && <ReceiveOrderModal order={o} onClose={() => setMode(null)} onDone={done} />}
      {o && (mode === "cancel" || mode === "close") && <ReasonModal order={o} action={mode} onClose={() => setMode(null)} onDone={done} />}
    </>
  );
}

function ReasonModal({ order, action, onClose, onDone }: { order: OrderDetail; action: "cancel" | "close"; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const cancel = action === "cancel";

  async function submit() {
    if (saving) return;
    if (!reason.trim()) return setErr("Sababni yozing");
    setErr(null);
    setSaving(true);
    const r = await api(`/api/purchase-orders/${order.id}`, "PATCH", { action, reason: reason.trim() });
    setSaving(false);
    if (!r.ok) return setErr(r.message);
    toast.success(cancel ? "Zakaz bekor qilindi" : "Zakaz yopildi");
    onDone();
  }

  return (
    <Modal
      open
      onClose={onClose}
      onSubmit={() => void submit()}
      busy={saving}
      size="sm"
      title={cancel ? `Zakaz № ${order.orderNumber} bekor qilinsinmi?` : `Zakaz № ${order.orderNumber} yopilsinmi?`}
      subtitle={cancel ? "Hali hech narsa kelmagan zakaz bekor qilinadi" : "Qolgan tovar kelmaydi, zakaz yakunlanadi"}
      footer={
        <FormFooter error={err}>
          <button type="button" className="btn-soft" onClick={onClose} disabled={saving}>
            Orqaga
          </button>
          <button type="submit" className={cancel ? "btn-danger" : "btn-primary"} disabled={saving}>
            {saving ? "Saqlanmoqda..." : cancel ? "Bekor qilish" : "Yopish"}
          </button>
        </FormFooter>
      }
    >
      <label className={LABEL} htmlFor="po-reason">
        Sabab
      </label>
      <input id="po-reason" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} className={INPUT} placeholder="Nega?" />
    </Modal>
  );
}

function ReceiveOrderModal({ order, onClose, onDone }: { order: OrderDetail; onClose: () => void; onDone: () => void }) {
  const pending = order.items.filter((i) => i.remaining > 0);
  const [qtys, setQtys] = useState<Record<string, string>>(() => Object.fromEntries(pending.map((i) => [i.id, String(round3(i.remaining))])));
  const [invoiceNo, setInvoiceNo] = useState("");
  const [finance, setFinance] = useState<FinanceState>(emptyFinance);
  const fkey = useRef(1);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  async function submit() {
    if (saving) return;
    const lines = pending.map((i) => ({ itemId: i.id, qty: num(qtys[i.id] ?? "") })).filter((l) => l.qty > 0);
    if (lines.length === 0) return setErr("Kamida bitta mahsulot uchun miqdor kiriting");
    setErr(null);
    setSaving(true);
    const r = await api(`/api/purchase-orders/${order.id}/receive`, "POST", {
      lines,
      invoiceNo: invoiceNo.trim() || undefined,
      warehouseId: order.warehouse.id,
      ...financePayload(finance),
    });
    setSaving(false);
    if (!r.ok) return setErr(r.message);
    toast.success("Kirim qilindi");
    const w = (r.data as { warning?: string | null } | undefined)?.warning;
    if (w) toast.info(w);
    onDone();
  }

  return (
    <Modal
      open
      onClose={onClose}
      onSubmit={() => void submit()}
      busy={saving}
      dirty={dirty}
      size="lg"
      title={`Kirim qilish - zakaz № ${order.orderNumber}`}
      subtitle={`${order.warehouse.name} omboriga. Kelmaganiga 0 yozing`}
      footer={
        <FormFooter error={err}>
          <button type="button" className="btn-soft" onClick={onClose} disabled={saving}>
            Bekor qilish
          </button>
          <button type="submit" className="btn-primary" disabled={saving}>
            {saving ? "Saqlanmoqda..." : "Kirim qilish"}
          </button>
        </FormFooter>
      }
    >
      <div className="space-y-3">
        {pending.map((i) => (
          <div key={i.id} className="rounded-xl border border-border p-3 space-y-1.5">
            <p className="text-sm font-semibold break-words">{i.product.name}</p>
            <p className="text-xs text-ink-soft">
              Zakaz: {formatNumber(round3(i.qty))} - keldi: {formatNumber(round3(i.receivedQty))} - qoldi: {formatNumber(round3(i.remaining))}{" "}
              {unitTypeLabel[i.product.unitType]}
            </p>
            <div className="relative">
              <DecimalInput
                value={qtys[i.id] ?? ""}
                onChange={(v) => {
                  setDirty(true);
                  setQtys((s) => ({ ...s, [i.id]: v }));
                }}
                ariaLabel={`${i.product.name}: kelgan miqdor`}
                className="pr-12"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-ink-soft pointer-events-none">{unitTypeLabel[i.product.unitType]}</span>
            </div>
          </div>
        ))}
        <div>
          <label className={LABEL} htmlFor="po-invoice">
            Faktura raqami
          </label>
          <input
            id="po-invoice"
            value={invoiceNo}
            onChange={(e) => {
              setDirty(true);
              setInvoiceNo(e.target.value);
            }}
            className={INPUT}
            placeholder="Ixtiyoriy"
          />
        </div>
        <ReceiptFinance
          value={finance}
          onChange={(v) => {
            setDirty(true);
            setFinance(v);
          }}
          hasSupplier={!!order.supplier}
          nextKey={() => fkey.current++}
          lines={pending.map((i) => ({
            label: i.product.name,
            qty: num(qtys[i.id] ?? ""),
            cost: i.cost,
            currency: i.costCurrency,
          }))}
        />
      </div>
    </Modal>
  );
}
