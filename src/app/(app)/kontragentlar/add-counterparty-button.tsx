"use client";

import { useId, useRef, useState } from "react";
import Link from "next/link";
import PhoneInput from "@/components/phone-input";
import MoneyInput from "@/components/money-input";
import DatePicker from "@/components/date-picker";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import Select from "@/components/select";
import Modal from "@/components/modal";
import { callApi } from "@/components/staff/api-call";
import { toast } from "@/components/toast";
import { startNavProgress } from "@/components/nav-progress";

interface CreatedParty {
  id: string;
  name: string;
  phone: string | null;
  carNumber: string | null;
}

const POSITION_OPTIONS = [
  "Haydovchi",
  "Sotuvchi",
  "Menejer",
  "Buxgalter",
  "Omborchi",
  "Ishchi",
  "Boshqa",
];

interface Props {
  // Boshlang'ich kontragent turi - masalan Xodimlar sahifasidan yoki
  // haydovchi tanlagichdan ochilganda to'g'ridan-to'g'ri "Xodim".
  defaultType?: "CLIENT" | "SUPPLIER" | "EMPLOYEE" | "FOUNDER" | "LENDER" | "OTHER";
  // true bo'lsa - turi tanlagichi ko'rsatilmaydi (kontekst allaqachon aniq).
  lockType?: boolean;
  defaultPosition?: string;
  label?: string;
  title?: string;
  // "button" - katta ko'k tugma (ro'yxat sahifalari uchun). "link" - kichik
  // matnli havola (forma ichida, masalan Yetkazish panelidagi haydovchi
  // tanlagich ostida "+ Yangi haydovchi").
  variant?: "button" | "link";
  // Xodimlar bo'limidan: POST /api/xodimlar (employees.write), oylik va
  // boshlanish sanasi ham kiritiladi, yaratilgach xodim profili ochiladi.
  viaStaff?: boolean;
  onCreated?: (party: CreatedParty) => void;
}

