"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import PriceLines, { type PriceLine } from "@/components/price-lines";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatMoney, formatQty } from "@/lib/utils";
import AnimatedNumber from "@/components/animated-number";
import { caretToEnd, typeaheadChar, useClientSearch } from "@/components/use-client-search";
import {
  Plus,
  Minus,
  Trash2,
  Receipt,
  Search,
  Clock,
  User,
  X,
  Layers,
  UserPlus,
} from "lucide-react";
import { NewClientModal } from "../mijozlar/add-client-button";
import { orderStatusLabel } from "@/lib/labels";
import { useDialog } from "@/components/use-dialog";
import MoneyInput from "@/components/money-input";
import { toast } from "@/components/toast";
import Select from "@/components/select";
import { MAX_POS_PAYMENTS, isBelowMin, minPriceUzs, posTotals, splitPayments, type PosDiscountMode } from "@/lib/pos-calc";
import ReceiptModal, { type PosReceipt } from "./receipt";

interface Product {
  id: string;
  name: string;
  sku: string;
  basePrice: number | null;
  basePriceCurrency: string;
  unitType: string;
  categoryId: string | null;
  priceLines?: PriceLine[];
  stockQty: number;
  minPrice: number | null;
  minPriceCurrency: string;
}

interface Category {
  id: string;
  name: string;
}

interface ClientOption {
  id: string;
  name: string;
  phone: string | null;
}

interface Line {
  id: string;
  name: string;
  quantity: number;
  price: number;
  /** Minimal narx (so'mda); undan past narx kiritilsa ogohlantiriladi */
  min: number | null;
}

interface DebtorRow {
  id: string;
  name: string;
  debt: Record<string, number>;
  orders: number;
}
interface OpenOrderRow {
  id: string;
  orderNumber: string;
  clientName: string;
  remaining: number;
  currency: string;
  status: string;
}

interface RecentOrderItem {
  catalogProductId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
}
interface RecentOrder {
  id: string;
  orderNumber: string;
  clientName: string;
  amount: number;
  currency: string;
  createdAt: string;
  items: RecentOrderItem[];
}

interface Props {
  products: Product[];
  categories: Category[];
  walkInId: string | null;
  clients: ClientOption[];
  accounts: { id: string; name: string; currency: string; type: string }[];
  recentOrders: RecentOrder[];
  debtors: DebtorRow[];
  debtorCount: number;
  openOrders: OpenOrderRow[];
  canWrite: boolean;
  /** 1 USD necha so'm (dollar narxli mahsulotlar uchun) */
  usdRate: number | null;
}

type SortKey = "name" | "price_asc" | "price_desc" | "stock";
const PAGE = 100;

/** Mahsulotning so'mdagi narxi; dollar narx kurs bilan o'giriladi, kurs yo'q bo'lsa null */
function priceUzs(p: Product, usdRate: number | null): number | null {
  const base = p.basePrice ?? 0;
  if (p.basePriceCurrency === "UZS") return base;
  if (p.basePriceCurrency === "USD" && usdRate) return Math.round(base * usdRate);
  return null;
}

function minUzs(p: Product, usdRate: number | null): number | null {
  return minPriceUzs(p.minPrice, p.minPriceCurrency, usdRate);
}

/** Miqdor maydoni: yozayotganda matn o'z holatida turadi (fokus yo'qolmaydi), Enter/blur'da qo'llanadi */
function QtyInput({ value, max, onCommit, label }: { value: number; max: number; onCommit: (n: number) => void; label: string }) {
  const [text, setText] = useState(String(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(String(value));
  }, [value]);
  function commit() {
    const n = Math.floor(Number(text));
    if (!Number.isFinite(n) || n < 1) {
      setText(String(value));
      return;
    }
    // Xom qiymat beriladi: stokdan oshsa setQty qator yonida xabar chiqaradi va qisadi
    onCommit(n);
    setText(String(Math.min(n, max)));
  }
  return (
    <input
      type="text"
      inputMode="numeric"
      value={text}
      aria-label={label}
      onFocus={(e) => {
        focused.current = true;
        e.currentTarget.select();
      }}
      onChange={(e) => setText(e.target.value.replace(/[^\d]/g, ""))}
      onBlur={() => {
        focused.current = false;
        commit();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
        }
      }}
      className="w-14 h-10 text-center font-bold tabular-nums rounded-lg border border-border bg-panel"
    />
  );
}

function newKey(): string {
  try {
    return crypto.randomUUID().replace(/-/g, "");
  } catch {
    return Math.random().toString(36).slice(2) + Date.now().toString(36) + Math.random().toString(36).slice(2);
  }
}

const ALL = "__all__";
const UNCATEGORIZED = "__uncategorized__";

function initials(name: string) {
  return name.trim().slice(0, 1).toUpperCase() || "?";
}

