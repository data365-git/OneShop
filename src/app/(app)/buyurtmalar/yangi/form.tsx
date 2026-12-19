"use client";

import PriceLines, { type PriceLine } from "@/components/price-lines";
import { checkMinimum } from "@/lib/product-prices-core";
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Label, RequiredMark } from "@/components/field";
import PhoneInput from "@/components/phone-input";
import { useRouter } from "next/navigation";
import { Trash2, Plus, UserPlus, Minus, Search, User, X, Phone, Car, Tag, Package, Save } from "lucide-react";
import { formatMoney, formatQty } from "@/lib/utils";
import Modal from "@/components/modal";
import { EXPENSE_TYPE_NAMES, payerLabel, type ExpensePayer } from "@/lib/order-expense";
import AddCounterpartyButton from "../../kontragentlar/add-counterparty-button";
import MoneyInput from "@/components/money-input";
import AnimatedNumber from "@/components/animated-number";
import Select from "@/components/select";
import DatePicker from "@/components/date-picker";
import { toast } from "@/components/toast";
import { startNavProgress } from "@/components/nav-progress";
import { caretToEnd, typeaheadChar, useClientSearch } from "@/components/use-client-search";
import { NewClientModal } from "../../mijozlar/add-client-button";

interface ClientOpt {
  id: string;
  name: string;
  phone: string | null;
  companyName?: string | null;
}

interface CategoryOpt {
  id: string;
  name: string;
}

interface AccountOpt {
  id: string;
  name: string;
  currency: string;
}

interface DriverOpt {
  id: string;
  name: string;
  phone: string | null;
  carNumber: string | null;
}

interface CatalogOpt {
  id: string;
  name: string;
  sku: string;
  basePrice: number | null;
  basePriceCurrency: string;
  unitType: string;
  categoryId: string | null;
  priceLines?: PriceLine[];
}

function newKey(): string {
  try {
    return crypto.randomUUID().replace(/-/g, "");
  } catch {
    return Math.random().toString(36).slice(2) + Date.now().toString(36) + Math.random().toString(36).slice(2);
  }
}

const ALL_CATEGORY = "__all__";
const UNCATEGORIZED = "__uncategorized__";

// Qo'shimcha xarajat turlari — hozircha faqat "Logistika" tanlansa
// haydovchi/manzil maydonlari ochiladi, qolganlari keyinroq funksional
// bo'ladi (hozircha shunchaki nom sifatida saqlanadi).
const EXPENSE_TYPES = EXPENSE_TYPE_NAMES;

interface ExtraExpense {
  id: string;
  /** Serverdagi qator (tahrirda): Moliyaga yozilgan bo'lsa bog'liqligi saqlanadi */
  serverId?: string;
  expenseType: string;
  amountText: string;
  /** Kim to'laydi: mijoz zimmasiga yoki kompaniya hisobiga */
  paidBy: ExpensePayer;
  /** Kompaniya hisobida: kimga to'lanadi (haydovchi, gruzchik, usta) */
  paidToName: string;
  /** Moliyaga yozilgan - o'zgartirib/o'chirib bo'lmaydi */
  booked?: boolean;
}

interface Line {
  catalogProductId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  recipeId?: string;
}

interface RecipeOpt {
  id: string;
  variantName: string;
}

/** Tahrirlash rejimi: mavjud buyurtma qiymatlari bilan to'ldiriladi */
export interface EditInit {
  orderId: string;
  orderNumber: string;
  clientId: string;
  sellerId: string;
  type: "RETAIL" | "WHOLESALE" | "MANUFACTURING" | "POS";
  priority: "NORMAL" | "HIGH" | "VIP" | "URGENT_1D" | "URGENT_3D" | "URGENT_7D";
  currency: "UZS" | "USD";
  exchangeRate: number;
  taxText: string;
  discountMode: "PERCENT" | "AMOUNT";
  discountText: string;
  note: string;
  lines: { catalogProductId: string; productName: string; quantity: number; unitPrice: number; recipeId?: string }[];
  extras: {
    id: string;
    expenseType: string;
    amountText: string;
    paidBy: ExpensePayer;
    paidToName: string;
    booked: boolean;
  }[];
  /** Ombor allaqachon tegilgan - mahsulotlarni o'zgartirib bo'lmaydi */
  stockLocked: boolean;
  /** To'lov olingan - mijozni almashtirib bo'lmaydi */
  hasPayments: boolean;
  paidAmount: number;
  /** Oldingi tahrirdan qolgan avans (ortiqcha to'lov) */
  overpaidAmount: number;
  /** Moliya ruxsati bor: ortiqcha to'lovni mijozga qaytara oladi */
  canRefund: boolean;
}

interface Props {
  edit?: EditInit;
  /** Mahsulot -> omborda qoldiq (chakana/ulgurji uchun ogohlantirish) */
  stock?: Record<string, number>;
  sellers?: { id: string; name: string }[];
  defaultSellerId?: string;
  initialClientId?: string;
  clients: ClientOpt[];
  catalog: CatalogOpt[];
  categories: CategoryOpt[];
  recipesByProduct: Record<string, RecipeOpt[]>;
  defaultExchangeRate: number;
  accounts: AccountOpt[];
  drivers: DriverOpt[];
}

type Mode = "PERCENT" | "AMOUNT";

