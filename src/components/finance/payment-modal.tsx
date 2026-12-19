"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Modal from "@/components/modal";
import { useRouter } from "next/navigation";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeftRight,
  Mic,
  Square,
  Plus,
  Trash2,
  Paperclip,
  ChevronDown,
  Split,
  X,
  AlertTriangle,
  UserPlus,
} from "lucide-react";
import { NewClientModal } from "@/app/(app)/mijozlar/add-client-button";
import { cn, formatMoney } from "@/lib/utils";
import { toast } from "@/components/toast";
import { blobToWav } from "@/lib/audio-to-wav";
import MoneyInput from "@/components/money-input";
import DatePicker from "@/components/date-picker";
import Select from "@/components/select";
import SearchSelect from "@/components/search-select";
import { paymentMethodLabel } from "@/lib/labels";
import { recurrenceLabel, RECURRENCE_INTERVALS, nextRecurrenceDate, round2, tashkentToday, toTashkentParts } from "@/lib/finance-core";
import type { FinanceOptions } from "@/lib/finance-options";
import type { PaymentRow } from "@/lib/finance";
import { ReceiptModal } from "./modals";
import { Field, inputClass, categoryOptions, splitCategoryValue, postJson, fileToBase64 } from "./ui";

export type PaymentKind = "IN" | "OUT" | "TRANSFER";

export interface PaymentPreset {
  kind?: PaymentKind;
  accountId?: string | null;
  amount?: number;
  categoryId?: string | null;
  department?: string | null;
  description?: string;
  counterpartyName?: string | null;
  /** Kontragent (mijoz / yetkazib beruvchi) - tanlangan holda ochiladi */
  counterpartyId?: string | null;
  /** Ro'yxatda yo'q bo'lsa ko'rsatish uchun (mijoz havolasi: CLIENT) */
  counterpartyType?: string | null;
  /** Buyurtma tanlangan holda ochiladi (faqat mijozdan kirim) */
  orderId?: string;
  /** Hisob tanlanmagan bo'lsa shu valyutadagi birinchi hisob olinadi */
  currency?: string;
  recurringPaymentId?: string;
  /** "Rejalangan to'lovlar" dan: to'lov yaratilgach reja "to'langan" bo'ladi */
  plannedPaymentId?: string;
  title?: string;
  /** Qarz to'lovi: kirim/chiqim turi qulflanadi, ovozli kiritish va ko'chirish yashiriladi */
  lockKind?: boolean;
  /** Qarz jami (valyuta bo'yicha) va buyurtmalar soni - Summa ostida ko'rsatiladi */
  debt?: { byCurrency: Record<string, number>; orders?: number };
  /**
   * Ixcham ko'rinish (buyurtma / mijoz qarzi to'lovi): faqat Hisob, Summa,
   * To'lov usuli; qolgani "Qo'shimcha" ichida. Tur tablari va ovoz yashirin.
   */
  compact?: boolean;
  /** Mijozning eng eski ochiq buyurtmasi avtomatik tanlanadi (summa = uning qoldig'i) */
  oldestOrder?: boolean;
  /** Saqlangach chek oynasi ochiladi (chop etish mumkin) - qarz to'lovi uchun */
  showReceipt?: boolean;
}

type ErrField = "account" | "target" | "amount" | "targetAmount" | "parts" | "order" | "file";
const FIELD_ID: Record<ErrField, string> = {
  account: "pm-account",
  target: "pm-target",
  amount: "pm-amount",
  targetAmount: "pm-target-amount",
  parts: "pm-parts",
  order: "pm-order",
  file: "pm-file",
};

interface OpenOrder {
  id: string;
  orderNumber: string;
  agreedAmount: number;
  paidAmount: number;
  orderCurrency: string;
}

const KIND_LABEL: Record<PaymentKind, string> = { IN: "Kirim", OUT: "Chiqim", TRANSFER: "Ko'chirish" };

const KIND_TABS: { kind: PaymentKind; label: string; icon: React.ReactNode; active: string }[] = [
  { kind: "IN", label: "Kirim", icon: <ArrowDownLeft size={15} />, active: "bg-success/10 border-success text-success" },
  { kind: "OUT", label: "Chiqim", icon: <ArrowUpRight size={15} />, active: "bg-danger/10 border-danger text-danger" },
  { kind: "TRANSFER", label: "Ko'chirish", icon: <ArrowLeftRight size={15} />, active: "bg-blue-50 border-blue-500 text-blue-600" },
];

const MAX_FILE = 5 * 1024 * 1024;

export default function PaymentModal({
  open,
  onClose,
  options,
  defaultKind = "IN",
  preset,
}: {
  open: boolean;
  onClose: () => void;
  options: FinanceOptions;
  defaultKind?: PaymentKind;
  preset?: PaymentPreset | null;
}) {
  // Chek holati shu yerda: to'lov oynasi yopilgandan keyin ham chek ko'rinib turadi
  const [receipt, setReceipt] = useState<PaymentRow | null>(null);
  return (
    <>
      {open && (
        <PaymentForm
          onClose={onClose}
          options={options}
          defaultKind={preset?.kind ?? defaultKind}
          preset={preset ?? null}
          onReceipt={setReceipt}
        />
      )}
      {receipt && <ReceiptModal payment={receipt} onClose={() => setReceipt(null)} />}
    </>
  );
}