export default function PosClient({
  products,
  categories,
  walkInId,
  clients,
  accounts,
  recentOrders,
  debtors,
  debtorCount,
  openOrders,
  canWrite,
  usdRate,
}: Props) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState(ALL);
  const [lines, setLines] = useState<Line[]>([]);
  // To'lov qatorlari (ko'pi bilan 3 ta hisob). Birinchi qator amount=null bo'lsa -
  // "qolgan summa" avtomatik shu hisobga tushadi.
  const [pays, setPays] = useState<{ accountId: string; amount: string | null }[]>([
    { accountId: accounts[0]?.id ?? "", amount: null },
  ]);
  const [discountMode, setDiscountMode] = useState<PosDiscountMode>("AMOUNT");
  const [discountValue, setDiscountValue] = useState("");
  const [receipt, setReceipt] = useState<PosReceipt | null>(null);
  const [loading, setLoading] = useState(false);
  const [sort, setSort] = useState<SortKey>("name");
  const [shown, setShown] = useState(PAGE);
  const { alert, confirm, Dialog } = useDialog();
  const searchRef = useRef<HTMLInputElement>(null);
  const checkingOut = useRef(false);
  // Bitta savat - bitta kalit: tarmoq uzilib qayta yuborilsa server ikkinchi sotuv yaratmaydi
  const idemKey = useRef("");
  const [highlight, setHighlight] = useState(-1);
  // Mijoz bergan summa (naqd) - qaytimni hisoblash uchun
  const [received, setReceived] = useState("");
  const stockOf = (id: string) => products.find((p) => p.id === id)?.stockQty ?? 0;
  // Qator yonidagi xatolar (mahsulot id -> matn): stokdan oshganda aynan shu qatorda ko'rinadi
  const [lineErr, setLineErr] = useState<Record<string, string>>({});
  const errTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  function flagLine(id: string, msg: string) {
    setLineErr((e) => ({ ...e, [id]: msg }));
    clearTimeout(errTimers.current[id]);
    errTimers.current[id] = setTimeout(() => {
      setLineErr((e) => {
        const next = { ...e };
        delete next[id];
        return next;
      });
    }, 6000);
  }
  useEffect(() => {
    const timers = errTimers.current;
    return () => Object.values(timers).forEach(clearTimeout);
  }, []);
  const [newClientOpen, setNewClientOpen] = useState(false);

  // Mijoz — standart "Mehmon mijoz" (walk-in), qidirib boshqasini tanlash mumkin
  const [clientId, setClientId] = useState<string | null>(null);
  const [clientQuery, setClientQuery] = useState("");
  const [clientPanelOpen, setClientPanelOpen] = useState(false);
  const [clientHi, setClientHi] = useState(0);

  // Serverdan topilib tanlangan (sahifadagi 200 tadan tashqari) mijozlar
  const [extraClients, setExtraClients] = useState<ClientOption[]>([]);
  const selectedClient =
    clients.find((c) => c.id === clientId) ?? extraClients.find((c) => c.id === clientId);
  const { matches: allClientMatches, searching: clientSearching } = useClientSearch(clients, clientQuery, 8);
  const clientMatches = allClientMatches.slice(0, 8);
  function pickClient(c: ClientOption | null) {
    if (c && !clients.some((x) => x.id === c.id)) {
      setExtraClients((prev) => (prev.some((x) => x.id === c.id) ? prev : [c, ...prev]));
    }
    setClientId(c ? c.id : null);
  }

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of products) {
      const key = p.categoryId ?? UNCATEGORIZED;
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [products]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = products.filter((p) => {
      if (activeCategory !== ALL) {
        const key = p.categoryId ?? UNCATEGORIZED;
        if (key !== activeCategory) return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q)
      );
    });
    const price = (p: Product) => priceUzs(p, usdRate) ?? 0;
    if (sort === "price_asc") list.sort((a, b) => price(a) - price(b));
    else if (sort === "price_desc") list.sort((a, b) => price(b) - price(a));
    else if (sort === "stock") list.sort((a, b) => b.stockQty - a.stockQty);
    return list;
  }, [products, query, activeCategory, sort, usdRate]);

  const totals = posTotals(
    lines.map((l) => ({ quantity: l.quantity, unitPrice: l.price })),
    discountMode,
    Number(discountValue) || 0
  );
  const subtotal = totals.subtotal;
  const total = totals.total;
  // Har bir qatorning haqiqiy summasi (birinchi qator bo'sh bo'lsa - qolgan summa)
  const explicitSum = pays.reduce((s, r) => s + (r.amount === null ? 0 : Number(r.amount) || 0), 0);
  const effAmounts = pays.map((r) =>
    r.amount === null ? Math.max(0, total - explicitSum) : Number(r.amount) || 0
  );
  const split = splitPayments(total, effAmounts);
  const isWalkIn = !clientId;
  const isCredit = split.debt > 0 && !split.over;
  const receivedNum = Number(received) || 0;
  const change = receivedNum > 0 ? Math.max(0, receivedNum - split.paid) : 0;
  const creditBlocked = split.debt > 0 && isWalkIn;
  const payProblem = totals.invalid
    ? totals.invalid
    : split.over
      ? "To'lov summasi jami summadan oshib ketdi"
      : creditBlocked
        ? "Qarzga sotish uchun aniq mijozni tanlang (Mehmon mijozga qarz yozilmaydi)"
        : total > 0 && split.paid <= 0 && isWalkIn
          ? "To'lov summasini kiriting"
          : null;
  function setPay(i: number, patch: Partial<{ accountId: string; amount: string | null }>) {
    setPays((prev) => prev.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  }
  function addPay() {
    const used = new Set(pays.map((r) => r.accountId));
    const free = accounts.find((a) => !used.has(a.id));
    if (!free || pays.length >= MAX_POS_PAYMENTS) return;
    setPays((prev) => [...prev, { accountId: free.id, amount: "" }]);
  }
  function removePay(i: number) {
    setPays((prev) => {
      const next = prev.filter((_, k) => k !== i);
      // Birinchi qator o'chsa, yangi birinchi qator "qolgan summa"ga o'tadi
      if (i === 0 && next[0]) next[0] = { ...next[0], amount: null };
      return next;
    });
  }

  function add(p: Product) {
    const price = priceUzs(p, usdRate);
    if (price === null) {
      toast.error(`"${p.name}" narxi ${p.basePriceCurrency}da, kurs belgilanmagan - kassada sotib bo'lmaydi. Sozlamalarda kursni kiriting.`);
      return;
    }
    const inCart = lines.find((l) => l.id === p.id)?.quantity ?? 0;
    if (inCart + 1 > p.stockQty) {
      const msg = `Omborda faqat ${formatQty(p.stockQty)} ${p.unitType.toLowerCase()} bor`;
      if (inCart > 0) flagLine(p.id, msg);
      else toast.error(`"${p.name}": ${msg}.`);
      return;
    }
    if (!idemKey.current) idemKey.current = newKey();
    setLines((prev) => {
      const existing = prev.find((l) => l.id === p.id);
      if (existing)
        return prev.map((l) =>
          l.id === p.id ? { ...l, quantity: l.quantity + 1 } : l
        );
      return [...prev, { id: p.id, name: p.name, quantity: 1, price, min: minUzs(p, usdRate) }];
    });
  }
  function setQty(id: string, raw: number) {
    const max = stockOf(id);
    const qty = Math.min(Math.max(raw, 0), max);
    if (raw > max) flagLine(id, `Omborda faqat ${max} dona bor - ${max} ga tushirildi`);
    else
      setLineErr((e) => {
        if (!(id in e)) return e;
        const next = { ...e };
        delete next[id];
        return next;
      });
    setLines((prev) =>
      prev.map((l) => (l.id === id ? { ...l, quantity: qty } : l)).filter((l) => l.quantity > 0)
    );
  }
  function setPrice(id: string, price: number) {
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, price: Math.max(0, price) } : l)));
  }
  function inc(id: string) {
    setQty(id, (lines.find((l) => l.id === id)?.quantity ?? 0) + 1);
  }
  function dec(id: string) {
    setLines((prev) =>
      prev
        .map((l) => (l.id === id ? { ...l, quantity: l.quantity - 1 } : l))
        .filter((l) => l.quantity > 0)
    );
  }
  function remove(id: string) {
    setLines((prev) => prev.filter((l) => l.id !== id));
  }

  async function copyFrom(order: RecentOrder) {
    if (lines.length > 0) {
      const ok = await confirm(`Hozirgi savatdagi ${lines.length} ta mahsulot o'rniga ${order.orderNumber} sotuvi qo'yiladi.`, {
        danger: false,
        title: "Qayta sotish",
        confirmLabel: "Almashtirish",
      });
      if (!ok) return;
    }
    // Hozirgi narx va qoldiq bo'yicha: tugagan mahsulot tashlab ketiladi
    const next: Line[] = [];
    let skipped = 0;
    for (const it of order.items) {
      const p = products.find((x) => x.id === it.catalogProductId);
      const stock = p?.stockQty ?? 0;
      if (!p || stock <= 0) {
        skipped++;
        continue;
      }
      next.push({
        id: it.catalogProductId,
        name: it.productName,
        quantity: Math.min(it.quantity, stock),
        price: priceUzs(p, usdRate) ?? it.unitPrice,
        min: minUzs(p, usdRate),
      });
    }
    setLines(next);
    if (next.length > 0 && !idemKey.current) idemKey.current = newKey();
    if (skipped > 0) toast.info(`${skipped} ta mahsulot omborda yo'q, qo'shilmadi`);
    searchRef.current?.focus();
  }

  function setCredit(on: boolean) {
    if (on) {
      setPays((prev) => [{ accountId: prev[0]?.accountId ?? accounts[0]?.id ?? "", amount: "0" }]);
      setReceived("");
      if (isWalkIn) {
        setClientQuery("");
        setClientPanelOpen(true);
        toast.info("Qarzga sotish uchun mijozni tanlang");
      }
    } else {
      setPays((prev) => [{ accountId: prev[0]?.accountId ?? accounts[0]?.id ?? "", amount: null }]);
    }
  }

  // Qidiruvda Enter: aniq SKU yoki yagona natija savatga tushadi
  function onSearchKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (visible.length === 0) return;
      const last = Math.min(shown, visible.length) - 1;
      setHighlight((h) => (e.key === "ArrowDown" ? Math.min(last, h + 1) : Math.max(0, h - 1)));
      return;
    }
    if (e.key === "Escape") {
      if (query) {
        e.preventDefault();
        setQuery("");
        setHighlight(-1);
      }
      return;
    }
    if (e.key !== "Enter") return;
    e.preventDefault();
    const q = query.trim().toLowerCase();
    const exact = q ? visible.find((p) => p.sku.toLowerCase() === q) : undefined;
    const pick = exact ?? (visible.length === 1 ? visible[0] : highlight >= 0 ? visible[highlight] : undefined);
    if (!pick) {
      if (q && visible.length === 0) toast.error("Hech narsa topilmadi");
      return;
    }
    if (pick.stockQty <= 0) {
      toast.error(`"${pick.name}" omborda tugagan`);
      return;
    }
    add(pick);
    setQuery("");
    setHighlight(-1);
    searchRef.current?.focus();
  }

  async function checkout() {
    if (lines.length === 0 || checkingOut.current || !canWrite) return;
    const finalClientId = clientId ?? walkInId;
    if (!finalClientId) {
      toast.error("Walk-in mijoz topilmadi - seed skriptini ishga tushiring");
      return;
    }
    if (payProblem) {
      toast.error(payProblem);
      return;
    }
    const payments = pays
      .map((r, i) => ({ accountId: r.accountId, amount: effAmounts[i] }))
      .filter((r) => r.amount > 0);
    if (payments.some((r) => !r.accountId) || (total > 0 && split.debt <= 0 && payments.length === 0)) {
      alert("Kassaga tushadigan hisobni tanlang. So'mlik faol hisob yo'q bo'lsa, Moliya -> Hisoblar bo'limida yarating.");
      return;
    }
    const cheap = lines.filter((l) => isBelowMin(l.price, l.min));
    if (cheap.length > 0) {
      const ok = await confirm(
        `${cheap.map((l) => l.name).join(", ")}: narx minimal narxdan past. Baribir sotilsinmi?`,
        { danger: false, title: "Narx minimaldan past", confirmLabel: "Sotish" }
      );
      if (!ok) return;
    }
    if (split.debt > 0) {
      const ok = await confirm(
        `Qarzga: ${formatMoney(split.debt, "UZS")}\n\nMijoz: ${selectedClient?.name ?? ""}\nJami: ${formatMoney(total, "UZS")}, hozir to'lanadi: ${formatMoney(split.paid, "UZS")}.\nQolgan summa mijoz qarziga yoziladi.`,
        { danger: false, title: "Qarzga sotish", confirmLabel: "Tasdiqlash" }
      );
      if (!ok) return;
    }
    if (!idemKey.current) idemKey.current = newKey();
    checkingOut.current = true;
    setLoading(true);
    try {
      const res = await fetch("/api/pos/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idempotencyKey: idemKey.current,
          clientId: finalClientId,
          payments,
          discountMode,
          discountValue: Number(discountValue) || 0,
          items: lines.map((l) => ({
            catalogProductId: l.id,
            productName: l.name,
            quantity: l.quantity,
            unitPrice: l.price,
          })),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!data?.ok) {
        toast.error(data?.error?.message ?? "Sotuvni yakunlab bo'lmadi");
        return;
      }
      idemKey.current = "";
      setReceived("");
      setLines([]);
      setDiscountValue("");
      setPays([{ accountId: pays[0]?.accountId ?? accounts[0]?.id ?? "", amount: null }]);
      setClientId(null);
      setReceipt(data.data.receipt as PosReceipt);
      toast.success(data.data.duplicate ? "Bu sotuv avval saqlangan" : "Sotuv yakunlandi");
      if (data.data?.warning) alert(`Sotuv yakunlandi, lekin: ${data.data.warning}`, "Ombor ogohlantirishi");
      router.refresh();
    } catch {
      // So'rov serverga yetgan bo'lishi mumkin. Kalit saqlanadi - qayta bosilsa ikkinchi sotuv yaratilmaydi
      alert(
        "Aloqa uzildi. Sotuv saqlangan bo'lishi mumkin - Buyurtmalardan tekshiring. Tugmani qayta bossangiz ikkinchi sotuv yaratilmaydi.",
        "Aloqa uzildi"
      );
    } finally {
      checkingOut.current = false;
      setLoading(false);
    }
  }

  // Tezkor tugmalar: F2 yoki "/" - qidiruv, Ctrl+Enter / F9 - yakunlash, Esc - qidiruvni tozalash
  const checkoutRef = useRef(checkout);
  useEffect(() => {
    checkoutRef.current = checkout;
  });
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
      if (document.querySelector('[role="dialog"]')) return;
      if (e.key === "F2" || (e.key === "/" && !typing)) {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      } else if (e.key === "F9" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) {
        e.preventDefault();
        void checkoutRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[200px_1fr_360px] gap-4 items-start lg:items-stretch pb-24 lg:pb-0">
      {/* Kategoriyalar - chapda (telefonda gorizontal chiplar) */}
      <div className="panel p-2 flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible lg:self-start">
        <button
          type="button"
          onClick={() => setActiveCategory(ALL)}
          className={`shrink-0 lg:w-full flex items-center justify-between gap-2 px-3 py-2 lg:py-2.5 rounded-xl text-[13px] font-semibold whitespace-nowrap transition-colors ${
            activeCategory === ALL
              ? "bg-blue-50 text-blue-700"
              : "text-ink-soft hover:bg-panel-2 hover:text-ink"
          }`}
        >
          <span className="flex items-center gap-2">
            <Layers size={15} aria-hidden /> Barchasi
          </span>
          <span className="text-xs font-bold">{products.length}</span>
        </button>
        {categories
          .filter((c) => (counts.get(c.id) ?? 0) > 0 || activeCategory === c.id)
          .map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setActiveCategory(c.id)}
            className={`shrink-0 lg:w-full flex items-center justify-between gap-2 px-3 py-2 lg:py-2.5 rounded-xl text-[13px] font-semibold whitespace-nowrap transition-colors ${
              activeCategory === c.id
                ? "bg-blue-50 text-blue-700"
                : "text-ink-soft hover:bg-panel-2 hover:text-ink"
            }`}
          >
            <span className="lg:truncate">{c.name}</span>
            <span className="text-xs font-bold shrink-0">
              {counts.get(c.id) ?? 0}
            </span>
          </button>
        ))}
      </div>

      {/* Mahsulotlar ro'yxati - o'rtada */}
      <div className="panel p-4 md:p-5 min-w-0">
        <div className="flex gap-2 mb-4">
        <div className="relative flex-1">
          <Search
            size={16}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft"
            aria-hidden
          />
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setShown(PAGE);
              setHighlight(-1);
            }}
            onKeyDown={onSearchKey}
            aria-label="Mahsulot qidirish"
            placeholder="Mahsulot nomi yoki SKU (Enter - qo'shish, F2)…"
            className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-border bg-panel"
            autoFocus
          />
        </div>
        <div className="w-44 shrink-0">
          <Select
            value={sort}
            onChange={(v) => setSort(v as SortKey)}
            aria-label="Saralash"
            options={[
              { value: "name", label: "Nomi: A-Z" },
              { value: "price_asc", label: "Narx: arzonroq" },
              { value: "price_desc", label: "Narx: qimmatroq" },
              { value: "stock", label: "Omborda ko'pi" },
            ]}
          />
        </div>
        </div>

        {lines.length === 0 && !query && (debtors.length > 0 || openOrders.length > 0) && (
          <div className="mb-4 grid grid-cols-1 gap-3" data-testid="pos-empty-panels">
            {debtors.length > 0 && (
              <section aria-label="Qarzdorlar" className="rounded-xl border border-border p-2.5">
                <div className="flex items-center justify-between mb-1.5">
                  <h3 className="text-xs font-bold text-ink-soft uppercase tracking-wider">Qarzdorlar ({debtorCount})</h3>
                  <Link href="/mijozlar?debt=1" className="text-xs font-semibold text-primary hover:underline">
                    Hammasi
                  </Link>
                </div>
                <ul className="space-y-0.5">
                  {debtors.map((d) => (
                    <li key={d.id}>
                      <Link href={`/mijozlar/${d.id}`} className="flex items-center justify-between gap-2 px-1.5 py-1 rounded-lg hover:bg-panel-2 text-[13px]">
                        <span className="truncate font-medium">{d.name}</span>
                        <span className="shrink-0 font-bold tabular-nums text-warning">
                          {Object.entries(d.debt)
                            .filter(([, v]) => v > 0.009)
                            .map(([cur, v]) => formatMoney(v, cur))
                            .join(" + ")}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {openOrders.length > 0 && (
              <section aria-label="Ochiq buyurtmalar" className="rounded-xl border border-border p-2.5">
                <div className="flex items-center justify-between mb-1.5">
                  <h3 className="text-xs font-bold text-ink-soft uppercase tracking-wider">Ochiq buyurtmalar</h3>
                  <Link href="/buyurtmalar" className="text-xs font-semibold text-primary hover:underline">
                    Hammasi
                  </Link>
                </div>
                <ul className="space-y-0.5">
                  {openOrders.map((o) => (
                    <li key={o.id}>
                      <Link href={`/buyurtmalar/${o.id}`} className="flex items-center justify-between gap-2 px-1.5 py-1 rounded-lg hover:bg-panel-2 text-[13px]">
                        <span className="truncate">
                          <span className="font-semibold text-primary">{o.orderNumber}</span>{" "}
                          <span className="text-ink-soft">{o.clientName}</span>
                        </span>
                        <span className="shrink-0 text-xs text-ink-soft">
                          {orderStatusLabel[o.status as keyof typeof orderStatusLabel] ?? o.status}
                          {o.remaining > 0.009 && (
                            <b className="ml-1.5 text-warning tabular-nums">{formatMoney(o.remaining, o.currency)}</b>
                          )}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}

        {recentOrders.length > 0 && !query && (
          <div className="mb-4">
            <div className="flex items-center gap-2 mb-2 text-xs text-ink-soft font-semibold">
              <Clock size={12} aria-hidden /> Qayta sotish - oxirgi sotuvlar
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {recentOrders.slice(0, 3).map((o) => (
                <div
                  key={o.id}
                  className="text-left p-2 rounded-xl border border-border bg-panel hover:bg-panel-2 hover:border-primary transition"
                >
                  <Link href={`/buyurtmalar/${o.id}`} className="text-xs font-semibold text-primary truncate block hover:underline">
                    {o.orderNumber}
                  </Link>
                  <button
                    type="button"
                    onClick={() => void copyFrom(o)}
                    className="block w-full text-left"
                    title={`${o.items.map((i) => i.productName).join(", ")} - bosib savatga qo'yish`}
                  >
                    <span className="block text-xs text-ink-soft truncate">{o.items.length} ta mahsulot</span>
                    <span className="block text-[13px] font-bold whitespace-nowrap">{formatMoney(o.amount, o.currency)}</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-1.5 max-h-[65vh] overflow-y-auto pr-1">
          {visible.slice(0, shown).map((p, idx) => {
            const inCartQty = lines.find((l) => l.id === p.id)?.quantity ?? 0;
            const left = p.stockQty - inCartQty;
            const outOfStock = p.stockQty <= 0;
            return (
              <button
                key={p.id}
                type="button"
                ref={(el) => {
                  if (el && idx === highlight) el.scrollIntoView({ block: "nearest" });
                }}
                onClick={() => {
                  if (!outOfStock) add(p);
                  searchRef.current?.focus();
                }}
                disabled={outOfStock}
                className={`w-full flex items-center gap-3 p-2.5 rounded-xl border hover:border-border hover:bg-panel-2 transition-colors text-left disabled:opacity-60 disabled:cursor-not-allowed ${
                  idx === highlight ? "border-primary bg-panel-2" : "border-transparent"
                }`}
              >
                <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 grid place-items-center font-bold text-xs shrink-0">
                  {initials(p.name)}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-[13px] line-clamp-2 sm:line-clamp-1 break-words">{p.name}</p>
                  <p className="text-xs text-ink-soft">
                    SKU {p.sku} ·{" "}
                    {outOfStock ? (
                      <span className="text-danger font-semibold">Tugagan</span>
                    ) : inCartQty > 0 ? (
                      <span className={left <= 0 ? "text-danger font-semibold" : "text-ink font-semibold"}>
                        qoldi {formatQty(left)} {p.unitType.toLowerCase()} <span className="font-normal text-ink-soft">(savatda {inCartQty})</span>
                      </span>
                    ) : (
                      `${formatQty(p.stockQty)} ${p.unitType.toLowerCase()}`
                    )}
                  </p>
                  <PriceLines lines={p.priceLines ?? []} only={["ULGURJI", "DONA", "MINIMAL"]} />
                </div>
                <p className="text-[13px] font-bold whitespace-nowrap tabular-nums text-right">
                  {formatMoney(priceUzs(p, usdRate) ?? p.basePrice ?? 0, priceUzs(p, usdRate) === null ? p.basePriceCurrency : "UZS")}
                  {p.basePriceCurrency !== "UZS" && (
                    <span className="block text-[10px] font-normal text-ink-soft">
                      {formatMoney(p.basePrice ?? 0, p.basePriceCurrency)}
                    </span>
                  )}
                </p>
                <span
                  className={`w-8 h-8 rounded-lg grid place-items-center shrink-0 ${
                    outOfStock ? "bg-slate-100 text-ink-soft" : "bg-blue-50 text-blue-600"
                  }`}
                >
                  <Plus size={16} aria-hidden />
                </span>
              </button>
            );
          })}
          {visible.length > shown && (
            <button
              type="button"
              onClick={() => setShown((n) => n + PAGE)}
              className="btn-soft w-full"
            >
              Yana ko&apos;rsatish ({visible.length - shown} ta qoldi)
            </button>
          )}
          {visible.length === 0 && (
            <p className="text-sm text-ink-soft text-center py-10">
              {query || activeCategory !== ALL ? "Filtr bo'yicha hech narsa topilmadi" : "Mahsulot yo'q"}
              {(query || activeCategory !== ALL) && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setActiveCategory(ALL);
                  }}
                  className="block mx-auto mt-2 text-primary font-semibold"
                >
                  Filtrni tozalash
                </button>
              )}
            </p>
          )}
        </div>
      </div>

      <NewClientModal
        open={newClientOpen}
        onClose={() => setNewClientOpen(false)}
        onCreated={(cl) => {
          pickClient({ id: cl.id, name: cl.name, phone: cl.phone });
          setNewClientOpen(false);
          setClientQuery("");
          searchRef.current?.focus();
        }}
      />

      {/* Tranzaksiya - o'ngda */}
      <div id="pos-cart" className="panel p-4 md:p-5 flex flex-col min-w-0">
        <h2 className="font-bold mb-3 flex items-center gap-2">
          <Receipt size={18} aria-hidden /> Tranzaksiya
        </h2>

        <div
          className="relative mb-4"
          onKeyDown={(e) => {
            if (e.key === "Escape" && clientPanelOpen) {
              e.stopPropagation();
              setClientPanelOpen(false);
            }
          }}
        >
          <div className="flex items-center rounded-xl border border-border bg-panel hover:border-primary/50">
            <button
              type="button"
              aria-haspopup="listbox"
              aria-expanded={clientPanelOpen}
              onClick={() => {
                setClientHi(0);
                setClientPanelOpen((v) => !v);
              }}
              onKeyDown={(e) => {
                if (clientPanelOpen) return;
                const ch = typeaheadChar(e);
                if (ch || e.key === "ArrowDown") {
                  e.preventDefault();
                  setClientQuery(ch ?? "");
                  setClientHi(0);
                  setClientPanelOpen(true);
                }
              }}
              className="flex-1 min-w-0 flex items-center gap-2 p-2.5 text-left rounded-xl"
            >
              <User size={15} className="text-ink-soft shrink-0" aria-hidden />
              <span className="text-sm font-medium truncate flex-1">
                {selectedClient ? selectedClient.name : "Mehmon mijoz"}
              </span>
            </button>
            {selectedClient && (
              <button
                type="button"
                onClick={() => setClientId(null)}
                aria-label="Mijozni olib tashlash"
                className="w-10 h-10 grid place-items-center text-ink-soft hover:text-danger shrink-0"
              >
                <X size={14} aria-hidden />
              </button>
            )}
          </div>

          {clientPanelOpen && (
            <>
              <div
                className="fixed inset-0 z-20"
                onClick={() => setClientPanelOpen(false)}
              />
              <div role="listbox" aria-label="Mijoz" className="absolute left-0 right-0 top-12 z-30 panel p-2 max-h-72 overflow-y-auto">
                <input
                  autoFocus
                  onFocus={caretToEnd}
                  value={clientQuery}
                  onChange={(e) => {
                    setClientQuery(e.target.value);
                    setClientHi(0);
                  }}
                  onKeyDown={(e) => {
                    const total = clientMatches.length + 1;
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setClientHi((h) => Math.min(total - 1, h + 1));
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setClientHi((h) => Math.max(0, h - 1));
                    } else if (e.key === "Enter") {
                      e.preventDefault();
                      const c = clientHi === 0 ? null : clientMatches[clientHi - 1];
                      pickClient(c ?? null);
                      setClientPanelOpen(false);
                      setClientQuery("");
                      searchRef.current?.focus();
                    }
                  }}
                  aria-label="Mijozni qidirish"
                  placeholder="Ism yoki telefon…"
                  className="w-full px-3 py-2 rounded-lg border border-border bg-panel text-sm mb-1"
                />
                <button
                  type="button"
                  role="option"
                  aria-selected={clientHi === 0}
                  onClick={() => {
                    setClientId(null);
                    setClientPanelOpen(false);
                    setClientQuery("");
                  }}
                  className={`w-full text-left px-3 py-2 rounded-lg hover:bg-panel-2 text-sm font-semibold text-ink-soft ${clientHi === 0 ? "bg-panel-2" : ""}`}
                >
                  Mehmon mijoz (standart)
                </button>
                {clientMatches.map((c, i) => (
                  <button
                    key={c.id}
                    type="button"
                    role="option"
                    aria-selected={clientHi === i + 1}
                    onClick={() => {
                      pickClient(c);
                      setClientPanelOpen(false);
                      setClientQuery("");
                    }}
                    className={`w-full text-left px-3 py-2 rounded-lg hover:bg-panel-2 text-sm ${clientHi === i + 1 ? "bg-panel-2" : ""}`}
                  >
                    <span className="font-medium">{c.name}</span>
                    {c.phone && (
                      <span className="text-ink-soft"> - {c.phone}</span>
                    )}
                  </button>
                ))}
                {canWrite && (
                  <button
                    type="button"
                    onClick={() => {
                      setClientPanelOpen(false);
                      setNewClientOpen(true);
                    }}
                    className="w-full mt-1 flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-primary/50 text-primary text-sm font-semibold hover:bg-panel-2"
                  >
                    <UserPlus size={15} aria-hidden /> Yangi mijoz{clientQuery.trim() ? `: "${clientQuery.trim()}"` : ""}
                  </button>
                )}
                {clientMatches.length === 0 && (
                  <p className="text-xs text-ink-soft text-center py-3" aria-live="polite">
                    {clientSearching ? "Qidirilmoqda..." : "Mijoz topilmadi"}
                  </p>
                )}
                {clientMatches.length > 0 && clientSearching && (
                  <p className="text-[11px] text-ink-soft text-center pt-1">Qidirilmoqda...</p>
                )}
              </div>
            </>
          )}
        </div>

        <div className="space-y-2 max-h-[40vh] lg:max-h-[calc(100vh-34rem)] lg:min-h-24 overflow-y-auto mb-4">
          {lines.map((l) => (
            <div
              key={l.id}
              className="flex items-center gap-1.5 p-2 rounded-xl border border-border"
            >
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold truncate">{l.name}</p>
                <div className="flex items-center gap-1 mt-0.5">
                  <MoneyInput
                    value={l.price ? String(l.price) : ""}
                    onChange={(v) => setPrice(l.id, Number(v) || 0)}
                    ariaLabel={`${l.name} narxi`}
                    placeholder="0"
                    className="w-24 px-1.5 py-1 rounded-md border border-border bg-panel text-xs text-right"
                  />
                  <span className="text-xs text-ink-soft">
                    &times; {formatQty(l.quantity)} ={" "}
                    <AnimatedNumber
                      value={l.price * l.quantity}
                      kind="money"
                      className="font-semibold text-ink"
                    />
                  </span>
                </div>
                {lineErr[l.id] && (
                  <p role="alert" className="mt-1 text-xs font-semibold text-danger">
                    {lineErr[l.id]}
                  </p>
                )}
                {isBelowMin(l.price, l.min) && (
                  <p role="status" className="mt-1 text-xs font-semibold text-warning">
                    Narx minimaldan past: eng kami {formatMoney(l.min, "UZS")}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dec(l.id)}
                aria-label={`${l.name}: kamaytirish`}
                className="w-10 h-10 shrink-0 rounded-lg bg-panel border border-border grid place-items-center"
              >
                <Minus size={16} aria-hidden />
              </button>
              <QtyInput
                value={l.quantity}
                max={stockOf(l.id)}
                label={`${l.name} miqdori`}
                onCommit={(n) => setQty(l.id, n)}
              />
              <button
                type="button"
                onClick={() => inc(l.id)}
                aria-label={`${l.name}: ko'paytirish`}
                className="w-10 h-10 shrink-0 rounded-lg bg-panel border border-border grid place-items-center"
              >
                <Plus size={16} aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => remove(l.id)}
                aria-label={`${l.name}: qatorni o'chirish`}
                className="w-10 h-10 shrink-0 rounded-lg text-danger grid place-items-center hover:bg-panel-2"
              >
                <Trash2 size={16} aria-hidden />
              </button>
            </div>
          ))}
          {lines.length === 0 && (
            <p className="text-sm text-ink-soft text-center py-6">
              Mahsulot tanlang yoki SKU skanlang
            </p>
          )}
        </div>

        {/* To'lov usuli: to'langan yoki qarzga */}
        <div role="group" aria-label="To'lov usuli" className="mt-auto mb-3 flex rounded-xl border border-border overflow-hidden text-sm font-bold">
          <button
            type="button"
            aria-pressed={!isCredit}
            onClick={() => setCredit(false)}
            className={`flex-1 h-10 ${!isCredit ? "bg-primary text-white" : "bg-panel text-ink-soft hover:bg-panel-2"}`}
          >
            To&apos;langan
          </button>
          <button
            type="button"
            aria-pressed={isCredit}
            onClick={() => setCredit(true)}
            className={`flex-1 h-10 border-l border-border ${isCredit ? "bg-primary text-white" : "bg-panel text-ink-soft hover:bg-panel-2"}`}
          >
            Qarzga (nasiya)
          </button>
        </div>

        <div className="mb-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="block text-[11px] font-bold uppercase tracking-wider text-ink-soft">
              Kassaga tushadi:
            </span>
            {pays.length < MAX_POS_PAYMENTS && accounts.length > pays.length && (
              <button type="button" onClick={addPay} className="h-8 px-1 text-xs font-semibold text-primary flex items-center gap-1">
                <Plus size={12} aria-hidden /> Bo&apos;lib to&apos;lash
              </button>
            )}
          </div>
          {pays.map((r, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <div className="flex-1 min-w-0">
                <Select
                  value={r.accountId}
                  onChange={(v) => setPay(i, { accountId: v })}
                  options={accounts
                    .filter((a) => a.id === r.accountId || !pays.some((o, k) => k !== i && o.accountId === a.id))
                    .map((a) => ({
                      value: a.id,
                      label: `${a.name} (${a.type === "CASH" ? "naqd" : "bank"})`,
                    }))}
                  placeholder="Hisob yo'q"
                />
              </div>
              <MoneyInput
                value={r.amount === null ? (effAmounts[i] ? String(effAmounts[i]) : "") : r.amount}
                onChange={(v) => setPay(i, { amount: v })}
                placeholder="0"
                ariaLabel="To'lov summasi"
                className="w-28 px-2 py-2 rounded-xl border border-border bg-panel text-sm text-right"
              />
              {i === 0 && r.amount !== null ? (
                <button
                  type="button"
                  onClick={() => setPay(0, { amount: null })}
                  title="Qolgan summani shu hisobga"
                  className="h-8 px-2.5 rounded-lg bg-accent-soft text-xs font-semibold text-primary shrink-0"
                >
                  To&apos;liq
                </button>
              ) : null}
              {pays.length > 1 && (
                <button
                  type="button"
                  onClick={() => removePay(i)}
                  aria-label="Qatorni o'chirish"
                  className="w-8 h-8 rounded-lg text-danger grid place-items-center shrink-0"
                >
                  <X size={13} aria-hidden />
                </button>
              )}
            </div>
          ))}
          {accounts.length === 0 && (
            <p className="text-xs text-danger mt-1">So&apos;mlik faol hisob yo&apos;q - Moliya bo&apos;limida yarating.</p>
          )}
        </div>

        {/* Naqd: olingan summa va qaytim */}
        {total > 0 && !isCredit && (
          <div className="mb-3 rounded-xl border border-border p-2.5 space-y-2">
            <div className="flex items-center gap-2">
              <label htmlFor="pos-received" className="text-[11px] font-bold uppercase tracking-wider text-ink-soft shrink-0">
                Olingan
              </label>
              <MoneyInput
                id="pos-received"
                value={received}
                onChange={setReceived}
                placeholder="Mijoz bergan summa"
                className="flex-1 min-w-0 px-2 py-2 rounded-xl border border-border bg-panel text-sm text-right"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: "Aniq", value: split.paid },
                { label: "50 000", value: 50000 },
                { label: "100 000", value: 100000 },
              ]
                .filter((q) => q.value > 0)
                .map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    onClick={() => setReceived(String(q.value))}
                    className="h-8 px-3 rounded-lg bg-panel-2 border border-border text-xs font-semibold"
                  >
                    {q.label}
                  </button>
                ))}
            </div>
            {receivedNum > 0 && (
              receivedNum >= split.paid ? (
                <div className="flex items-baseline justify-between">
                  <span className="text-[13px] font-semibold text-ink-soft">Qaytim</span>
                  <span aria-live="polite" className="text-2xl font-extrabold text-success tabular-nums">{formatMoney(change, "UZS")}</span>
                </div>
              ) : (
                <p aria-live="polite" className="text-xs text-danger">
                  Yetmaydi: {formatMoney(split.paid - receivedNum, "UZS")}
                </p>
              )
            )}
          </div>
        )}

        <div className="mb-3 flex items-center gap-1.5">
          <label htmlFor="pos-discount" className="text-[11px] font-bold uppercase tracking-wider text-ink-soft shrink-0">Chegirma</label>
          <MoneyInput
            id="pos-discount"
            value={discountValue}
            onChange={setDiscountValue}
            decimals={discountMode === "PERCENT"}
            placeholder="0"
            className="flex-1 min-w-0 px-2 py-2 rounded-xl border border-border bg-panel text-sm text-right"
          />
          <div className="flex rounded-xl border border-border overflow-hidden shrink-0 text-xs font-bold">
            {(["AMOUNT", "PERCENT"] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={discountMode === m}
                onClick={() => setDiscountMode(m)}
                className={`px-3 h-9 ${discountMode === m ? "bg-primary text-white" : "bg-panel text-ink-soft"}`}
              >
                {m === "AMOUNT" ? "so'm" : "%"}
              </button>
            ))}
          </div>
        </div>

        <div className="p-3 rounded-xl bg-panel-2 border border-border mb-3 space-y-1">
          {totals.discount > 0 && (
            <>
              <div className="flex items-baseline justify-between text-[13px] text-ink-soft">
                <span>Mahsulotlar</span>
                <span className="tabular-nums">{formatMoney(subtotal, "UZS")}</span>
              </div>
              <div className="flex items-baseline justify-between text-[13px] text-emerald-600">
                <span>Chegirma{totals.discountPercent > 0 ? ` (${totals.discountPercent}%)` : ""}</span>
                <span className="tabular-nums">-{formatMoney(totals.discount, "UZS")}</span>
              </div>
            </>
          )}
          <div className="flex items-baseline justify-between">
            <span className="text-[13px] font-semibold text-ink-soft">Jami</span>
            <span className="text-xl font-extrabold text-ink tabular-nums">
              <AnimatedNumber value={total} kind="money" />
            </span>
          </div>
          {split.debt > 0 && !split.over && (
            <div className="flex items-baseline justify-between text-[13px] font-bold text-amber-600">
              <span>Qarzga:</span>
              <span className="tabular-nums">{formatMoney(split.debt, "UZS")}</span>
            </div>
          )}
          {payProblem && lines.length > 0 && <p className="text-xs text-danger">{payProblem}</p>}
        </div>

        <button
          type="button"
          onClick={() => void checkout()}
          aria-busy={loading}
          disabled={!canWrite || loading || lines.length === 0 || !!payProblem}
          className="btn-primary w-full h-11 disabled:bg-slate-100 disabled:text-ink-soft disabled:border-border disabled:cursor-not-allowed"
        >
          Sotuvni yakunlash
        </button>
        <p className="mt-1.5 text-center text-[11px] text-ink-soft">Ctrl+Enter yoki F9</p>
      </div>

      {/* Telefonda: jami va yakunlash tugmasi doim pastda ko'rinib turadi */}
      <div className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-panel border-t border-border px-4 py-3 flex items-center gap-3" data-print-hide>
        <a href="#pos-cart" className="flex-1 min-w-0">
          <span className="block text-[11px] font-bold uppercase tracking-wider text-ink-soft">
            Jami · {lines.reduce((n, l) => n + l.quantity, 0)} ta
          </span>
          <span className="block text-lg font-extrabold text-ink tabular-nums truncate">{formatMoney(total, "UZS")}</span>
          {payProblem && lines.length > 0 && <span className="block text-xs text-danger truncate">{payProblem}</span>}
        </a>
        <button
          type="button"
          onClick={() => void checkout()}
          aria-busy={loading}
          disabled={!canWrite || loading || lines.length === 0 || !!payProblem}
          className="btn-primary h-11 px-5 disabled:bg-slate-100 disabled:text-ink-soft disabled:border-border disabled:cursor-not-allowed"
        >
          Yakunlash
        </button>
      </div>
      {receipt && (
        <ReceiptModal
          receipt={receipt}
          onClose={() => {
            setReceipt(null);
            router.refresh();
            // Keyingi mijoz: skaner uchun fokus qidiruvga qaytadi
            setTimeout(() => searchRef.current?.focus(), 0);
          }}
        />
      )}
      {Dialog}
    </div>
  );
}