export default function NewOrderForm({
  edit,
  stock = {},
  sellers = [],
  defaultSellerId = "",
  initialClientId = "",
  clients: initialClients,
  catalog,
  categories,
  recipesByProduct,
  defaultExchangeRate,
  accounts,
  drivers: initialDrivers,
}: Props) {
  const router = useRouter();
  const [clients, setClients] = useState(initialClients);
  const [clientId, setClientId] = useState(edit?.clientId ?? initialClientId);
  const [sellerId, setSellerId] = useState(edit?.sellerId ?? defaultSellerId);
  const [clientPanelOpen, setClientPanelOpen] = useState(false);
  const [clientQuery, setClientQuery] = useState("");
  const [clientVisibleCount, setClientVisibleCount] = useState(10);

  // Mahsulot tanlagich — buyurtma ochilganda darhol ko'rinib turmasin,
  // "+ Mahsulot qo'shish" bosilgandagina ochilsin.
  const [productPickerOpen, setProductPickerOpen] = useState(!edit?.stockLocked && !(edit && edit.lines.length > 0));
  const productSearchRef = useRef<HTMLInputElement>(null);
  // Hozir mahsulot qidirgich qo'lda ochilganmi (shunda qidiruvga fokus beriladi)
  const pickerFocusRef = useRef(false);
  const [productQuery, setProductQuery] = useState("");
  const [productCategory, setProductCategory] = useState<string>(ALL_CATEGORY);
  const [type, setType] = useState<"RETAIL" | "WHOLESALE" | "MANUFACTURING" | "POS">(edit?.type ?? "RETAIL");
  const [priority, setPriority] = useState<
    "NORMAL" | "HIGH" | "VIP" | "URGENT_1D" | "URGENT_3D" | "URGENT_7D"
  >(edit?.priority ?? "NORMAL");
  const [currency, setCurrency] = useState<"UZS" | "USD">(edit?.currency ?? "UZS");
  const [exchangeRate, setExchangeRate] = useState(edit?.exchangeRate ?? defaultExchangeRate);

  const [taxMode, setTaxMode] = useState<Mode>("PERCENT");
  const [taxText, setTaxText] = useState(edit?.taxText ?? "");
  const taxValue = Number(taxText) || 0;

  const [discountMode, setDiscountMode] = useState<Mode>(edit?.discountMode ?? "PERCENT");
  const [discountText, setDiscountText] = useState(edit?.discountText ?? "");
  const discountValue = Number(discountText) || 0;

  // To'lov usuli — To'liq to'lov/Zaklad hozirning o'zida hisobga pul
  // tushiradi (backendda Payment yaratiladi); Qarz bo'lsa hech narsa
  // olinmaydi, butun summa qarz sifatida qoladi.
  const [paymentType, setPaymentType] = useState<"FULL" | "PARTIAL" | "DEFERRED">(
    "DEFERRED"
  );
  const [depositText, setDepositText] = useState("");
  const [paymentAccountId, setPaymentAccountId] = useState("");

  const [note, setNote] = useState(edit?.note ?? "");
  const [lines, setLines] = useState<Line[]>(edit?.lines ?? []);
  const [error, setError] = useState<string | null>(null);
  // Qaysi maydon xato: qizil chegara va maydon ostida matn
  const [fieldErr, setFieldErr] = useState<{ field: string; message: string } | null>(null);
  const [loading, setLoading] = useState(false);
  // Ikki marta yuborishdan himoya: muvaffaqiyatda sahifa almashguncha tugma band turadi
  const submitting = useRef(false);
  // Bitta urinish - bitta kalit: tarmoq uzilib qayta yuborilsa server ikkinchi buyurtma yaratmaydi
  const idemKey = useRef<string>("");
  const dirtyRef = useRef(false);

  // Qo'shimcha xarajatlar — "Logistika" turi tanlansa, shu qatorning
  // o'zida haydovchi/manzil tanlash ochiladi (buyurtma yaratilayotgan
  // paytdayoq, keyin alohida qo'shish shart emas).
  const [extraExpenses, setExtraExpenses] = useState<ExtraExpense[]>(
    () =>
      (edit?.extras ?? []).map((e) => ({
        id: `e-${e.id}`,
        serverId: e.id,
        expenseType: e.expenseType,
        amountText: e.amountText,
        paidBy: e.paidBy,
        paidToName: e.paidToName,
        booked: e.booked,
      }))
  );
  const [driversList, setDriversList] = useState(initialDrivers);
  const [driverId, setDriverId] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [receiverName, setReceiverName] = useState("");
  const [receiverPhone, setReceiverPhone] = useState("");
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState("");
  const selectedDriver = driversList.find((d) => d.id === driverId);
  const logisticsExpense = extraExpenses.find((e) => e.expenseType === "Logistika");

  function addExpenseRow() {
    setExtraExpenses((prev) => [
      ...prev,
      { id: `${Date.now()}-${Math.random()}`, expenseType: "", amountText: "", paidBy: "CLIENT", paidToName: "" },
    ]);
  }
  function updateExpenseRow(id: string, patch: Partial<ExtraExpense>) {
    setExtraExpenses((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  }
  function removeExpenseRow(id: string) {
    setExtraExpenses((prev) => prev.filter((e) => e.id !== id));
  }

  // Yangi mijoz oynasi
  const [addingClient, setAddingClient] = useState(false);

  const subtotal = lines.reduce((s, l) => s + l.quantity * l.unitPrice, 0);
  // Chegirma hech qachon mahsulotlar summasidan katta bo'lmasin — aks holda
  // "Jami" manfiy chiqib, aslida bizga qarzdor mijozga biz qarzdor bo'lib
  // qolamiz (masalan xato qo'shimcha nol bosilsa: 100 000 o'rniga 1 000 000).
  const rawDiscountAmount =
    discountMode === "PERCENT" ? (subtotal * discountValue) / 100 : discountValue;
  const discountExceedsSubtotal = subtotal > 0 && rawDiscountAmount > subtotal;
  const discountAmount = Math.min(rawDiscountAmount, subtotal);
  const afterDiscount = subtotal - discountAmount;
  const taxAmount = taxMode === "PERCENT" ? (afterDiscount * taxValue) / 100 : taxValue;
  const grand = afterDiscount + taxAmount;

  const extraExpensesTotal = extraExpenses.reduce(
    (s, e) => s + (Number(e.amountText) || 0),
    0
  );

  const availableAccounts = accounts.filter((a) => a.currency === currency);
  const depositValue = Math.min(Number(depositText) || 0, grand);
  const paidNow = paymentType === "FULL" ? grand : paymentType === "PARTIAL" ? depositValue : 0;
  const remainingDebt = Math.max(0, grand - paidNow);

  // Sotuvda (chakana, ulgurji) omborda bor miqdordan ko'p kiritib bo'lmaydi.
  // Ishlab chiqarish buyurtmasi mahsulotni o'zi tayyorlaydi - cheklanmaydi.
  const limitsStock = type !== "MANUFACTURING";
  function capToStock(productId: string, name: string, qty: number): number {
    if (!limitsStock) return qty;
    const max = Math.max(0, stock[productId] ?? 0);
    if (qty > max) {
      toast.error(max > 0 ? `${name}: omborda faqat ${formatQty(max)} bor` : `${name}: omborda qolmagan`);
      return max;
    }
    return qty;
  }

  function updateLine(i: number, patch: Partial<Line>) {
    if (patch.quantity != null && lines[i]) {
      patch = { ...patch, quantity: capToStock(lines[i].catalogProductId, lines[i].productName, patch.quantity) };
      if (!(patch.quantity! > 0)) return;
    }
    setLines((prev) => prev.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  }

  function removeLine(i: number) {
    setLines((prev) => prev.filter((_, idx) => idx !== i));
  }

  const selectedClient = clients.find((c) => c.id === clientId);
  const { matches: clientMatches, searching: clientSearching } = useClientSearch(clients, clientQuery, 30);
  function pickClient(c: ClientOpt) {
    // Serverdan topilgan (sahifadagi ro'yxatda yo'q) mijoz ham tanlangan bo'lib ko'rinsin
    setClients((prev) => (prev.some((x) => x.id === c.id) ? prev : [c, ...prev]));
    setClientId(c.id);
  }
  const visibleClientMatches = clientMatches.slice(0, clientVisibleCount);

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of catalog) {
      const key = p.categoryId ?? UNCATEGORIZED;
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [catalog]);

  const productVisible = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    return catalog.filter((p) => {
      if (productCategory !== ALL_CATEGORY) {
        const key = p.categoryId ?? UNCATEGORIZED;
        if (key !== productCategory) return false;
      }
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q);
    });
  }, [catalog, productQuery, productCategory]);

  function getQty(productId: string): number {
    return lines.find((l) => l.catalogProductId === productId)?.quantity ?? 0;
  }

  // Katalogdagi narxlar hozircha faqat UZS'da — buyurtma valyutasi USD
  // bo'lsa, narxni xom raqam sifatida emas, joriy kursga qarab UZS<->USD
  // o'girib qo'yamiz (aks holda 155 000 so'mlik mahsulot $155 000 bo'lib
  // qolardi).
  function convertAmount(
    amount: number,
    from: string,
    to: string,
    rate: number
  ): number {
    if (from === to) return amount;
    // 2 xonagacha yaxlitlanadi — aks holda bo'linishdan uzun kasr son chiqib
    // (masalan 15.983606557...), number input'ning standart step="1"
    // tekshiruvi buni "noto'g'ri qiymat" deb rad etardi.
    if (from === "UZS" && to === "USD")
      return rate > 0 ? Math.round((amount / rate) * 100) / 100 : amount;
    if (from === "USD" && to === "UZS") return Math.round(amount * rate);
    return amount;
  }

  function setProductQty(product: CatalogOpt, qty: number) {
    qty = capToStock(product.id, product.name, qty);
    setLines((prev) => {
      const idx = prev.findIndex((l) => l.catalogProductId === product.id);
      if (qty <= 0) {
        if (idx === -1) return prev;
        return prev.filter((_, i) => i !== idx);
      }
      if (idx !== -1) {
        return prev.map((l, i) => (i === idx ? { ...l, quantity: qty } : l));
      }
      const recipes = recipesByProduct[product.id] ?? [];
      return [
        ...prev,
        {
          catalogProductId: product.id,
          productName: product.name,
          quantity: qty,
          unitPrice: convertAmount(
            product.basePrice ?? 0,
            product.basePriceCurrency,
            currency,
            exchangeRate
          ),
          // Faqat bitta variant bo'lsa — aniq, avtomatik tanlanadi. Bir
          // nechtasi bo'lsa — foydalanuvchi o'zi tanlashi kerak (pastda).
          recipeId: recipes.length === 1 ? recipes[0].id : undefined,
        },
      ];
    });
  }

  function incrementProduct(product: CatalogOpt) {
    setProductQty(product, getQty(product.id) + 1);
  }

  // Sahifadan chiqib ketishdan oldin ogohlantirish (kiritilgan buyurtma yo'qolmasin)
  useEffect(() => {
    dirtyRef.current = !edit && (lines.length > 0 || note.trim() !== "");
  }, [edit, lines.length, note]);
  useEffect(() => {
    const onBeforeUnload = (ev: BeforeUnloadEvent) => {
      if (!dirtyRef.current || submitting.current) return;
      ev.preventDefault();
      ev.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  // Xato: maydonni belgilab, ko'zga ko'rinadigan joyga o'tkazadi
  function fail(field: string, message: string) {
    setError(message);
    setFieldErr({ field, message });
    requestAnimationFrame(() => {
      const el = document.getElementById(`f-${field}`);
      if (!el) return;
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      const focusable = el.matches("input,textarea,button") ? el : el.querySelector<HTMLElement>("input,textarea,button");
      focusable?.focus({ preventScroll: true });
    });
  }
  const errOf = (field: string) => (fieldErr?.field === field ? fieldErr.message : null);

  // Qidiruv/miqdor maydonida Enter butun buyurtmani yubormasin
  // (portal ichidagi oynalar DOMda bu formdan tashqarida - ularga tegmaymiz)
  function onFormKeyDown(e: KeyboardEvent<HTMLFormElement>) {
    if (e.key !== "Enter" || e.defaultPrevented) return;
    const t = e.target as HTMLElement;
    if (!e.currentTarget.contains(t) || t.tagName !== "INPUT") return;
    const type = (t as HTMLInputElement).type;
    if (["checkbox", "radio", "button", "submit", "reset"].includes(type)) return;
    e.preventDefault();
  }

  // Qidiruvda Enter: birinchi (aniq SKU bo'lsa - shu) mahsulotni qo'shadi
  function onProductSearchKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const q = productQuery.trim().toLowerCase();
    if (!q) return;
    const exact = productVisible.find((p) => p.sku.toLowerCase() === q);
    const pick = exact ?? productVisible[0];
    if (!pick) return;
    incrementProduct(pick);
    toast.info(`${pick.name} qo'shildi`);
    if (exact) setProductQuery("");
    else e.currentTarget.select();
  }

  /** Tahrirdan keyin jami to'langandan kam bo'lib qolsa: ortiqcha to'lov summasi (aks holda 0) */
  const overpayExcess = edit
    ? (() => {
        const pool = edit.paidAmount + edit.overpaidAmount;
        const ex = Math.round((pool - grand) * 100) / 100;
        return ex > 0.009 && Math.abs(ex - edit.overpaidAmount) > 0.009 ? ex : 0;
      })()
    : 0;
  const [overpayOpen, setOverpayOpen] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    // Portal ichidagi oyna (Yangi mijoz, Yangi haydovchi) submit'i bu formni yubormasin
    if (e.target !== e.currentTarget) return;
    if (submitting.current) return;
    setError(null);
    setFieldErr(null);
    const bad = extraExpenses.find((x) => x.expenseType && Number(x.amountText) > 0 && x.paidBy === "COMPANY" && !x.paidToName.trim());
    if (bad) {
      fail(`extra-${bad.id}`, `"${bad.expenseType}": kompaniya hisobidan to'lansa, kimga to'langanini yozing`);
      return;
    }
    if (!clientId) { fail("client", "Mijozni tanlang"); return; }
    if (lines.length === 0) { fail("lines", "Kamida bitta mahsulot qo'shing"); return; }
    const missingRecipe = lines.find(
      (l) => (recipesByProduct[l.catalogProductId]?.length ?? 0) > 1 && !l.recipeId
    );
    if (missingRecipe) {
      fail(`recipe-${missingRecipe.catalogProductId}`, `"${missingRecipe.productName}" uchun retsept variantini tanlang`);
      return;
    }
    if (!edit && paymentType !== "DEFERRED" && !paymentAccountId) {
      fail("account", "To'lov qabul qilinadigan hisobni tanlang");
      return;
    }
    if (!edit && paymentType === "PARTIAL" && depositValue <= 0) {
      fail("deposit", "Boshlang'ich to'lov summasini kiriting");
      return;
    }
    // Ortiqcha to'lov jim qabul qilinmaydi: foydalanuvchi qaytarish yoki avans qoldirishni tanlaydi
    if (edit && overpayExcess > 0) {
      setOverpayOpen(true);
      return;
    }
    await save();
  }

  async function save(overpayment?: "REFUND" | "ADVANCE") {
    if (submitting.current) return;
    submitting.current = true;
    setLoading(true);
    if (!idemKey.current) idemKey.current = newKey();
    let navigating = false;
    try {
      if (edit) {
        const res = await fetch(`/api/orders/${edit.orderId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            clientId,
            priority,
            sellerEmployeeId: sellerId || undefined,
            taxRate: taxMode === "PERCENT" ? taxValue : 0,
            taxAmount: taxMode === "AMOUNT" ? taxValue : 0,
            discountPercent: discountMode === "PERCENT" ? discountValue : 0,
            discountAmount: discountMode === "AMOUNT" ? discountValue : 0,
            note,
            ...(edit.stockLocked ? {} : { items: lines }),
            additionalItems: extraExpenses
              .filter((e) => e.expenseType && Number(e.amountText) > 0)
              .map((e) => ({
                id: e.serverId,
                name: e.expenseType,
                amount: Number(e.amountText),
                paidBy: e.paidBy,
                paidToName: e.paidBy === "COMPANY" ? e.paidToName.trim() : undefined,
              })),
            ...(overpayment ? { overpayment } : {}),
          }),
        });
        const data = await res.json().catch(() => null);
        if (!data?.ok) { setError(data?.error?.message ?? "Saqlab bo'lmadi"); return; }
        toast.success("O'zgarishlar saqlandi");
        navigating = true;
        startNavProgress();
        router.push(`/buyurtmalar/${edit.orderId}`);
        router.refresh();
        return;
      }
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idempotencyKey: idemKey.current,
          clientId,
          type,
          priority,
          orderCurrency: currency,
          exchangeRate: currency === "UZS" ? null : exchangeRate,
          taxRate: taxMode === "PERCENT" ? taxValue : 0,
          taxAmount: taxMode === "AMOUNT" ? taxValue : 0,
          discountPercent: discountMode === "PERCENT" ? discountValue : 0,
          discountAmount: discountMode === "AMOUNT" ? discountValue : 0,
          paymentType,
          depositAmount: paymentType === "PARTIAL" ? depositValue : undefined,
          paymentAccountId: paymentType !== "DEFERRED" ? paymentAccountId : undefined,
          sellerEmployeeId: sellerId || undefined,
          note,
          items: lines,
          additionalItems: extraExpenses
            .filter((e) => e.expenseType && Number(e.amountText) > 0)
            .map((e) => ({
              name: e.expenseType,
              amount: Number(e.amountText),
              paidBy: e.paidBy,
              paidToName: e.paidBy === "COMPANY" ? e.paidToName.trim() : undefined,
            })),
          ...(logisticsExpense
            ? {
                driverName: selectedDriver?.name,
                driverPhone: selectedDriver?.phone ?? undefined,
                driverCarNumber: selectedDriver?.carNumber ?? undefined,
                deliveryAddress: deliveryAddress || undefined,
                deliveryCost: Number(logisticsExpense.amountText) || undefined,
                receiverName: receiverName || undefined,
                receiverPhone: receiverPhone || undefined,
                expectedDeliveryDate: expectedDeliveryDate || undefined,
              }
            : {}),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!data?.ok) { setError(data?.error?.message ?? "Buyurtmani saqlab bo'lmadi"); return; }
      toast.success("Buyurtma saqlandi");
      navigating = true;
      dirtyRef.current = false;
      startNavProgress();
      router.push(`/buyurtmalar/${data.data.order.id}`);
    } catch {
      setError("Aloqa uzildi. Buyurtma saqlangan bo'lishi mumkin - Buyurtmalar ro'yxatini tekshiring yoki qayta urinib ko'ring (ikkinchi buyurtma yaratilmaydi).");
    } finally {
      // Muvaffaqiyatda sahifa almashguncha tugma band turadi - ikkinchi bosish buyurtmani ikkilamasin
      if (!navigating) {
        submitting.current = false;
        setLoading(false);
      }
    }
  }

  return (
    <form onSubmit={onSubmit} onKeyDown={onFormKeyDown} className="grid grid-cols-1 lg:grid-cols-3 gap-4 pb-24 lg:pb-0">
      <div className="lg:col-span-2 space-y-4">
        <div className="panel p-5">
          <h3 className="font-bold text-ink mb-3">Umumiy ma&apos;lumot</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="md:col-span-2">
              <Label htmlFor="f-client" required className="block text-[11px] font-bold uppercase tracking-wider text-ink-soft mb-1.5">Mijoz</Label>
              <div className="flex items-start gap-2">
              <div
                className="relative flex-1 min-w-0"
                onKeyDown={(e) => {
                  if (e.key === "Escape" && clientPanelOpen) {
                    e.stopPropagation();
                    setClientPanelOpen(false);
                  }
                }}
              >
                <div
                  className={`flex items-center gap-1 rounded-xl border bg-panel hover:border-primary/50 ${
                    errOf("client") ? "border-danger" : "border-border"
                  }`}
                >
                  <button
                    id="f-client"
                    type="button"
                    aria-haspopup="listbox"
                    aria-expanded={clientPanelOpen}
                    onClick={() => setClientPanelOpen((v) => !v)}
                    onKeyDown={(e) => {
                      if (clientPanelOpen) return;
                      const ch = typeaheadChar(e);
                      if (ch || e.key === "ArrowDown") {
                        e.preventDefault();
                        setClientQuery(ch ?? "");
                        setClientVisibleCount(10);
                        setClientPanelOpen(true);
                      }
                    }}
                    className="flex-1 min-w-0 flex items-center gap-2 px-3 py-2 text-left rounded-xl"
                  >
                    <User size={15} className="text-ink-soft shrink-0" aria-hidden />
                    <span className={`flex-1 text-sm truncate ${selectedClient ? "" : "text-ink-soft"}`}>
                      {selectedClient
                        ? `${selectedClient.name}${selectedClient.companyName ? ` (${selectedClient.companyName})` : ""}${selectedClient.phone ? ` - ${selectedClient.phone}` : ""}`
                        : "Mijozni tanlang"}
                    </span>
                  </button>
                  {selectedClient && (
                    <button
                      type="button"
                      onClick={() => setClientId("")}
                      aria-label="Mijozni olib tashlash"
                      className="w-9 h-9 grid place-items-center text-ink-soft hover:text-danger shrink-0"
                    >
                      <X size={14} aria-hidden />
                    </button>
                  )}
                </div>
                {errOf("client") && <p role="alert" className="text-xs text-danger mt-1">{errOf("client")}</p>}

                {clientPanelOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-20"
                      onClick={() => setClientPanelOpen(false)}
                    />
                    <div className="absolute left-0 right-0 top-12 z-30 panel p-2">
                      <div className="relative mb-1">
                        <Search
                          size={14}
                          className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-soft"
                        />
                        <input
                          autoFocus
                          onFocus={caretToEnd}
                          value={clientQuery}
                          onChange={(e) => {
                            setClientQuery(e.target.value);
                            setClientVisibleCount(10);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              const first = clientMatches[0];
                              if (first) {
                                pickClient(first);
                                setClientPanelOpen(false);
                                setClientQuery("");
                                setClientVisibleCount(10);
                              }
                            }
                          }}
                          aria-label="Mijozni qidirish"
                          placeholder="Ism yoki telefon bo'yicha qidirish…"
                          className="w-full pl-8 pr-3 py-2 rounded-lg border border-border bg-panel text-sm"
                        />
                      </div>
                      <div className="max-h-60 overflow-y-auto overscroll-contain">
                        {visibleClientMatches.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              pickClient(c);
                              setClientPanelOpen(false);
                              setClientQuery("");
                              setClientVisibleCount(10);
                            }}
                            className="w-full text-left px-3 py-2 rounded-lg hover:bg-gray-50 text-sm"
                          >
                            <span className="font-medium">{c.name}</span>
                            {(c as ClientOpt).companyName && (
                              <span className="text-ink-soft"> ({(c as ClientOpt).companyName})</span>
                            )}
                            {c.phone && (
                              <span className="text-ink-soft"> - {c.phone}</span>
                            )}
                          </button>
                        ))}
                        {clientMatches.length === 0 && (
                          <p className="text-xs text-ink-soft text-center py-3" aria-live="polite">
                            {clientSearching ? "Qidirilmoqda..." : "Mijoz topilmadi"}
                          </p>
                        )}
                        {clientVisibleCount < clientMatches.length && (
                          <button
                            type="button"
                            onClick={() => setClientVisibleCount((c) => c + 10)}
                            className="w-full text-center px-3 py-2 rounded-lg hover:bg-gray-50 text-sm font-semibold text-primary"
                          >
                            Yana ko&apos;rsatish ({clientMatches.length - clientVisibleCount} ta qoldi)
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setClientPanelOpen(false);
                          setAddingClient(true);
                        }}
                        className="w-full flex items-center gap-1.5 px-3 py-2 mt-1 rounded-lg text-sm font-semibold text-primary hover:bg-panel-2 border-t border-border"
                      >
                        <UserPlus size={14} /> Yangi mijoz qo&apos;shish
                      </button>
                    </div>
                  </>
                )}
              </div>
              {!edit?.hasPayments && (
                <button
                  type="button"
                  onClick={() => setAddingClient(true)}
                  className="btn-soft h-[42px] px-3 shrink-0 whitespace-nowrap"
                >
                  <UserPlus size={15} aria-hidden /> Yangi mijoz
                </button>
              )}
              </div>
            </div>

            {edit?.hasPayments && (
              <p className="md:col-span-2 -mt-1 text-xs text-ink-soft">
                Bu buyurtma bo&apos;yicha to&apos;lov olingan - mijozni almashtirsangiz, server rad etadi. To&apos;lovlarni Moliyada to&apos;g&apos;rilang.
              </p>
            )}
            {sellers.length > 0 && (
              <div className="md:col-span-2">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-ink-soft mb-1.5">Sotuvchi</label>
                <Select
                  value={sellerId}
                  onChange={setSellerId}
                  options={[{ value: "", label: "Belgilanmagan" }, ...sellers.map((s) => ({ value: s.id, label: s.name }))]}
                />
              </div>
            )}
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-ink-soft mb-1.5">Buyurtma turi</label>
              <Select
                value={type}
                disabled={!!edit}
                onChange={(v) => setType(v as never)}
                options={[
                  { value: "RETAIL", label: "Chakana" },
                  { value: "WHOLESALE", label: "Ulgurji" },
                  { value: "MANUFACTURING", label: "Ishlab chiqarish" },
                ]}
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-ink-soft mb-1.5">Ustuvorlik</label>
              <Select
                value={priority}
                onChange={(v) => setPriority(v as never)}
                options={[
                  { value: "NORMAL", label: "Odatiy" },
                  { value: "HIGH", label: "Yuqori" },
                  { value: "VIP", label: "VIP" },
                  { value: "URGENT_1D", label: "1 kun ichida" },
                  { value: "URGENT_3D", label: "3 kun ichida" },
                  { value: "URGENT_7D", label: "7 kun ichida" },
                ]}
              />
            </div>
          </div>
        </div>

        <div id="f-lines" className="panel p-5">
          {edit?.stockLocked && (
            <p className="lock-note mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              Bu buyurtma uchun tovar/xomashyo ombordan allaqachon ayirilgan, shuning uchun mahsulotlarni o&apos;zgartirib bo&apos;lmaydi.
              Avval buyurtmani oldingi bosqichga qaytaring. Chegirma, QQS, izoh va mijozni o&apos;zgartirish mumkin.
            </p>
          )}
          <fieldset disabled={!!edit?.stockLocked} className={`min-w-0 border-0 p-0 m-0 ${edit?.stockLocked ? "opacity-60" : ""}`}>
          <div className="flex items-center justify-between mb-3 gap-2">
            <h3 className="font-bold text-ink">Mahsulotlar<RequiredMark /></h3>
            {lines.length > 0 && (
              <span className="text-xs font-semibold text-ink-soft">
                {lines.length} tur tanlandi
              </span>
            )}
          </div>

          {errOf("lines") && <p role="alert" className="text-xs text-danger mb-2">{errOf("lines")}</p>}
          {!productPickerOpen ? (
            <button
              type="button"
              onClick={() => {
                pickerFocusRef.current = true;
                setProductPickerOpen(true);
              }}
              className={`w-full inline-flex items-center justify-center gap-1.5 py-3 rounded-xl border text-sm font-semibold text-primary hover:bg-panel-2 ${
                errOf("lines") ? "border-danger" : "border-border"
              }`}
            >
              <Package size={16} aria-hidden /> <Plus size={14} aria-hidden /> Mahsulot qo&apos;shish
            </button>
          ) : (
          <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] border border-border rounded-xl overflow-hidden">
            <div className="border-b sm:border-b-0 sm:border-r border-border p-2 flex sm:block gap-1 sm:space-y-1 overflow-x-auto sm:overflow-x-visible sm:overflow-y-auto sm:max-h-[420px] bg-gray-50/50">
              <button
                type="button"
                onClick={() => setProductCategory(ALL_CATEGORY)}
                className={`shrink-0 sm:w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-sm font-semibold whitespace-nowrap transition ${
                  productCategory === ALL_CATEGORY
                    ? "bg-primary/10 text-primary"
                    : "text-ink-soft hover:bg-gray-100"
                }`}
              >
                <span>Barchasi</span>
                <span className="text-xs font-bold">{catalog.length}</span>
              </button>
              {categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setProductCategory(c.id)}
                  className={`shrink-0 sm:w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-sm font-semibold whitespace-nowrap transition ${
                    productCategory === c.id
                      ? "bg-primary/10 text-primary"
                      : "text-ink-soft hover:bg-gray-100"
                  }`}
                >
                  <span className="truncate">{c.name}</span>
                  <span className="text-xs font-bold shrink-0">
                    {categoryCounts.get(c.id) ?? 0}
                  </span>
                </button>
              ))}
            </div>
            <div className="flex flex-col min-h-0">
              <div className="p-2 border-b border-border shrink-0">
                <div className="relative">
                  <Search
                    size={15}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft"
                  />
                  <input
                    ref={(el) => {
                      productSearchRef.current = el;
                      if (el && pickerFocusRef.current) {
                        pickerFocusRef.current = false;
                        el.focus();
                      }
                    }}
                    value={productQuery}
                    onChange={(e) => setProductQuery(e.target.value)}
                    onKeyDown={onProductSearchKey}
                    aria-label="Mahsulot qidirish"
                    placeholder="Mahsulot yoki SKU (Enter - qo'shish)…"
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-border bg-panel text-sm"
                  />
                </div>
              </div>
              <div className="overflow-y-auto max-h-[360px] p-2 space-y-1">
                {productVisible.map((p) => {
                  const qty = getQty(p.id);
                  return (
                    <div
                      key={p.id}
                      className={`flex items-center gap-2 rounded-xl transition ${
                        qty > 0 ? "bg-primary/5" : "hover:bg-gray-50"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => incrementProduct(p)}
                        className="flex-1 min-w-0 flex items-center gap-3 p-2 rounded-xl text-left"
                      >
                        <span className="w-9 h-9 rounded-lg bg-primary/10 text-primary grid place-items-center font-bold text-sm shrink-0">
                          {p.name.slice(0, 1).toUpperCase()}
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="flex items-center gap-2 min-w-0">
                            <span
                              className={`shrink-0 chip tabular-nums font-bold ${
                                (stock[p.id] ?? 0) < 10 ? "bg-danger/10 text-danger" : "bg-emerald-50 text-emerald-700"
                              }`}
                              title="Omborda qoldiq"
                            >
                              {stock[p.id] ?? 0} {p.unitType.toLowerCase()}
                            </span>
                            <span className="font-semibold text-sm truncate">{p.name}</span>
                          </span>
                          <span className="block text-xs text-ink-soft">
                            SKU {p.sku} ·{" "}
                            {formatMoney(p.basePrice ?? 0, p.basePriceCurrency)}
                          </span>
                          <PriceLines lines={p.priceLines ?? []} only={["ULGURJI", "DONA", "MINIMAL"]} className="mt-0.5" />
                        </span>
                      </button>
                      <input
                        type="number"
                        inputMode="decimal"
                        aria-label={`${p.name} miqdori`}
                        onFocus={(e) => e.currentTarget.select()}
                        min={0}
                        step={p.unitType === "DONA" ? 1 : 0.01}
                        value={qty || ""}
                        onChange={(e) => {
                          const raw = Number(e.target.value) || 0;
                          setProductQty(p, p.unitType === "DONA" ? Math.round(raw) : raw);
                        }}
                        placeholder="0"
                        className="w-16 px-2 py-1.5 rounded-lg border border-border bg-panel text-sm text-center shrink-0 mr-2"
                      />
                    </div>
                  );
                })}
                {productVisible.length === 0 && (
                  <p className="text-sm text-ink-soft text-center py-10">
                    Mahsulot topilmadi
                  </p>
                )}
              </div>
            </div>
          </div>
          )}

          {lines.length > 0 && (
            <div className="space-y-2 mt-4">
              <h4 className="text-xs font-bold text-ink-soft uppercase tracking-wide">
                Tanlangan mahsulotlar
              </h4>
              {lines.map((l, i) => {
                const recipeOptions = recipesByProduct[l.catalogProductId] ?? [];
                const needsRecipeChoice = recipeOptions.length > 1;
                const isCountable =
                  catalog.find((c) => c.id === l.catalogProductId)?.unitType === "DONA";
                return (
                <div key={l.catalogProductId} className="rounded-xl bg-gray-50 p-3 space-y-2">
                <div
                  className="grid grid-cols-[1fr_auto] sm:grid-cols-12 gap-2 items-center"
                >
                  <div className="sm:col-span-4 text-sm font-semibold min-w-0">
                    {l.productName}
                    <span
                      className={`block text-[11px] font-normal tabular-nums ${
                        (stock[l.catalogProductId] ?? 0) < 10 || (limitsStock && l.quantity > (stock[l.catalogProductId] ?? 0))
                          ? "text-danger"
                          : "text-ink-soft"
                      }`}
                    >
                      Omborda: {formatQty(stock[l.catalogProductId] ?? 0)}
                      {limitsStock && l.quantity > (stock[l.catalogProductId] ?? 0) ? " - yetmaydi, kamaytiring" : ""}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeLine(i)}
                    aria-label={`${l.productName} qatorini o'chirish`}
                    className="sm:order-last sm:col-span-1 w-9 h-9 grid place-items-center rounded-lg hover:bg-panel text-danger justify-self-end"
                  >
                    <Trash2 size={15} aria-hidden />
                  </button>
                  <div className="col-span-2 sm:col-span-3 flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        updateLine(i, {
                          quantity: Math.max(1, (l.quantity ?? 1) - 1),
                        })
                      }
                      aria-label="Kamaytirish"
                      className="w-8 h-8 shrink-0 rounded-lg bg-panel border border-border grid place-items-center"
                    >
                      <Minus size={12} aria-hidden />
                    </button>
                    <input
                      type="number" inputMode="decimal" aria-label="Miqdor" onFocus={(e) => e.currentTarget.select()}
                      min={isCountable ? 1 : 0.01}
                      step={isCountable ? 1 : 0.01}
                      value={l.quantity}
                      onChange={(e) => {
                        const raw = Number(e.target.value);
                        updateLine(i, { quantity: isCountable ? Math.round(raw) : raw });
                      }}
                      className="w-full min-w-0 px-2 py-1.5 rounded-lg border border-border bg-panel text-sm text-center tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateLine(i, { quantity: (l.quantity ?? 0) + 1 })
                      }
                      aria-label="Ko'paytirish"
                      className="w-8 h-8 shrink-0 rounded-lg bg-panel border border-border grid place-items-center"
                    >
                      <Plus size={12} aria-hidden />
                    </button>
                  </div>
                  <div className="col-span-2 sm:col-span-3 flex items-center gap-2 sm:block">
                    <MoneyInput
                      value={l.unitPrice ? String(l.unitPrice) : ""}
                      onChange={(v) => updateLine(i, { unitPrice: Number(v) || 0 })}
                      currency={currency}
                      ariaLabel="Narx"
                      placeholder="narx"
                      className="w-full min-w-0 px-2 py-1.5 rounded-lg border border-border bg-panel text-sm text-right"
                    />
                    <span className="sm:hidden shrink-0 text-right text-sm font-semibold tabular-nums">
                      <AnimatedNumber value={l.quantity * l.unitPrice} kind="money" currency={currency} />
                    </span>
                  </div>
                  <div className="hidden sm:block sm:col-span-1 text-right text-sm font-semibold tabular-nums">
                    <AnimatedNumber value={l.quantity * l.unitPrice} kind="money" currency={currency} />
                  </div>
                </div>
                {(() => {
                  const prod = catalog.find((c) => c.id === l.catalogProductId);
                  const m = prod?.priceLines?.find((x) => x.key === "MINIMAL");
                  const chk = checkMinimum(l.unitPrice, currency, m ? { price: m.price, currency: m.currency } : null, exchangeRate);
                  return (
                    <>
                      {prod && <PriceLines lines={prod.priceLines ?? []} only={["ULGURJI", "DONA", "MINIMAL"]} />}
                      {chk.below && chk.min != null && l.unitPrice > 0 && (
                        <p role="alert" className="text-xs font-semibold text-danger bg-danger/10 rounded-lg px-2 py-1" data-testid="min-price-warning">
                          Minimal narxdan past: {formatMoney(chk.min, currency)}. Rahbar ruxsat bergandagina saqlanadi.
                        </p>
                      )}
                    </>
                  );
                })()}
                {needsRecipeChoice && (
                  <div id={`f-recipe-${l.catalogProductId}`} className="flex items-center gap-2">
                    <label className="text-xs font-medium text-ink-soft shrink-0">
                      Retsept varianti *
                    </label>
                    <div className="flex-1">
                      <Select
                        value={l.recipeId ?? ""}
                        onChange={(v) => updateLine(i, { recipeId: v || undefined })}
                        error={!l.recipeId}
                        placeholder="Tanlang"
                        options={recipeOptions.map((r) => ({
                          value: r.id,
                          label: r.variantName,
                        }))}
                      />
                    </div>
                    {!l.recipeId && (
                      <span className="text-xs text-danger shrink-0">
                        Tanlanmagan
                      </span>
                    )}
                  </div>
                )}
                </div>
                );
              })}
            </div>
          )}
          </fieldset>
        </div>

        <div className="panel p-5">
          <h3 className="font-bold text-ink mb-4">Narx va to&apos;lov</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-4">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-ink-soft mb-1.5">Valyuta</label>
              <Select
                value={currency}
                disabled={!!edit}
                onChange={(v) => {
                  const nextCurrency = v as "UZS" | "USD";
                  if (nextCurrency !== currency) {
                    // Valyuta almashtirilganda tanlangan mahsulotlarning
                    // narxi ham joriy kursga qarab qayta hisoblanadi —
                    // aks holda summalar bir zumda noto'g'ri bo'lib qoladi.
                    setLines((prev) =>
                      prev.map((l) => ({
                        ...l,
                        unitPrice: convertAmount(l.unitPrice, currency, nextCurrency, exchangeRate),
                      }))
                    );
                  }
                  setCurrency(nextCurrency);
                  setPaymentAccountId("");
                }}
                options={[
                  { value: "UZS", label: "so'm (UZS)" },
                  { value: "USD", label: "dollar (USD)" },
                ]}
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-ink-soft mb-1.5">QQS</label>
              <div className="flex gap-1">
                <MoneyInput
                  value={taxText}
                  onChange={setTaxText}
                  placeholder="0"
                  className="flex-1 px-3 py-2 rounded-l-xl border border-border bg-panel"
                />
                <button
                  type="button"
                  onClick={() => setTaxMode(taxMode === "PERCENT" ? "AMOUNT" : "PERCENT")}
                  className="px-4 py-2 rounded-r-xl border border-l-0 border-border bg-gray-50 hover:bg-gray-100 font-bold text-sm"
                >
                  {taxMode === "PERCENT" ? "%" : currency}
                </button>
              </div>
            </div>
            {currency !== "UZS" && (
              <div className="md:col-span-2">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-ink-soft mb-1.5">
                  Valyuta kursi (saqlanadi) - 1 {currency} = ? UZS
                </label>
                <MoneyInput
                  value={exchangeRate ? String(exchangeRate) : ""}
                  onChange={(v) => setExchangeRate(Number(v) || 0)}
                  ariaLabel="Valyuta kursi"
                  className="w-full px-3 py-2 rounded-xl border border-border bg-panel"
                />
                <p className="text-xs text-ink-soft mt-1">
                  Sozlamalardagi kurs: {formatMoney(defaultExchangeRate, "UZS")}.
                  Bu buyurtmada saqlab qolinadi.
                </p>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-border bg-gray-50/60 p-4 mb-4">
            <div className="flex items-center gap-2 mb-3">
              <Tag size={14} className="text-ink-soft" />
              <span className="text-xs font-bold text-ink-soft uppercase tracking-wide">
                Chegirma
              </span>
            </div>
            <div className="flex gap-2 mb-3">
              <div className="flex rounded-xl border border-border overflow-hidden shrink-0">
                <button
                  type="button"
                  onClick={() => setDiscountMode("PERCENT")}
                  className={`px-4 py-2 text-sm font-bold ${
                    discountMode === "PERCENT"
                      ? "bg-primary text-white"
                      : "bg-panel text-ink-soft hover:bg-gray-50"
                  }`}
                >
                  %
                </button>
                <button
                  type="button"
                  onClick={() => setDiscountMode("AMOUNT")}
                  className={`px-4 py-2 text-sm font-bold border-l border-border ${
                    discountMode === "AMOUNT"
                      ? "bg-primary text-white"
                      : "bg-panel text-ink-soft hover:bg-gray-50"
                  }`}
                >
                  {currency}
                </button>
              </div>
              <MoneyInput
                value={discountText}
                onChange={setDiscountText}
                placeholder="0"
                className={`flex-1 px-3 py-2 rounded-xl border bg-panel ${
                  discountExceedsSubtotal ? "border-danger" : "border-border"
                }`}
              />
              {discountExceedsSubtotal && (
                <p className="text-xs text-danger mt-1">
                  Chegirma mahsulotlar summasidan ({formatMoney(subtotal, currency)}) katta
                  bo&apos;lolmaydi - shu summagacha cheklandi.
                </p>
              )}
            </div>
            {discountMode === "PERCENT" && (
              <div className="grid grid-cols-4 gap-2">
                {[5, 10, 15, 20].map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setDiscountText(String(p))}
                    className={`py-2 rounded-xl border text-sm font-bold transition ${
                      discountValue === p
                        ? "border-primary bg-primary/5 text-primary"
                        : "border-border hover:bg-gray-50"
                    }`}
                  >
                    {p}%
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-border bg-gray-50/60 p-4 mb-4">
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-bold text-ink-soft uppercase tracking-wide">
                Qo&apos;shimcha xarajatlar
              </span>
              <button
                type="button"
                onClick={addExpenseRow}
                className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline"
              >
                <Plus size={14} /> Qo&apos;shish
              </button>
            </div>
            <p className="text-xs text-ink-soft mb-3">
              Xarajat buyurtma jamiga qo&apos;shilmaydi. &laquo;Kompaniya hisobiga&raquo; tanlansa va kimga
              to&apos;langani yozilsa, buyurtma sahifasida bir bosishda Moliyaga chiqim bo&apos;lib yoziladi.
            </p>
            {extraExpenses.length > 0 && (
              <div className="space-y-3">
                {extraExpenses.map((exp) => (
                  <div key={exp.id}>
                    <div className="flex gap-2">
                      <div className="flex-1">
                        <Select
                          value={exp.expenseType}
                          disabled={exp.booked}
                          onChange={(v) => updateExpenseRow(exp.id, { expenseType: v })}
                          placeholder="Tur tanlang..."
                          options={EXPENSE_TYPES.map((t) => ({ value: t, label: t }))}
                        />
                      </div>
                      <MoneyInput
                        disabled={exp.booked}
                        placeholder="0"
                        ariaLabel="Xarajat summasi"
                        currency={currency}
                        value={exp.amountText}
                        onChange={(v) => updateExpenseRow(exp.id, { amountText: v })}
                        className="w-32 px-3 py-2 rounded-xl border border-border bg-panel text-sm text-right"
                      />
                      <span className="px-2 py-2 text-sm font-semibold text-ink-soft shrink-0">
                        {currency}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeExpenseRow(exp.id)}
                        disabled={exp.booked}
                        title={exp.booked ? "Moliyaga yozilgan - olib tashlab bo'lmaydi" : undefined}
                        aria-label="Xarajatni olib tashlash"
                        className="w-9 h-9 grid place-items-center text-ink-soft hover:text-danger shrink-0"
                      >
                        <X size={16} aria-hidden />
                      </button>
                    </div>

                    <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <Select
                        value={exp.paidBy}
                        disabled={exp.booked}
                        onChange={(v) => updateExpenseRow(exp.id, { paidBy: v as ExpensePayer })}
                        options={(["CLIENT", "COMPANY"] as ExpensePayer[]).map((k) => ({ value: k, label: payerLabel[k] }))}
                      />
                      {exp.paidBy === "COMPANY" && (
                        <div>
                          <input
                            value={exp.paidToName}
                            disabled={exp.booked}
                            onChange={(e) => updateExpenseRow(exp.id, { paidToName: e.target.value })}
                            list="b2-paid-to"
                            aria-label="Kimga to'lanadi"
                            aria-invalid={!!errOf(`extra-${exp.id}`)}
                            placeholder="Kimga to'lanadi (ism) *"
                            className="w-full px-3 py-2 rounded-xl border border-border bg-panel text-sm"
                          />
                        </div>
                      )}
                    </div>
                    {exp.booked && (
                      <p className="mt-1 text-xs text-success">Moliyaga yozilgan - o&apos;zgartirib bo&apos;lmaydi.</p>
                    )}
                    {errOf(`extra-${exp.id}`) && (
                      <p role="alert" className="text-xs text-danger mt-1">{errOf(`extra-${exp.id}`)}</p>
                    )}

                    {exp.expenseType === "Logistika" && (
                      <div className="mt-2 p-3 rounded-xl bg-panel border border-border space-y-2 text-sm">
                        <div>
                          <label className="block text-[11px] font-bold uppercase tracking-wider text-ink-soft mb-1">Manzil</label>
                          <input
                            value={deliveryAddress}
                            onChange={(e) => setDeliveryAddress(e.target.value)}
                            placeholder="Google Maps havolasi yoki taxminiy manzil (tuman, mahalla...)"
                            className="w-full px-3 py-2 rounded-xl border border-border bg-panel"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold uppercase tracking-wider text-ink-soft mb-1">Haydovchi</label>
                          <Select
                            value={driverId}
                            onChange={setDriverId}
                            placeholder="Tanlang"
                            options={driversList.map((d) => ({
                              value: d.id,
                              label: d.name + (d.phone ? ` (${d.phone})` : ""),
                            }))}
                          />
                          {selectedDriver && (selectedDriver.phone || selectedDriver.carNumber) && (
                            <div className="mt-2 flex items-center gap-2 flex-wrap">
                              {selectedDriver.phone && (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-primary/5 border border-primary/15 text-xs font-medium text-ink">
                                  <Phone size={12} className="text-primary" /> {selectedDriver.phone}
                                </span>
                              )}
                              {selectedDriver.carNumber && (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gray-50 border border-border text-xs font-medium text-ink">
                                  <Car size={12} className="text-ink-soft" /> {selectedDriver.carNumber}
                                </span>
                              )}
                            </div>
                          )}
                          <div className="mt-1.5">
                            <AddCounterpartyButton
                              defaultType="EMPLOYEE"
                              lockType
                              variant="link"
                              label="Yangi haydovchi"
                              title="Yangi haydovchi"
                              defaultPosition="Haydovchi"
                              onCreated={(party) => {
                                const nd: DriverOpt = {
                                  id: party.id,
                                  name: party.name,
                                  phone: party.phone,
                                  carNumber: party.carNumber,
                                };
                                setDriversList((prev) => [nd, ...prev]);
                                setDriverId(nd.id);
                              }}
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold uppercase tracking-wider text-ink-soft mb-1">
                            Rejalashtirilgan sana
                          </label>
                          <DatePicker
                            value={expectedDeliveryDate}
                            onChange={setExpectedDeliveryDate}
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] font-bold uppercase tracking-wider text-ink-soft mb-1">
                              Qabul qiluvchi
                            </label>
                            <input
                              value={receiverName}
                              onChange={(e) => setReceiverName(e.target.value)}
                              className="w-full px-3 py-2 rounded-xl border border-border bg-panel"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold uppercase tracking-wider text-ink-soft mb-1">Telefon</label>
                            <PhoneInput
                              value={receiverPhone}
                              onChange={setReceiverPhone}
                              className="w-full px-3 py-2 rounded-xl border border-border bg-panel"
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {edit ? (
              <p className="md:col-span-2 text-xs text-ink-soft rounded-xl bg-gray-50 p-3">
                To&apos;lov usuli va summalar tahrirlanmaydi: to&apos;langan {formatMoney(edit.paidAmount, currency)}. Yangi to&apos;lovni
                buyurtma sahifasidagi &laquo;To&apos;lov qabul qilish&raquo; tugmasi bilan kiriting.
              </p>
            ) : (
              <>
            <div className="md:col-span-2">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-ink-soft mb-1.5">To&apos;lov usuli</label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setPaymentType("FULL")}
                  className={`p-3 rounded-xl border text-left transition ${
                    paymentType === "FULL"
                      ? "border-primary bg-primary/5"
                      : "border-border hover:bg-gray-50"
                  }`}
                >
                  <p className="font-semibold text-sm">To&apos;liq to&apos;lov</p>
                  <p className="text-xs text-ink-soft">Bir martalik to&apos;lov</p>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentType("PARTIAL")}
                  className={`p-3 rounded-xl border text-left transition ${
                    paymentType === "PARTIAL"
                      ? "border-primary bg-primary/5"
                      : "border-border hover:bg-gray-50"
                  }`}
                >
                  <p className="font-semibold text-sm">Avans</p>
                  <p className="text-xs text-ink-soft">Qisman to&apos;lov</p>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentType("DEFERRED")}
                  className={`p-3 rounded-xl border text-left transition ${
                    paymentType === "DEFERRED"
                      ? "border-primary bg-primary/5"
                      : "border-border hover:bg-gray-50"
                  }`}
                >
                  <p className="font-semibold text-sm">Qarz</p>
                  <p className="text-xs text-ink-soft">To&apos;lov keyinroq</p>
                </button>
              </div>

              {paymentType !== "DEFERRED" && (
                <div className="mt-3 p-3 rounded-xl bg-primary/5 border border-primary/15 space-y-2">
                  <div>
                    {paymentType === "PARTIAL" && (
                      <>
                        <label className="block text-xs font-semibold text-primary uppercase mb-1">
                          Boshlang&apos;ich to&apos;lov
                        </label>
                        <MoneyInput
                          id="f-deposit"
                          placeholder="Mijoz to'lagan summa"
                          value={depositText}
                          onChange={setDepositText}
                          currency={currency}
                          className={`w-full px-3 py-2 rounded-xl border bg-panel mb-2 ${errOf("deposit") ? "border-danger" : "border-border"}`}
                        />
                        {errOf("deposit") && <p role="alert" className="text-xs text-danger -mt-1 mb-2">{errOf("deposit")}</p>}
                      </>
                    )}
                    <label className="block text-xs font-semibold text-primary uppercase mb-1">
                      To&apos;lov qabul qilingan hisob
                    </label>
                    <p className="text-xs text-ink-soft normal-case font-normal mb-1.5">
                      Pul shu kassa/bank hisobiga tushadi - Moliyada balans shuncha oshadi.
                    </p>
                    <div id="f-account">
                    <Select
                      value={paymentAccountId}
                      onChange={setPaymentAccountId}
                      error={!!errOf("account")}
                      placeholder="Hisobni tanlang"
                      options={availableAccounts.map((a) => ({
                        value: a.id,
                        label: `${a.name} (${a.currency})`,
                      }))}
                    />
                    </div>
                    {errOf("account") && <p role="alert" className="text-xs text-danger mt-1">{errOf("account")}</p>}
                    {availableAccounts.length === 0 && (
                      <p className="text-xs text-danger mt-1">
                        {currency} valyutasida faol hisob yo&apos;q - avval Sozlamalardan qo&apos;shing.
                      </p>
                    )}
                  </div>
                  {paymentType === "PARTIAL" && (
                    <div className="flex justify-between text-sm pt-1 border-t border-primary/15">
                      <span className="text-ink-soft">Qolgan qarz</span>
                      <span className="font-bold text-danger">
                        <AnimatedNumber value={remainingDebt} kind="money" currency={currency} />
                      </span>
                    </div>
                  )}
                </div>
              )}
              {paymentType === "DEFERRED" && (
                <p className="text-xs text-ink-soft mt-1.5">
                  Hech qanday to&apos;lov olinmaydi - butun summa mijoz qarzi sifatida yoziladi.
                </p>
              )}
            </div>

              </>
            )}

            <div className="md:col-span-2">
              <label htmlFor="f-note" className="block text-[11px] font-bold uppercase tracking-wider text-ink-soft mb-1.5">Izoh</label>
              <textarea
                id="f-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                className="w-full px-3 py-2 rounded-xl border border-border bg-panel"
              />
            </div>
          </div>
        </div>
      </div>

      <datalist id="b2-paid-to">
        {driversList.map((d) => (
          <option key={d.id} value={d.name} />
        ))}
      </datalist>

      {/* Ortiqcha to'lov: tahrirdan keyin jami to'langandan kam. Jim qabul qilinmaydi */}
      {edit && (
        <Modal
          open={overpayOpen}
          onClose={() => setOverpayOpen(false)}
          title="Ortiqcha to'lov"
          subtitle={edit.orderNumber}
          size="sm"
          footer={
            <>
              <button type="button" className="btn-soft" onClick={() => setOverpayOpen(false)}>
                Orqaga
              </button>
              <button
                type="button"
                className="btn-soft"
                onClick={() => {
                  setOverpayOpen(false);
                  void save("ADVANCE");
                }}
              >
                Avans qoldirish
              </button>
              {edit.canRefund && (
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => {
                    setOverpayOpen(false);
                    void save("REFUND");
                  }}
                >
                  Mijozga qaytarish
                </button>
              )}
            </>
          }
        >
          <div className="space-y-2 text-[13px]">
            <p>
              Yangi jami <b className="tabular-nums">{formatMoney(grand, currency)}</b>, mijoz esa allaqachon{" "}
              <b className="tabular-nums">{formatMoney(edit.paidAmount + edit.overpaidAmount, currency)}</b> to&apos;lagan.
              Ortiqcha: <b className="tabular-nums text-warning">{formatMoney(overpayExcess, currency)}</b>.
            </p>
            <ul className="list-disc pl-5 text-ink-soft space-y-1">
              <li>
                <b className="text-ink">Mijozga qaytarish</b> - pul to&apos;lov olingan hisoblardan chiqim bo&apos;lib yoziladi (Moliyada ko&apos;rinadi).
                {!edit.canRefund && " Sizda Moliya ruxsati yo'q."}
              </li>
              <li>
                <b className="text-ink">Avans qoldirish</b> - ortiqcha qism buyurtmada &laquo;ortiqcha to&apos;lov&raquo; bo&apos;lib turadi, jami oshsa o&apos;zi hisoblanadi.
              </li>
            </ul>
          </div>
        </Modal>
      )}

      {/* Yangi mijoz oynasi (Modal: Esc, fokus tuzog'i, Enter - saqlash) */}
      <NewClientModal
        open={addingClient}
        onClose={() => setAddingClient(false)}
        onCreated={(c) => {
          setClients((prev) => [c, ...prev]);
          setClientId(c.id);
          setAddingClient(false);
        }}
      />

      <div className="space-y-4">
        <div className="panel p-5 lg:sticky lg:top-[88px]">
          <h3 className="font-bold text-ink mb-3">Yakuniy hisob</h3>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-ink-soft">Mahsulotlar</span>
              <span className="font-semibold"><AnimatedNumber value={subtotal} kind="money" currency={currency} /></span>
            </div>
            {discountValue > 0 && (
              <div className="flex justify-between">
                <span className="text-ink-soft">
                  Chegirma
                  {discountMode === "PERCENT" ? ` (${discountValue}%)` : ""}
                </span>
                <span className="font-semibold text-warning">
                  -<AnimatedNumber value={discountAmount} kind="money" currency={currency} />
                </span>
              </div>
            )}
            {taxValue > 0 && (
              <div className="flex justify-between">
                <span className="text-ink-soft">
                  QQS{taxMode === "PERCENT" ? ` (${taxValue}%)` : ""}
                </span>
                <span className="font-semibold">
                  <AnimatedNumber value={taxAmount} kind="money" currency={currency} />
                </span>
              </div>
            )}
            <div className="pt-2 border-t border-border flex justify-between">
              <span className="font-bold">Jami</span>
              <span className="font-bold text-lg text-primary">
                <AnimatedNumber value={grand} kind="money" currency={currency} />
              </span>
            </div>
            {currency !== "UZS" && (
              <p className="text-xs text-ink-soft pt-1">
                = <AnimatedNumber value={grand * exchangeRate} kind="money" currency="UZS" /> (kurs {exchangeRate})
              </p>
            )}
            {extraExpensesTotal > 0 && (
              <div className="flex justify-between pt-1">
                <span className="text-ink-soft">
                  Qo&apos;shimcha xarajat
                  <span className="text-xs"> (jamiga kirmaydi, Moliyaga yozilmaydi)</span>
                </span>
                <span className="font-semibold text-ink-soft">
                  <AnimatedNumber value={extraExpensesTotal} kind="money" currency={currency} />
                </span>
              </div>
            )}
            {paymentType !== "DEFERRED" && (
              <div className="flex justify-between pt-1">
                <span className="text-ink-soft">
                  {paymentType === "FULL" ? "To'langan" : "Avans"}
                </span>
                <span className="font-semibold text-success">
                  <AnimatedNumber value={paidNow} kind="money" currency={currency} />
                </span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-ink-soft">Qarz qoladi</span>
              <span className={`font-semibold ${remainingDebt > 0 ? "text-danger" : "text-success"}`}>
                <AnimatedNumber value={remainingDebt} kind="money" currency={currency} />
              </span>
            </div>
          </div>

          {error && (
            <div role="alert" className="mt-3 p-3 rounded-xl bg-danger-light/30 border border-danger/40 text-sm text-danger">
              {error}
            </div>
          )}

          <button
            type="submit"
            aria-busy={loading}
            disabled={loading}
            className="btn-primary mt-4 w-full h-11"
          >
            <Save size={16} aria-hidden />
            {edit ? "O'zgarishlarni saqlash" : "Buyurtmani saqlash"}
          </button>
        </div>
      </div>

      {/* Telefonda: jami va saqlash tugmasi doim pastda */}
      <div className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-panel border-t border-border px-4 py-3 flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <span className="block text-[11px] font-bold uppercase tracking-wider text-ink-soft">Jami</span>
          <span className="block text-lg font-extrabold text-ink tabular-nums truncate">{formatMoney(grand, currency)}</span>
          {error && <span role="alert" className="block text-xs text-danger truncate">{error}</span>}
        </div>
        <button type="submit" aria-busy={loading} disabled={loading} className="btn-primary h-11 px-5">
          <Save size={16} aria-hidden />
          Saqlash
        </button>
      </div>
    </form>
  );
}