function PaymentForm({
  onClose,
  options,
  defaultKind,
  preset,
  onReceipt,
}: {
  onReceipt: (p: PaymentRow) => void;
  onClose: () => void;
  options: FinanceOptions;
  defaultKind: PaymentKind;
  preset: PaymentPreset | null;
}) {
  const router = useRouter();
  const activeAccounts = options.accounts.filter((a) => a.isActive);
  const now = toTashkentParts(new Date());

  const [kind, setKind] = useState<PaymentKind>(defaultKind);
  const [accountId, setAccountId] = useState(
    preset?.accountId ??
      (preset?.currency ? activeAccounts.find((a) => a.currency === preset.currency)?.id : undefined) ??
      activeAccounts[0]?.id ??
      ""
  );
  const [targetAccountId, setTargetAccountId] = useState("");
  const [amount, setAmount] = useState(preset?.amount ? String(preset.amount) : "");
  const [targetAmount, setTargetAmount] = useState("");
  const [category, setCategory] = useState(preset?.categoryId ?? "");
  const [splitMode, setSplitMode] = useState(false);
  const [parts, setParts] = useState<{ category: string; amount: string }[]>([
    { category: "", amount: "" },
    { category: "", amount: "" },
  ]);
  const [counterpartyId, setCounterpartyId] = useState(preset?.counterpartyId ?? "");
  const [counterpartyName, setCounterpartyName] = useState(preset?.counterpartyName ?? "");
  // Shu oynada yaratilgan yangi mijozlar (ro'yxat qayta yuklanguncha)
  const [extraClients, setExtraClients] = useState<{ id: string; name: string; type: string; phone?: string | null }[]>([]);
  const [newClientOpen, setNewClientOpen] = useState(false);
  const [orderId, setOrderId] = useState(preset?.orderId ?? "");
  const [openOrders, setOpenOrders] = useState<OpenOrder[]>([]);
  const [overpayOk, setOverpayOk] = useState(false);
  const [savedWarnings, setSavedWarnings] = useState<string[] | null>(null);
  const [date, setDate] = useState(now.date);
  const [time, setTime] = useState(now.time);
  const [method, setMethod] = useState<string>("");
  // Kurs har valyuta uchun alohida (saqlangan kurs faqat so'm uchun bor)
  const [rateByCurrency, setRateByCurrency] = useState<Record<string, string>>({
    UZS: options.usdRate ? String(options.usdRate) : "",
  });
  const [department, setDepartment] = useState(preset?.department ?? "");
  const [project, setProject] = useState("");
  const [responsibleId, setResponsibleId] = useState("");
  const [description, setDescription] = useState(preset?.description ?? "");
  // Bo'lim oldindan berilgan bo'lsa - "Qo'shimcha" ochiq turadi (qiymat ko'rinsin)
  const [moreOpen, setMoreOpen] = useState(!!preset?.department);
  const [commission, setCommission] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [recurring, setRecurring] = useState(false);
  const [interval, setIntervalValue] = useState<(typeof RECURRENCE_INTERVALS)[number]>("monthly");
  const [recMode, setRecMode] = useState<"past" | "future">("past");
  const [nextOn, setNextOn] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);
  const compact = !!preset?.compact;
  const lockKind = !!preset?.lockKind || compact;
  // Ixcham ko'rinishda qolgan maydonlar shu tugma ortida
  const [extraOpen, setExtraOpen] = useState(false);
  const [orderTouched, setOrderTouched] = useState(false);
  // Eng eski buyurtma qoldig'idan avtomatik qo'yilgan summa ("o'zgartirilmagan" hisoblanadi)
  const [autoAmount, setAutoAmount] = useState("");
  // Xatoga sabab bo'lgan maydon: qizil chegara, aria-invalid, fokus
  const [errField, setErrField] = useState<ErrField | null>(null);

  // Ovozli kiritish
  const [recording, setRecording] = useState(false);
  const [voiceLoading, setVoiceLoading] = useState(false);
  const [voiceTranscript, setVoiceTranscript] = useState("");
  const [voiceAsks, setVoiceAsks] = useState<string[]>([]);
  // Tahlil necha soniyadan beri davom etayotgani (kutayotganda "qotib qolgandek" bo'lmasin)
  const [voiceSecs, setVoiceSecs] = useState(0);
  const voiceStartRef = useRef(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  const account = options.accounts.find((a) => a.id === accountId);
  const target = options.accounts.find((a) => a.id === targetAccountId);
  const currency = account?.currency ?? "UZS";
  const cross = kind === "TRANSFER" && !!target && !!account && target.currency !== account.currency;
  const decimals = currency !== "UZS";
  const catType = kind === "IN" ? "income" : "expense";
  const catOpts = useMemo(
    () => categoryOptions(options.categories, catType, { withSubs: true, keepId: preset?.categoryId }),
    [options.categories, catType, preset?.categoryId]
  );
  // Ro'yxat 1000 tadan oshganda ham, oldindan tanlangan kontragent yo'qolmasin
  const cpOptions = useMemo(() => {
    const list = [...extraClients, ...options.counterparties];
    if (preset?.counterpartyId && !list.some((c) => c.id === preset.counterpartyId)) {
      return [
        { id: preset.counterpartyId, name: preset.counterpartyName ?? "Kontragent", type: preset.counterpartyType ?? "CLIENT" },
        ...list,
      ];
    }
    return list;
  }, [options.counterparties, extraClients, preset]);
  const counterparty = cpOptions.find((c) => c.id === counterpartyId);
  const showOrders = kind === "IN" && counterparty?.type === "CLIENT" && openOrders.length > 0;
  // Buyurtma valyutasi hisob valyutasiga teng bo'lishi shart
  const sameCurrencyOrders = openOrders.filter((o) => o.orderCurrency === currency);
  const otherCurrencyCount = openOrders.length - sameCurrencyOrders.length;
  // Hisob valyutasi o'zgarib, tanlangan buyurtma mos kelmay qolsa - tanlov avtomatik bekor
  // "Qarzni to'lash": foydalanuvchi o'zi tanlamaguncha eng eski ochiq buyurtma
  const autoOrderId = preset?.oldestOrder && !orderTouched && !orderId ? (sameCurrencyOrders[0]?.id ?? "") : "";
  const wantedOrderId = orderId || autoOrderId;
  const activeOrderId = sameCurrencyOrders.some((o) => o.id === wantedOrderId) ? wantedOrderId : "";
  const pickedOrder = activeOrderId ? openOrders.find((o) => o.id === activeOrderId) : undefined;
  const pickedRemaining = pickedOrder ? Math.max(0, round2(pickedOrder.agreedAmount - pickedOrder.paidAmount)) : 0;

  const dirty =
    !savedWarnings &&
    (amount !== (preset?.amount ? String(preset.amount) : autoAmount) ||
      description !== (preset?.description ?? "") ||
      counterpartyId !== (preset?.counterpartyId ?? "") ||
      counterpartyName !== (preset?.counterpartyName ?? "") ||
      category !== (preset?.categoryId ?? "") ||
      !!targetAccountId ||
      !!file ||
      parts.some((p) => p.amount || p.category));
  const amountNum = Number(amount) || 0;
  const partsSum = round2(parts.reduce((s, p) => s + (Number(p.amount) || 0), 0));
  const totalNum = splitMode ? partsSum : amountNum;
  const rate = rateByCurrency[currency] ?? "";
  const setRate = (v: string) => setRateByCurrency((r) => ({ ...r, [currency]: v }));
  const rateNum = Number(rate) || 0;
  const usdPreview = currency === "USD" ? totalNum : rateNum > 0 ? round2(totalNum / rateNum) : null;

  // Mijozning ochiq buyurtmalari (to'lovni buyurtmaga bog'lash uchun)
  const clientId = kind === "IN" && counterparty?.type === "CLIENT" ? counterparty.id : null;
  const oldestOrder = !!preset?.oldestOrder;
  useEffect(() => {
    if (!clientId) return;
    let cancelled = false;
    fetch(`/api/moliya/mijoz-buyurtmalar?clientId=${encodeURIComponent(clientId)}`)
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        const list: OpenOrder[] = d.ok ? d.data.orders : [];
        setOpenOrders(list);
      })
      .catch(() => !cancelled && setOpenOrders([]));
    return () => {
      cancelled = true;
    };
  }, [clientId]);

  // Eng eski buyurtma qoldig'i: hisob valyutasiga qarab (UZS/USD) summa o'zi to'ladi.
  // Foydalanuvchi qo'lda o'zgartirgan summaga tegilmaydi.
  const autoAmountRef = useRef("");
  useEffect(() => {
    if (!oldestOrder || openOrders.length === 0) return;
    const first = openOrders.find((o) => o.orderCurrency === currency);
    const v = first ? String(Math.max(0, round2(first.agreedAmount - first.paidAmount))) : "";
    const prev = autoAmountRef.current;
    autoAmountRef.current = v;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- valyuta o'zgarganda avto-summani moslash
    setAutoAmount(v);
    setAmount((cur) => (cur === "" || cur === prev ? v : cur));
  }, [openOrders, currency, oldestOrder]);

  function changeKind(k: PaymentKind) {
    setKind(k);
    setCategory("");
    setParts((ps) => ps.map((p) => ({ ...p, category: "" })));
    setError("");
  }

  useEffect(() => {
    if (!voiceLoading) return;
    const id = setInterval(() => setVoiceSecs(Math.floor((Date.now() - voiceStartRef.current) / 1000)), 1000);
    return () => clearInterval(id);
  }, [voiceLoading]);

  async function startRecording() {
    setError("");
    setVoiceTranscript("");
    setVoiceAsks([]);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        void submitVoice(new Blob(chunksRef.current, { type: recorder.mimeType }));
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setError("Mikrofonga ruxsat berilmadi");
    }
  }

  function stopRecording() {
    recorderRef.current?.stop();
    setRecording(false);
  }

  async function submitVoice(blob: Blob) {
    voiceStartRef.current = Date.now();
    setVoiceSecs(0);
    setVoiceLoading(true);
    try {
      const wav = await blobToWav(blob);
      const form = new FormData();
      form.append("audio", wav, "voice.wav");
      const res = await fetch("/api/moliya/tranzaksiya/voice", {
        method: "POST",
        body: form,
        signal: AbortSignal.timeout(60_000),
      });
      const data = await res.json();
      if (!data.ok) {
        setError(data.error?.message ?? "Ovozni tushunolmadim");
        return;
      }
      const v = data.data;
      setVoiceTranscript(v.transcript);
      if (v.kind === "IN" || v.kind === "OUT") changeKind(v.kind);
      if (v.amount > 0) setAmount(String(v.amount));
      if (v.description) setDescription(v.description);
      if (v.accountId) setAccountId(v.accountId);
      // Telegram bilan bir xil tahlil: kategoriya, kontragent, bo'lim, sana ham to'ldiriladi (OS-067)
      if (v.subcategoryId) setCategory(`sub:${v.subcategoryId}`);
      else if (v.categoryId) setCategory(v.categoryId);
      if (v.counterpartyId) {
        setCounterpartyId(v.counterpartyId);
        setCounterpartyName("");
      } else if (v.counterpartyName) setCounterpartyName(v.counterpartyName);
      if (v.department) {
        setDepartment(v.department);
        setMoreOpen(true);
      }
      if (typeof v.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.date)) setDate(v.date);
      // Aniq summa/valyuta tushunilmasa so'raymiz; tushunilgan bo'lsa bitta bosish ("Saqlash") yetadi (OS-069)
      const asks: { question: string; blocking: boolean }[] = Array.isArray(v.clarifications) ? v.clarifications : [];
      setVoiceAsks(asks.map((a) => a.question));
      if (!asks.some((a) => a.blocking)) {
        window.setTimeout(() => document.querySelector<HTMLButtonElement>('button[type="submit"].btn-primary')?.focus(), 50);
      }
    } catch {
      setError("Ovozni yuborishda xato - internetni tekshirib qayta urinib ko'ring");
    } finally {
      setVoiceLoading(false);
    }
  }

  /** Xatoni ko'rsatadi, sababchi maydonni belgilaydi va unga fokus beradi */
  function fail(field: ErrField, msg: string) {
    setError(msg);
    setErrField(field);
    if (field === "file") setMoreOpen(true);
    if (compact && (field === "parts" || field === "file")) setExtraOpen(true);
    setTimeout(() => {
      const el = document.getElementById(FIELD_ID[field]);
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
      if (el instanceof HTMLElement && "focus" in el) el.focus({ preventScroll: true });
    }, 0);
  }

  async function submit() {
    if (submittingRef.current) return;
    setError("");
    setErrField(null);
    if (!accountId) return fail("account", "Hisobni tanlang");
    if (kind === "TRANSFER") {
      if (!targetAccountId) return fail("target", "Qabul qiluvchi hisobni tanlang");
      if (targetAccountId === accountId) return fail("target", "Hisoblar bir xil bo'lmasligi kerak");
      if (!(amountNum > 0)) return fail("amount", "Summani kiriting");
      if (cross && !(Number(targetAmount) > 0)) return fail("targetAmount", "Qabul qiluvchi hisobga tushadigan summani kiriting");
    } else if (splitMode) {
      if (parts.some((p) => !(Number(p.amount) > 0))) return fail("parts", "Har bir qism summasini kiriting");
      if (parts.some((p) => !p.category)) return fail("parts", "Har bir qism uchun kategoriyani tanlang");
      if (amountNum > 0 && Math.abs(partsSum - amountNum) > 0.001) {
        return fail("parts", `Qismlar yig'indisi (${formatMoney(partsSum, currency)}) umumiy summaga teng emas`);
      }
    } else if (!(amountNum > 0)) {
      return fail("amount", "Summani kiriting");
    }
    if (file && file.size > MAX_FILE) return fail("file", "Fayl 5 MB dan katta");
    if (kind === "IN" && showOrders && pickedOrder) {
      if (totalNum - pickedRemaining > 0.009 && !overpayOk) {
        return fail("order", "Summa buyurtma qarzidan ko'p - ortiqcha to'lovni tasdiqlang yoki summani kamaytiring");
      }
    }

    submittingRef.current = true;
    setSaving(true);
    try {
      const body: Record<string, unknown> = {
        kind,
        accountId,
        date,
        time,
        description: description.trim() || undefined,
        paymentMethod: method || undefined,
        department: department || null,
        project: project.trim() || null,
        responsibleId: responsibleId || null,
        recurringPaymentId: preset?.recurringPaymentId,
        plannedPaymentId: preset?.plannedPaymentId,
      };
      if (currency !== "USD" && !cross) body.exchangeRate = rateNum > 0 ? rateNum : null;
      if (kind === "TRANSFER") {
        body.targetAccountId = targetAccountId;
        body.amount = amountNum;
        if (cross) body.targetAmount = Number(targetAmount);
      } else {
        body.counterpartyId = counterpartyId || null;
        body.counterpartyName = counterpartyId ? null : counterpartyName.trim() || null;
        if (showOrders && activeOrderId) {
          body.orderId = activeOrderId;
          if (overpayOk) body.allowOverpay = true;
        }
        body.parts = splitMode
          ? parts.map((p) => ({ ...splitCategoryValue(options.categories, p.category), amount: Number(p.amount) }))
          : [{ ...splitCategoryValue(options.categories, category), amount: amountNum }];
      }
      if (Number(commission) > 0) body.commission = Number(commission);
      if (file) body.attachment = { name: file.name, data: await fileToBase64(file) };
      if (recurring) body.recurrence = { interval, mode: recMode, nextOn: nextOn || undefined };
      const res = await postJson<{ warnings?: string[]; receipt?: PaymentRow }>("/api/moliya/tranzaksiya", body);
      router.refresh();
      toast.success(
        kind === "TRANSFER"
          ? `Ko'chirish saqlandi: ${formatMoney(amountNum, currency)}`
          : `${KIND_LABEL[kind]} saqlandi: ${kind === "IN" ? "+" : "-"}${formatMoney(totalNum, currency)}`
      );
      if (res?.warnings && res.warnings.length > 0) {
        // Saqlandi, lekin foydalanuvchi bilishi kerak bo'lgan narsa bor
        setSavedWarnings(res.warnings);
      } else {
        onClose();
      }
      if (preset?.showReceipt && res?.receipt) onReceipt(res.receipt);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Xatolik yuz berdi");
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  }

  const rateField =
    currency !== "USD" && !cross ? (
      <Field
        label={`Kurs: 1 USD = ? ${currency}`}
        hint={rateNum > 0 ? "Dollar ekvivalenti shu kurs bilan hisoblanadi" : "Kurs kiritilmasa, operatsiya dollar hisobiga kirmaydi"}
      >
        <MoneyInput value={rate} onChange={setRate} decimals placeholder="masalan 12700" className={inputClass} ariaLabel="Kurs" />
      </Field>
    ) : null;
  // Qarz to'lovi: tanlangan hisob valyutasidagi qarz
  const debtHere = preset?.debt?.byCurrency[currency];

  const accountOpts = activeAccounts.map((a) => ({
    value: a.id,
    label: `${a.name} - ${formatMoney(a.balance, a.currency)}`,
    group: a.groupName ?? undefined,
  }));
  const depOpts = [
    { value: "", label: "- tanlanmagan -" },
    ...options.departments.filter((d) => d.isActive || d.name === department).map((d) => ({ value: d.name, label: d.name })),
  ];

  const overpayBlock =
    pickedOrder && totalNum - pickedRemaining > 0.009 ? (
                <label className={cn("mt-2 flex items-start gap-2 rounded-xl border bg-warning/5 px-3 py-2 text-xs text-ink", errField === "order" ? "border-danger" : "border-warning/40")}>
                  <AlertTriangle size={14} className="text-warning shrink-0 mt-0.5" />
                  <span className="flex-1">
                    Summa ({formatMoney(totalNum, currency)}) buyurtmaning qolgan qarzidan ({formatMoney(pickedRemaining, currency)}) ko&apos;p.
                    <span className="flex items-center gap-1.5 mt-1 font-semibold">
                      <input
                        id={FIELD_ID.order}
                        type="checkbox"
                        checked={overpayOk}
                        aria-invalid={errField === "order" || undefined}
                        onChange={(e) => {
                          setOverpayOk(e.target.checked);
                          if (errField === "order") setErrField(null);
                        }}
                      />
                      Ortiqcha to&apos;lovni tasdiqlayman
                    </span>
                  </span>
                </label>
    ) : null;
  // Mijoz qarzi to'lovida (eng eski buyurtma) buyurtma tanlovi ixcham ko'rinishda ham tepada
  const ordersOnTop = compact && !!preset?.oldestOrder;
  const ordersField = showOrders ? (
            <Field
              label="Qaysi buyurtma (shot-faktura) uchun? (ixtiyoriy)"
              hint={
                otherCurrencyCount > 0
                  ? `Boshqa valyutadagi ${otherCurrencyCount} ta buyurtma yashirildi - ularga mos valyutali hisobni tanlang. Tanlansa, mijozga Telegram orqali xabar ketadi.`
                  : "Tanlansa, mijozga Telegram orqali shu buyurtma yopilgani haqida xabar ketadi."
              }
            >
              <Select
                value={activeOrderId}
                onChange={(v) => {
                  setOrderId(v);
                  setOrderTouched(true);
                  setOverpayOk(false);
                  if (errField === "order") setErrField(null);
                  const o = openOrders.find((x) => x.id === v);
                  // Summa bo'sh bo'lsa, buyurtmaning qolgan qarzi qo'yiladi
                  if (o && !(amountNum > 0) && !splitMode) setAmount(String(Math.max(0, round2(o.agreedAmount - o.paidAmount))));
                }}
                placeholder="- aniqlanmagan (mijozga so'raladi) -"
                options={[
                  { value: "", label: "- aniqlanmagan (mijozga so'raladi) -" },
                  ...sameCurrencyOrders.map((o) => ({
                    value: o.id,
                    label: `${o.orderNumber} - qolgan ${formatMoney(Math.max(0, o.agreedAmount - o.paidAmount), o.orderCurrency)}`,
                  })),
                ]}
              />
              {overpayBlock}
            </Field>
  ) : null;
  const methodField = (
    <Field label="To'lov usuli" className={compact ? undefined : "col-span-2 sm:col-span-1"}>
      <Select
        value={method}
        onChange={setMethod}
        placeholder={account?.type === "BANK" ? "Bank o'tkazmasi" : "Naqd"}
        options={Object.entries(paymentMethodLabel).map(([value, label]) => ({ value, label }))}
      />
    </Field>
  );

  const totalText =
    totalNum > 0 ? (
      <span className="text-sm text-ink-soft tabular-nums mr-auto self-center">
        Jami: <b className="text-ink">{formatMoney(totalNum + (Number(commission) || 0), currency)}</b>
        {Number(commission) > 0 && " (komissiya bilan)"}
      </span>
    ) : null;

  return (
    <Modal
      open
      onClose={onClose}
      title={preset?.title ?? "Yangi to'lov"}
      size="lg"
      busy={saving}
      dirty={dirty}
      onSubmit={savedWarnings ? undefined : submit}
      footer={
        savedWarnings ? (
          <button type="button" onClick={onClose} className="btn-primary">
            Yopish
          </button>
        ) : (
          <div className="w-full space-y-2">
            {error && (
              <p className="text-sm text-danger text-left" role="alert">
                {error}
              </p>
            )}
            <div className="flex items-center justify-end gap-2">
              {totalText}
              <button type="button" onClick={onClose} disabled={saving} className="btn-soft">
                Bekor qilish
              </button>
              <button type="submit" aria-busy={saving} disabled={saving} className="btn-primary">
                Saqlash
              </button>
            </div>
          </div>
        )
      }
    >
      {savedWarnings ? (
        <div className="space-y-2" role="status">
          <p className="text-sm font-semibold text-success">To&apos;lov saqlandi.</p>
          {savedWarnings.map((w) => (
            <p key={w} className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/5 px-3 py-2 text-sm">
              <AlertTriangle size={15} className="text-warning shrink-0 mt-0.5" /> {w}
            </p>
          ))}
        </div>
      ) : (
        <div className="space-y-3">
      {!compact && (
      <div className={cn("grid gap-2", lockKind ? "grid-cols-1" : "grid-cols-3")} role="radiogroup" aria-label="Operatsiya turi">
        {KIND_TABS.filter((t) => !lockKind || t.kind === kind).map((t) => (
          <button
            key={t.kind}
            type="button"
            role="radio"
            aria-checked={kind === t.kind}
            onClick={() => changeKind(t.kind)}
            disabled={(!!preset?.recurringPaymentId || !!preset?.plannedPaymentId) && t.kind !== kind}
            className={cn(
              "flex items-center justify-center gap-1.5 py-2 rounded-xl text-sm font-semibold border transition disabled:opacity-40",
              kind === t.kind ? t.active : "border-border text-ink-soft hover:bg-gray-50"
            )}
          >
            <span aria-hidden className="inline-flex">
              {t.icon}
            </span>
            {t.label}
          </button>
        ))}
      </div>
      )}

      {kind !== "TRANSFER" && !lockKind && (
        <>
          <button
            type="button"
            onClick={recording ? stopRecording : startRecording}
            disabled={voiceLoading}
            className={cn(
              "w-full flex items-center justify-center gap-2 py-2 rounded-xl text-sm font-semibold border transition disabled:opacity-50",
              recording ? "bg-danger/10 border-danger text-danger animate-pulse" : "border-primary/30 text-primary hover:bg-panel-2"
            )}
          >
            {recording ? (
              <>
                <Square size={14} /> To&apos;xtatish
              </>
            ) : voiceLoading ? (
              `Tahlil qilinmoqda... ${voiceSecs} s`
            ) : (
              <>
                <Mic size={15} /> Ovozli aytib kiriting
              </>
            )}
          </button>
          {voiceTranscript && <p className="text-xs text-ink-soft italic -mt-1 inline-flex items-center gap-1">
              <Mic size={12} /> &quot;{voiceTranscript}&quot;
            </p>}
          {voiceAsks.length > 0 && (
            <ul className="rounded-xl border border-warning/40 bg-warning/5 px-3 py-2 text-xs space-y-0.5" role="status" data-testid="voice-asks">
              {voiceAsks.map((q) => (
                <li key={q} className="flex items-start gap-1.5">
                  <AlertTriangle size={12} className="text-warning shrink-0 mt-0.5" /> {q}
                </li>
              ))}
            </ul>
          )}
          {voiceTranscript && voiceAsks.length === 0 && (
            <p className="text-xs text-success -mt-1" data-testid="voice-ok">Tekshiring va «Saqlash» bosing.</p>
          )}
        </>
      )}

      <div className={cn("grid gap-3", kind === "TRANSFER" ? "sm:grid-cols-2" : "")}>
        <Field label={kind === "TRANSFER" ? "Qaysi hisobdan" : "Hisob"} required error={errField === "account" ? error : undefined}>
          <SearchSelect
            id={FIELD_ID.account}
            invalid={errField === "account"}
            value={accountId}
            onChange={(v) => {
              setAccountId(v);
              if (errField === "account") setErrField(null);
            }}
            options={accountOpts}
            ariaLabel="Hisob"
          />
        </Field>
        {kind === "TRANSFER" && (
          <Field label="Qaysi hisobga">
            <SearchSelect
              id={FIELD_ID.target}
              invalid={errField === "target"}
              value={targetAccountId}
              onChange={(v) => {
                setTargetAccountId(v);
                if (errField === "target") setErrField(null);
              }}
              options={accountOpts.filter((o) => o.value !== accountId)}
              placeholder="Hisobni tanlang"
              ariaLabel="Qabul qiluvchi hisob"
            />
          </Field>
        )}
      </div>

      <div className={cn("grid gap-3", cross ? "sm:grid-cols-2" : "")}>
        <Field
          label={`Summa (${currency})${splitMode ? " - umumiy, ixtiyoriy" : ""}`}
          required={!splitMode}
          error={errField === "amount" ? error : undefined}
          hint={
            debtHere ? (
              <span className="flex flex-wrap items-center gap-2">
                <span>
                  Qarz: <b className="text-ink tabular-nums">{formatMoney(debtHere, currency)}</b>
                  {preset?.debt?.orders ? ` (${preset.debt.orders} ta buyurtma)` : ""}
                </span>
                {amountNum !== debtHere && !(preset?.oldestOrder && pickedOrder) && (
                  <button
                    type="button"
                    onClick={() => setAmount(String(debtHere))}
                    className="px-2 py-0.5 rounded-full border border-primary/40 text-primary font-semibold hover:bg-panel-2"
                  >
                    Hammasini to&apos;lash
                  </button>
                )}
              </span>
            ) : usdPreview !== null && currency !== "USD" && totalNum > 0 && !cross ? (
              `≈ ${formatMoney(usdPreview, "USD")}`
            ) : undefined
          }
        >
          <MoneyInput
            id={FIELD_ID.amount}
            invalid={errField === "amount"}
            value={amount}
            onChange={(v) => {
              setAmount(v);
              if (errField === "amount") setErrField(null);
            }}
            decimals={decimals}
            placeholder="0"
            className={inputClass}
            ariaLabel="Summa"
            autoFocus
          />
        </Field>
        {cross && (
          <Field
            label={`Tushadigan summa (${target!.currency})`}
            hint={
              amountNum > 0 && Number(targetAmount) > 0
                ? `Kurs: 1 ${currency} = ${round2(Number(targetAmount) / amountNum)} ${target!.currency}`
                : "Qabul qiluvchi hisobga qancha tushadi"
            }
          >
            <MoneyInput
              id={FIELD_ID.targetAmount}
              invalid={errField === "targetAmount"}
              value={targetAmount}
              onChange={(v) => {
                setTargetAmount(v);
                if (errField === "targetAmount") setErrField(null);
              }}
              decimals={target!.currency !== "UZS"}
              placeholder="0"
              className={inputClass}
              ariaLabel="Tushadigan summa"
            />
          </Field>
        )}
      </div>

      {compact && (
        <>
          {ordersOnTop && ordersField}
          {!ordersOnTop && !extraOpen && overpayBlock}
          {methodField}
          <button
            type="button"
            onClick={() => setExtraOpen((o) => !o)}
            aria-expanded={extraOpen}
            className="inline-flex items-center gap-1 min-h-8 text-sm font-semibold text-ink-soft hover:text-ink"
          >
            <ChevronDown size={15} className={cn("transition-transform", extraOpen && "rotate-180")} aria-hidden />
            Qo&apos;shimcha: kategoriya, sana, izoh, bo&apos;lim
          </button>
        </>
      )}

      {(!compact || extraOpen) && (
      <>
      {kind !== "TRANSFER" && (
        <>
          {!splitMode ? (
            <Field label="Kategoriya">
              <div className="flex gap-2">
                <div className="flex-1">
                  <SearchSelect
                    value={category}
                    onChange={setCategory}
                    options={catOpts}
                    placeholder="Kategoriyani tanlang"
                    clearable
                    ariaLabel="Kategoriya"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSplitMode(true);
                    setParts([
                      { category, amount: amount },
                      { category: "", amount: "" },
                    ]);
                  }}
                  title="Summani bir nechta kategoriyaga bo'lish"
                  className="shrink-0 inline-flex items-center gap-1 px-3 rounded-xl border border-border text-sm text-ink-soft hover:bg-gray-50"
                >
                  <Split size={14} /> Bo&apos;lish
                </button>
              </div>
            </Field>
          ) : (
            <div
              id={FIELD_ID.parts}
              tabIndex={-1}
              aria-invalid={errField === "parts" || undefined}
              className={cn("rounded-xl border p-3 space-y-2 bg-gray-50/50 outline-none", errField === "parts" ? "border-danger" : "border-border")}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-ink-soft">Bo&apos;lingan to&apos;lov (har qism alohida operatsiya)</span>
                <button
                  type="button"
                  onClick={() => {
                    setSplitMode(false);
                    setCategory(parts[0]?.category ?? "");
                  }}
                  className="text-xs text-ink-soft hover:text-ink"
                >
                  Bo&apos;lmaslik
                </button>
              </div>
              {parts.map((p, i) => (
                <div key={i} className="flex gap-2 items-start">
                  <div className="flex-1 min-w-0">
                    <SearchSelect
                      value={p.category}
                      onChange={(v) => setParts((ps) => ps.map((x, j) => (j === i ? { ...x, category: v } : x)))}
                      options={catOpts}
                      placeholder="Kategoriya"
                      ariaLabel={`${i + 1}-qism kategoriyasi`}
                    />
                  </div>
                  <div className="w-36">
                    <MoneyInput
                      value={p.amount}
                      onChange={(v) => setParts((ps) => ps.map((x, j) => (j === i ? { ...x, amount: v } : x)))}
                      decimals={decimals}
                      placeholder="0"
                      className={inputClass}
                      ariaLabel={`${i + 1}-qism summasi`}
                    />
                  </div>
                  <button
                    type="button"
                    disabled={parts.length <= 1}
                    onClick={() => setParts((ps) => ps.filter((_, j) => j !== i))}
                    aria-label="Qismni o'chirish"
                    className="p-2 rounded-lg text-ink-soft hover:text-danger hover:bg-danger/5 disabled:opacity-30"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  disabled={parts.length >= 10}
                  onClick={() => setParts((ps) => [...ps, { category: "", amount: amountNum > 0 ? String(round2(Math.max(0, amountNum - partsSum))) : "" }])}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary disabled:opacity-40"
                >
                  <Plus size={13} /> Qism qo&apos;shish
                </button>
                <span
                  className={cn(
                    "text-xs font-semibold tabular-nums",
                    amountNum > 0 && Math.abs(partsSum - amountNum) > 0.001 ? "text-danger" : "text-ink-soft"
                  )}
                >
                  Jami: {formatMoney(partsSum, currency)}
                  {amountNum > 0 && ` / ${formatMoney(amountNum, currency)}`}
                </span>
              </div>
            </div>
          )}

          <Field label={kind === "IN" ? "Kimdan (kontragent)" : "Kimga (kontragent)"}>
            <SearchSelect
              value={counterpartyId}
              onChange={(v) => {
                setCounterpartyId(v);
                if (v) setCounterpartyName("");
              }}
              options={cpOptions.map((c) => ({ value: c.id, label: c.name, hint: c.phone ?? undefined }))}
              placeholder="- tanlanmagan -"
              allowFreeText
              onFreeText={setCounterpartyName}
              freeTextValue={counterpartyName}
              clearable
              ariaLabel="Kontragent"
            />
            {kind === "IN" && (
              <>
                <button
                  type="button"
                  onClick={() => setNewClientOpen(true)}
                  className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                >
                  <UserPlus size={13} aria-hidden /> Yangi mijoz
                </button>
                <NewClientModal
                  open={newClientOpen}
                  onClose={() => setNewClientOpen(false)}
                  onCreated={(c) => {
                    setExtraClients((prev) => [{ id: c.id, name: c.name, type: "CLIENT", phone: c.phone }, ...prev]);
                    setCounterpartyId(c.id);
                    setCounterpartyName("");
                    setNewClientOpen(false);
                  }}
                />
              </>
            )}
          </Field>

          {!ordersOnTop && ordersField}
        </>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <Field label="Sana">
          <DatePicker value={date} onChange={setDate} />
        </Field>
      </div>

      {currency !== "UZS" && rateField}

      <Field label="Izoh">
        <input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={kind === "TRANSFER" ? "Masalan: inkassatsiya" : "Masalan: do'kondan naqd sotuv"}
          className={inputClass}
        />
      </Field>

      <button
        type="button"
        onClick={() => setMoreOpen((o) => !o)}
        aria-expanded={moreOpen}
        className="inline-flex items-center gap-1 min-h-8 text-left text-sm font-semibold text-ink-soft hover:text-ink"
      >
        <ChevronDown size={15} className={cn("transition-transform", moreOpen && "rotate-180")} />
        Qo&apos;shimcha: vaqt, to&apos;lov usuli, bo&apos;lim, mas&apos;ul, kurs, komissiya, fayl, takroriy
      </button>

      {moreOpen && (
        <div className="space-y-3 rounded-xl border border-border p-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Vaqt">
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={inputClass} />
            </Field>
            {!compact && methodField}
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Bo'lim">
              <Select value={department} onChange={setDepartment} options={depOpts} placeholder="- tanlanmagan -" />
            </Field>
            <Field label="Mas'ul (kim)">
              <SearchSelect
                value={responsibleId}
                onChange={setResponsibleId}
                options={options.users.map((u) => ({ value: u.id, label: u.name }))}
                placeholder="- tanlanmagan -"
                clearable
                ariaLabel="Mas'ul xodim"
              />
            </Field>
          </div>
          {currency === "UZS" && rateField}
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Loyiha">
              <input value={project} onChange={(e) => setProject(e.target.value)} className={inputClass} placeholder="ixtiyoriy" />
            </Field>
            <Field label={`Komissiya (${currency})`} hint="Alohida chiqim bo'lib yoziladi">
              <MoneyInput value={commission} onChange={setCommission} decimals={decimals} placeholder="0" className={inputClass} ariaLabel="Komissiya" />
            </Field>
          </div>

          <Field label="Fayl (chek, hisob-faktura): PDF, PNG, JPG - 5 MB gacha">
            <input
              ref={fileRef}
              type="file"
              accept=".pdf,.png,.jpg,.jpeg"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null;
                if (f && f.size > MAX_FILE) {
                  setError("Fayl 5 MB dan katta");
                  return;
                }
                setFile(f);
              }}
            />
            {file ? (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-border text-sm">
                <span className="truncate inline-flex items-center gap-1.5">
                  <Paperclip size={14} /> {file.name}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setFile(null);
                    if (fileRef.current) fileRef.current.value = "";
                  }}
                  aria-label="Faylni olib tashlash"
                  className="p-1 rounded hover:bg-gray-100 text-ink-soft"
                >
                  <X size={14} />
                </button>
              </div>
            ) : (
              <button
                id={FIELD_ID.file}
                type="button"
                aria-invalid={errField === "file" || undefined}
                onClick={() => fileRef.current?.click()}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-xl border border-dashed border-border text-sm text-ink-soft hover:bg-gray-50"
              >
                <Paperclip size={14} /> Fayl tanlash
              </button>
            )}
          </Field>

          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={recurring} onChange={(e) => setRecurring(e.target.checked)} />
            Takroriy to&apos;lov (belgi: keyingisini o&apos;zingiz kiritasiz)
          </label>
          {recurring && (
            <div className="grid sm:grid-cols-3 gap-3">
              <Field label="Davriylik">
                <Select
                  value={interval}
                  onChange={(v) => setIntervalValue(v as typeof interval)}
                  options={RECURRENCE_INTERVALS.map((i) => ({ value: i, label: recurrenceLabel[i] }))}
                />
              </Field>
              <Field label="Bu to'lov">
                <Select
                  value={recMode}
                  onChange={(v) => setRecMode(v as "past" | "future")}
                  options={[
                    { value: "past", label: "Bo'ldi (tasdiqlangan)" },
                    { value: "future", label: "Hali bo'lmagan (kutilmoqda)" },
                  ]}
                />
              </Field>
              <Field label="Keyingi sana">
                <DatePicker value={nextOn || nextRecurrenceDate(date || tashkentToday(), interval)} onChange={setNextOn} />
              </Field>
            </div>
          )}
        </div>
      )}
      </>
      )}

        </div>
      )}
    </Modal>
  );
}