export default function AddCounterpartyButton({
  defaultType = "CLIENT",
  lockType = false,
  defaultPosition = "",
  label,
  title,
  variant = "button",
  viaStaff = false,
  onCreated,
}: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [type, setType] = useState(defaultType);
  const [phone, setPhone] = useState("");
  const [customerKind, setCustomerKind] = useState("RETAIL");
  const [position, setPosition] = useState(defaultPosition);
  const [customPosition, setCustomPosition] = useState("");
  const [carNumber, setCarNumber] = useState("");
  const [salary, setSalary] = useState("");
  const [salaryCurrency, setSalaryCurrency] = useState("UZS");
  const [startDate, setStartDate] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorHref, setErrorHref] = useState<string | undefined>();
  const busyRef = useRef(false);
  const uid = useId();
  const fid = (k: string) => `${uid}-${k}`;
  const dirty = name.trim() !== "" || phone !== "" || carNumber !== "" || salary !== "";

  function reset() {
    setName("");
    setType(defaultType);
    setPhone("");
    setCustomerKind("RETAIL");
    setPosition(defaultPosition);
    setCustomPosition("");
    setCarNumber("");
    setSalary("");
    setSalaryCurrency("UZS");
    setStartDate("");
    setError(null);
    setErrorHref(undefined);
  }

  async function onSubmit() {
    if (busyRef.current) return;
    if (!name.trim()) {
      setError("Ismi yoki nomini kiriting");
      return;
    }
    setError(null);
    setErrorHref(undefined);
    const finalPosition = position === "Boshqa" ? customPosition.trim() : position;
    if (type === "EMPLOYEE" && position === "Boshqa" && !finalPosition) {
      setError("Lavozim nomini yozing");
      return;
    }
    busyRef.current = true;
    setLoading(true);
    const asStaff = viaStaff && type === "EMPLOYEE";
    const r = await callApi<{ party: { id: string } }>(
      asStaff ? "/api/xodimlar" : "/api/counterparties",
      "POST",
      asStaff
        ? {
            name,
            phone,
            position: finalPosition,
            carNumber,
            baseSalary: Number(salary) || 0,
            salaryCurrency,
            startDate: startDate || null,
          }
        : { name, type, phone, customerKind, position: finalPosition, carNumber }
    );
    busyRef.current = false;
    setLoading(false);
    if (!r.ok) {
      setError(r.message);
      setErrorHref(r.href);
      return;
    }
    setOpen(false);
    toast.success(`${name.trim()} qo'shildi`);
    const created = r.data?.party;
    const savedName = name;
    const savedPhone = phone;
    const savedCarNumber = carNumber;
    reset();
    if (created && onCreated) {
      router.refresh();
      onCreated({ id: created.id, name: savedName, phone: savedPhone || null, carNumber: savedCarNumber || null });
    } else if (created && type === "EMPLOYEE" && variant === "button") {
      // Yangi xodimning oylik, ish jadvali kabi qolgan maydonlarini to'ldirish uchun profilga o'tamiz
      startNavProgress();
      router.push(`/xodimlar/${encodeURIComponent(created.id)}`);
    } else {
      router.refresh();
    }
  }

  const modalTitle = title ?? label ?? "Yangi kontragent";
  const input = "w-full px-3 py-2 rounded-xl border border-border bg-panel";

  return (
    <>
      {variant === "link" ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline"
        >
          <Plus size={14} aria-hidden /> {label ?? "Yangi qo'shish"}
        </button>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="btn-primary">
          <Plus size={16} aria-hidden /> {label ?? "Yangi kontragent"}
        </button>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={modalTitle}
        onSubmit={onSubmit}
        busy={loading}
        dirty={dirty}
        footer={
          <>
            {error && (
              <p role="alert" className="mr-auto self-center text-sm text-danger">
                {error}
                {errorHref && (
                  <>
                    {" "}
                    <Link href={errorHref} className="underline font-semibold">
                      Ochish
                    </Link>
                  </>
                )}
              </p>
            )}
            <button type="button" onClick={() => setOpen(false)} disabled={loading} className="btn-soft">
              Bekor qilish
            </button>
            <button type="submit" disabled={loading} aria-busy={loading} className="btn-primary">
              Saqlash
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label htmlFor={fid("name")} className="block text-[11px] font-bold text-ink-soft mb-1">Ismi / Nomi</label>
            <input id={fid("name")} value={name} onChange={(e) => setName(e.target.value)} required autoFocus autoComplete="off" className={input} />
          </div>
          {!lockType && (
            <div>
              <label htmlFor={fid("type")} className="block text-[11px] font-bold text-ink-soft mb-1">Kontragent turi</label>
              <Select
                id={fid("type")}
                value={type}
                onChange={(v) => setType(v as typeof type)}
                options={[
                  { value: "CLIENT", label: "Mijoz" },
                  { value: "SUPPLIER", label: "Ta'minotchi" },
                  { value: "EMPLOYEE", label: "Xodim" },
                  { value: "FOUNDER", label: "Ta'sischi" },
                  { value: "LENDER", label: "Kreditor" },
                  { value: "OTHER", label: "Boshqa" },
                ]}
              />
            </div>
          )}
          {type === "CLIENT" && (
            <div>
              <label htmlFor={fid("kind")} className="block text-[11px] font-bold text-ink-soft mb-1">Mijoz turi</label>
              <Select
                id={fid("kind")}
                value={customerKind}
                onChange={setCustomerKind}
                options={[
                  { value: "RETAIL", label: "Chakana" },
                  { value: "RESELLER", label: "Qayta sotuvchi" },
                ]}
              />
            </div>
          )}
          {type === "EMPLOYEE" && (
            <>
              <div>
                <label htmlFor={fid("position")} className="block text-[11px] font-bold text-ink-soft mb-1">Lavozimi</label>
                <Select
                  id={fid("position")}
                  value={position}
                  onChange={setPosition}
                  placeholder="Tanlang"
                  options={POSITION_OPTIONS.map((opt) => ({ value: opt, label: opt }))}
                />
              </div>
              {position === "Boshqa" && (
                <div>
                  <label htmlFor={fid("custompos")} className="block text-[11px] font-bold text-ink-soft mb-1">Lavozim nomi</label>
                  <input id={fid("custompos")} value={customPosition} onChange={(e) => setCustomPosition(e.target.value)} className={input} placeholder="Lavozimni yozing" />
                </div>
              )}
              <div>
                <label htmlFor={fid("car")} className="block text-[11px] font-bold text-ink-soft mb-1">Mashina raqami (ixtiyoriy)</label>
                <input id={fid("car")} value={carNumber} onChange={(e) => setCarNumber(e.target.value)} className={input} placeholder="01A123BB" />
              </div>
              {viaStaff && (
                <>
                  <div className="grid grid-cols-[1fr_6rem] gap-2">
                    <div>
                      <label htmlFor={fid("salary")} className="block text-[11px] font-bold text-ink-soft mb-1">Oylik (ixtiyoriy)</label>
                      <MoneyInput id={fid("salary")} value={salary} onChange={setSalary} className={input} placeholder="0" decimals={salaryCurrency !== "UZS"} />
                    </div>
                    <div>
                      <label htmlFor={fid("cur")} className="block text-[11px] font-bold text-ink-soft mb-1">Valyuta</label>
                      <Select
                        id={fid("cur")}
                        value={salaryCurrency}
                        onChange={setSalaryCurrency}
                        options={["UZS", "USD", "EUR", "RUB"].map((c) => ({ value: c, label: c }))}
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor={fid("start")} className="block text-[11px] font-bold text-ink-soft mb-1">Ishga kirgan sana (ixtiyoriy)</label>
                    <DatePicker id={fid("start")} value={startDate} onChange={setStartDate} placeholder="Kiritilmagan" />
                  </div>
                  <p className="text-[11px] text-ink-soft">Ish jadvali va boshqa ma&apos;lumotlar saqlangandan keyin xodim profilida to&apos;ldiriladi.</p>
                </>
              )}
            </>
          )}
          <div>
            <label htmlFor={fid("phone")} className="block text-[11px] font-bold text-ink-soft mb-1">Telefon</label>
            <PhoneInput id={fid("phone")} value={phone} onChange={setPhone} className={input} />
          </div>
        </div>
      </Modal>
    </>
  );
}
