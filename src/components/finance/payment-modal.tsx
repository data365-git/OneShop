"use client";

import { useEffect, useMemo, useRef, useState } from "react";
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
} from "lucide-react";
import { cn, formatMoney } from "@/lib/utils";
import { blobToWav } from "@/lib/audio-to-wav";
import MoneyInput from "@/components/money-input";
import Select from "@/components/select";
import SearchSelect from "@/components/search-select";
import { paymentMethodLabel } from "@/lib/labels";
import { recurrenceLabel, RECURRENCE_INTERVALS, nextRecurrenceDate, round2, tashkentToday, toTashkentParts } from "@/lib/finance-core";
import type { FinanceOptions } from "@/lib/finance-options";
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
  recurringPaymentId?: string;
  title?: string;
}

interface OpenOrder {
  id: string;
  orderNumber: string;
  agreedAmount: number;
  paidAmount: number;
  orderCurrency: string;
}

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
  if (!open) return null;
  return <PaymentForm onClose={onClose} options={options} defaultKind={preset?.kind ?? defaultKind} preset={preset ?? null} />;
}

function PaymentForm({
  onClose,
  options,
  defaultKind,
  preset,
}: {
  onClose: () => void;
  options: FinanceOptions;
  defaultKind: PaymentKind;
  preset: PaymentPreset | null;
}) {
  const router = useRouter();
  const activeAccounts = options.accounts.filter((a) => a.isActive);
  const now = toTashkentParts(new Date());

  const [kind, setKind] = useState<PaymentKind>(defaultKind);
  const [accountId, setAccountId] = useState(preset?.accountId ?? activeAccounts[0]?.id ?? "");
  const [targetAccountId, setTargetAccountId] = useState("");
  const [amount, setAmount] = useState(preset?.amount ? String(preset.amount) : "");
  const [targetAmount, setTargetAmount] = useState("");
  const [category, setCategory] = useState(preset?.categoryId ?? "");
  const [splitMode, setSplitMode] = useState(false);
  const [parts, setParts] = useState<{ category: string; amount: string }[]>([
    { category: "", amount: "" },
    { category: "", amount: "" },
  ]);
  const [counterpartyId, setCounterpartyId] = useState("");
  const [counterpartyName, setCounterpartyName] = useState(preset?.counterpartyName ?? "");
  const [orderId, setOrderId] = useState("");
  const [openOrders, setOpenOrders] = useState<OpenOrder[]>([]);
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
  const [moreOpen, setMoreOpen] = useState(false);
  const [commission, setCommission] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [recurring, setRecurring] = useState(false);
  const [interval, setIntervalValue] = useState<(typeof RECURRENCE_INTERVALS)[number]>("monthly");
  const [recMode, setRecMode] = useState<"past" | "future">("past");
  const [nextOn, setNextOn] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  // Ovozli kiritish
  const [recording, setRecording] = useState(false);
  const [voiceLoading, setVoiceLoading] = useState(false);
  const [voiceTranscript, setVoiceTranscript] = useState("");
  // Tahlil necha soniyadan beri davom etayotgani (kutayotganda "qotib qolgandek" bo'lmasin)
  const [voiceSecs, setVoiceSecs] = useState(0);
  const voiceStartRef = useRef(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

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
  const counterparty = options.counterparties.find((c) => c.id === counterpartyId);
  const showOrders = kind === "IN" && counterparty?.type === "CLIENT" && openOrders.length > 0;

  const amountNum = Number(amount) || 0;
  const partsSum = round2(parts.reduce((s, p) => s + (Number(p.amount) || 0), 0));
  const totalNum = splitMode ? partsSum : amountNum;
  const rate = rateByCurrency[currency] ?? "";
  const setRate = (v: string) => setRateByCurrency((r) => ({ ...r, [currency]: v }));
  const rateNum = Number(rate) || 0;
  const usdPreview = currency === "USD" ? totalNum : rateNum > 0 ? round2(totalNum / rateNum) : null;

  // Mijozning ochiq buyurtmalari (to'lovni buyurtmaga bog'lash uchun)
  const clientId = kind === "IN" && counterparty?.type === "CLIENT" ? counterparty.id : null;
  useEffect(() => {
    if (!clientId) return;
    let cancelled = false;
    fetch(`/api/orders?clientId=${encodeURIComponent(clientId)}&open=1`)
      .then((r) => r.json())
      .then((d) => !cancelled && setOpenOrders(d.ok ? d.data.orders : []))
      .catch(() => !cancelled && setOpenOrders([]));
    return () => {
      cancelled = true;
    };
  }, [clientId]);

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
    } catch {
      setError("Ovozni yuborishda xato - internetni tekshirib qayta urinib ko'ring");
    } finally {
      setVoiceLoading(false);
    }
  }

  async function submit() {
    setError("");
    if (!accountId) return setError("Hisobni tanlang");
    if (kind === "TRANSFER") {
      if (!targetAccountId) return setError("Qabul qiluvchi hisobni tanlang");
      if (targetAccountId === accountId) return setError("Hisoblar bir xil bo'lmasligi kerak");
      if (!(amountNum > 0)) return setError("Summani kiriting");
      if (cross && !(Number(targetAmount) > 0)) return setError("Qabul qiluvchi hisobga tushadigan summani kiriting");
    } else if (splitMode) {
      if (parts.some((p) => !(Number(p.amount) > 0))) return setError("Har bir qism summasini kiriting");
      if (parts.some((p) => !p.category)) return setError("Har bir qism uchun kategoriyani tanlang");
      if (amountNum > 0 && Math.abs(partsSum - amountNum) > 0.001) {
        return setError(`Qismlar yig'indisi (${formatMoney(partsSum, currency)}) umumiy summaga teng emas`);
      }
    } else if (!(amountNum > 0)) {
      return setError("Summani kiriting");
    }
    if (file && file.size > MAX_FILE) return setError("Fayl 5 MB dan katta");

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
      };
      if (currency !== "USD" && !cross) body.exchangeRate = rateNum > 0 ? rateNum : null;
      if (kind === "TRANSFER") {
        body.targetAccountId = targetAccountId;
        body.amount = amountNum;
        if (cross) body.targetAmount = Number(targetAmount);
      } else {
        body.counterpartyId = counterpartyId || null;
        body.counterpartyName = counterpartyId ? null : counterpartyName.trim() || null;
        if (showOrders && orderId && openOrders.some((o) => o.id === orderId)) body.orderId = orderId;
        body.parts = splitMode
          ? parts.map((p) => ({ ...splitCategoryValue(options.categories, p.category), amount: Number(p.amount) }))
          : [{ ...splitCategoryValue(options.categories, category), amount: amountNum }];
      }
      if (Number(commission) > 0) body.commission = Number(commission);
      if (file) body.attachment = { name: file.name, data: await fileToBase64(file) };
      if (recurring) body.recurrence = { interval, mode: recMode, nextOn: nextOn || undefined };
      await postJson("/api/moliya/tranzaksiya", body);
      onClose();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Xatolik yuz berdi");
    } finally {
      setSaving(false);
    }
  }

  const accountOpts = activeAccounts.map((a) => ({
    value: a.id,
    label: `${a.name} - ${formatMoney(a.balance, a.currency)}`,
    group: a.groupName ?? undefined,
  }));
  const depOpts = [
    { value: "", label: "- tanlanmagan -" },
    ...options.departments.filter((d) => d.isActive || d.name === department).map((d) => ({ value: d.name, label: d.name })),
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-black/40 p-3 sm:p-4 overflow-y-auto" onClick={onClose}>
      <div
        role="dialog"
        aria-label="Yangi to'lov"
        className="bg-panel rounded-2xl shadow-2xl w-full max-w-xl my-4 animate-fadeIn"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <h2 className="text-lg font-bold">{preset?.title ?? "Yangi to'lov"}</h2>
          <button onClick={onClose} aria-label="Yopish" className="p-1.5 rounded-lg hover:bg-gray-100 text-ink-soft">
            <X size={18} />
          </button>
        </div>

        <div className="px-5 py-4 space-y-3 max-h-[75vh] overflow-y-auto">
          <div className="grid grid-cols-3 gap-2">
            {KIND_TABS.map((t) => (
              <button
                key={t.kind}
                type="button"
                onClick={() => changeKind(t.kind)}
                disabled={!!preset?.recurringPaymentId && t.kind !== kind}
                className={cn(
                  "flex items-center justify-center gap-1.5 py-2 rounded-xl text-sm font-semibold border transition disabled:opacity-40",
                  kind === t.kind ? t.active : "border-border text-ink-soft hover:bg-gray-50"
                )}
              >
                {t.icon}
                {t.label}
              </button>
            ))}
          </div>

          {kind !== "TRANSFER" && (
            <>
              <button
                type="button"
                onClick={recording ? stopRecording : startRecording}
                disabled={voiceLoading}
                className={cn(
                  "w-full flex items-center justify-center gap-2 py-2 rounded-xl text-sm font-semibold border transition disabled:opacity-50",
                  recording ? "bg-danger/10 border-danger text-danger animate-pulse" : "border-primary/30 text-primary hover:bg-primary/5"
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
              {voiceTranscript && <p className="text-xs text-ink-soft italic -mt-1">🎙 &quot;{voiceTranscript}&quot;</p>}
            </>
          )}

          <div className={cn("grid gap-3", kind === "TRANSFER" ? "sm:grid-cols-2" : "")}>
            <Field label={kind === "TRANSFER" ? "Qaysi hisobdan" : "Hisob"}>
              <SearchSelect value={accountId} onChange={setAccountId} options={accountOpts} ariaLabel="Hisob" />
            </Field>
            {kind === "TRANSFER" && (
              <Field label="Qaysi hisobga">
                <SearchSelect
                  value={targetAccountId}
                  onChange={setTargetAccountId}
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
              hint={
                usdPreview !== null && currency !== "USD" && totalNum > 0 && !cross
                  ? `≈ ${formatMoney(usdPreview, "USD")}`
                  : undefined
              }
            >
              <MoneyInput value={amount} onChange={setAmount} decimals={decimals} placeholder="0" className={inputClass} ariaLabel="Summa" />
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
                  value={targetAmount}
                  onChange={setTargetAmount}
                  decimals={target!.currency !== "UZS"}
                  placeholder="0"
                  className={inputClass}
                  ariaLabel="Tushadigan summa"
                />
              </Field>
            )}
          </div>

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
                <div className="rounded-xl border border-border p-3 space-y-2 bg-gray-50/50">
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
                      Bekor qilish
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
                  options={options.counterparties.map((c) => ({ value: c.id, label: c.name }))}
                  placeholder="- tanlanmagan -"
                  allowFreeText
                  onFreeText={setCounterpartyName}
                  freeTextValue={counterpartyName}
                  clearable
                  ariaLabel="Kontragent"
                />
              </Field>

              {showOrders && (
                <Field label="Qaysi buyurtma (shot-faktura) uchun? (ixtiyoriy)" hint="Tanlansa, mijozga Telegram orqali shu buyurtma yopilgani haqida xabar ketadi.">
                  <Select
                    value={orderId}
                    onChange={setOrderId}
                    placeholder="- aniqlanmagan (mijozga so'raladi) -"
                    options={openOrders.map((o) => ({
                      value: o.id,
                      label: `${o.orderNumber} - qolgan ${(o.agreedAmount - o.paidAmount).toLocaleString("ru-RU")} ${o.orderCurrency}`,
                    }))}
                  />
                </Field>
              )}
            </>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <Field label="Sana">
              <input type="date" value={date} max="2100-12-31" onChange={(e) => setDate(e.target.value)} className={inputClass} />
            </Field>
            <Field label="Vaqt">
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={inputClass} />
            </Field>
            <Field label="To'lov usuli" className="col-span-2 sm:col-span-1">
              <Select
                value={method}
                onChange={setMethod}
                placeholder={account?.type === "BANK" ? "Bank o'tkazmasi" : "Naqd"}
                options={Object.entries(paymentMethodLabel).map(([value, label]) => ({ value, label }))}
              />
            </Field>
          </div>

          {currency !== "USD" && !cross && (
            <Field
              label={`Kurs: 1 USD = ? ${currency}`}
              hint={rateNum > 0 ? "Dollar ekvivalenti shu kurs bilan hisoblanadi" : "Kurs kiritilmasa, operatsiya dollar hisobiga kirmaydi"}
            >
              <MoneyInput value={rate} onChange={setRate} decimals placeholder="masalan 12700" className={inputClass} ariaLabel="Kurs" />
            </Field>
          )}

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
            className="inline-flex items-center gap-1 text-sm font-semibold text-ink-soft hover:text-ink"
          >
            <ChevronDown size={15} className={cn("transition-transform", moreOpen && "rotate-180")} />
            Qo&apos;shimcha: loyiha, komissiya, fayl, takroriy
          </button>

          {moreOpen && (
            <div className="space-y-3 rounded-xl border border-border p-3">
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
                    type="button"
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
                    <input
                      type="date"
                      value={nextOn || nextRecurrenceDate(date || tashkentToday(), interval)}
                      onChange={(e) => setNextOn(e.target.value)}
                      className={inputClass}
                    />
                  </Field>
                </div>
              )}
            </div>
          )}

          {error && <p className="text-sm text-danger" role="alert">{error}</p>}
        </div>

        <div className="flex items-center justify-between gap-2 px-5 py-4 border-t border-border">
          <span className="text-sm text-ink-soft tabular-nums">
            {totalNum > 0 && (
              <>
                Jami: <b className="text-ink">{formatMoney(totalNum + (Number(commission) || 0), currency)}</b>
                {Number(commission) > 0 && " (komissiya bilan)"}
              </>
            )}
          </span>
          <div className="flex gap-2">
            <button onClick={onClose} className="px-4 py-2 rounded-xl border border-border text-sm font-semibold hover:bg-gray-50">
              Bekor qilish
            </button>
            <button
              onClick={submit}
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-primary text-white text-sm font-semibold hover:bg-primary-dark disabled:opacity-50"
            >
              {saving ? "Saqlanmoqda..." : "Saqlash"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
