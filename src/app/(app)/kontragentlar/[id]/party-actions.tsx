"use client";

import { useId, useRef, useState } from "react";
import Link from "next/link";
import PhoneInput from "@/components/phone-input";
import MoneyInput from "@/components/money-input";
import { useRouter } from "next/navigation";
import { Archive, Pencil, RotateCcw, Trash2 } from "lucide-react";
import Select from "@/components/select";
import Modal from "@/components/modal";
import { useDialog } from "@/components/use-dialog";
import { callApi } from "@/components/staff/api-call";
import { toast } from "@/components/toast";
import { startNavProgress } from "@/components/nav-progress";

export interface PartyForEdit {
  id: string;
  name: string;
  type: string;
  phone: string | null;
  phone2: string | null;
  email: string | null;
  telegram: string | null;
  address: string | null;
  inn: string | null;
  status: string;
  /** Mijoz profili */
  customerKind?: "RETAIL" | "RESELLER" | null;
  rating?: number | null;
  /** Biz qarzdormiz qoldig'i (ta'minotchi / kreditor) */
  balanceValue?: number;
  balanceCurrency?: string;
}

const TYPE_OPTIONS = [
  { value: "CLIENT", label: "Mijoz" },
  { value: "SUPPLIER", label: "Ta'minotchi" },
  { value: "FOUNDER", label: "Ta'sischi" },
  { value: "LENDER", label: "Kreditor" },
  { value: "OTHER", label: "Boshqa" },
];

const STATUS_OPTIONS = [
  { value: "active", label: "Faol" },
  { value: "inactive", label: "Nofaol" },
];

const RATING_OPTIONS = [
  { value: "", label: "Baholanmagan" },
  ...[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: `${n} / 5` })),
];

const input = "w-full px-3 py-2 rounded-xl border border-border bg-panel";
const label = "block text-sm font-medium mb-1.5";

function formOf(party: PartyForEdit) {
  return {
    name: party.name,
    type: party.type,
    phone: party.phone ?? "",
    phone2: party.phone2 ?? "",
    email: party.email ?? "",
    telegram: party.telegram ?? "",
    address: party.address ?? "",
    inn: party.inn ?? "",
    status: party.status,
    customerKind: party.customerKind ?? "RETAIL",
    rating: party.rating ? String(party.rating) : "",
    balanceValue: party.balanceValue ? String(party.balanceValue) : "",
  };
}

export function EditPartyButton({
  party,
  typeLockedReason,
  label: buttonLabel = "Tahrirlash",
}: {
  party: PartyForEdit;
  /** Berilsa - tur o'zgartirilmaydi, sabab ko'rsatiladi (buyurtma / to'lov tarixi bor) */
  typeLockedReason?: string | null;
  label?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(formOf(party));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorHref, setErrorHref] = useState<string | undefined>();
  const busyRef = useRef(false);
  const uid = useId();
  const fid = (k: string) => `${uid}-${k}`;
  const dirty = JSON.stringify(form) !== JSON.stringify(formOf(party));

  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));
  const isClient = form.type === "CLIENT";
  const hasOpening = form.type === "SUPPLIER" || form.type === "LENDER";
  const typeOptions = party.type === "EMPLOYEE" ? [{ value: "EMPLOYEE", label: "Xodim" }] : TYPE_OPTIONS;

  function openModal() {
    // Har ochilganda joriy qiymatlar bilan to'ldiriladi (bekor qilingan o'zgarishlar qolib ketmasin)
    setForm(formOf(party));
    setError(null);
    setErrorHref(undefined);
    setOpen(true);
  }

  async function onSubmit() {
    if (busyRef.current) return;
    if (!form.name.trim()) {
      setError("Ismi yoki nomini kiriting");
      return;
    }
    busyRef.current = true;
    setError(null);
    setErrorHref(undefined);
    setLoading(true);
    const body: Record<string, unknown> = {
      name: form.name,
      phone: form.phone,
      phone2: form.phone2,
      email: form.email,
      telegram: form.telegram,
      address: form.address,
      inn: form.inn,
      status: form.status,
    };
    if (form.type !== party.type) body.type = form.type;
    if (isClient) {
      body.customerKind = form.customerKind;
      body.rating = form.rating ? Number(form.rating) : null;
    }
    if (hasOpening && form.balanceValue !== (party.balanceValue ? String(party.balanceValue) : "")) {
      body.balanceValue = Number(form.balanceValue) || 0;
    }
    const r = await callApi(`/api/counterparties/${encodeURIComponent(party.id)}`, "PATCH", body);
    busyRef.current = false;
    setLoading(false);
    if (!r.ok) {
      setError(r.message);
      setErrorHref(r.href);
      return;
    }
    setOpen(false);
    toast.success(`${form.name.trim()}: ma'lumotlar saqlandi`);
    router.refresh();
  }

  return (
    <>
      <button type="button" onClick={openModal} className="btn-soft">
        <Pencil size={15} aria-hidden /> {buttonLabel}
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={isClient ? "Mijozni tahrirlash" : "Kontragentni tahrirlash"}
        size="lg"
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
            <label htmlFor={fid("name")} className={label}>Ismi / Nomi</label>
            <input id={fid("name")} value={form.name} onChange={(e) => set("name")(e.target.value)} required autoFocus autoComplete="off" className={input} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={fid("type")} className={label}>Kontragent turi</label>
              <Select id={fid("type")} value={form.type} onChange={set("type")} options={typeOptions} disabled={!!typeLockedReason || party.type === "EMPLOYEE"} />
              {typeLockedReason && <p className="text-[11px] text-ink-soft mt-1">{typeLockedReason}</p>}
            </div>
            <div>
              <label htmlFor={fid("status")} className={label}>Holati</label>
              <Select id={fid("status")} value={form.status} onChange={set("status")} options={STATUS_OPTIONS} />
            </div>
          </div>
          {isClient && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor={fid("kind")} className={label}>Mijoz turi</label>
                <Select
                  id={fid("kind")}
                  value={form.customerKind}
                  onChange={set("customerKind")}
                  options={[
                    { value: "RETAIL", label: "Chakana" },
                    { value: "RESELLER", label: "Qayta sotuvchi" },
                  ]}
                />
              </div>
              <div>
                <label htmlFor={fid("rating")} className={label}>Reyting</label>
                <Select id={fid("rating")} value={form.rating} onChange={set("rating")} options={RATING_OPTIONS} />
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={fid("phone")} className={label}>Telefon</label>
              <PhoneInput id={fid("phone")} value={form.phone} onChange={set("phone")} className={input} />
            </div>
            <div>
              <label htmlFor={fid("phone2")} className={label}>Qo&apos;shimcha telefon</label>
              <PhoneInput id={fid("phone2")} value={form.phone2} onChange={set("phone2")} className={input} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={fid("email")} className={label}>Email</label>
              <input id={fid("email")} type="email" value={form.email} onChange={(e) => set("email")(e.target.value)} className={input} />
            </div>
            <div>
              <label htmlFor={fid("telegram")} className={label}>Telegram</label>
              <input id={fid("telegram")} value={form.telegram} onChange={(e) => set("telegram")(e.target.value)} className={input} placeholder="@username" />
            </div>
          </div>
          <div>
            <label htmlFor={fid("address")} className={label}>Manzil</label>
            <input id={fid("address")} value={form.address} onChange={(e) => set("address")(e.target.value)} className={input} />
          </div>
          <div>
            <label htmlFor={fid("inn")} className={label}>INN</label>
            <input id={fid("inn")} value={form.inn} onChange={(e) => set("inn")(e.target.value)} className={input} />
          </div>
          {hasOpening && (
            <div>
              <label htmlFor={fid("balance")} className={label}>Bizning qarzimiz ({party.balanceCurrency ?? "UZS"})</label>
              <MoneyInput id={fid("balance")} value={form.balanceValue} onChange={set("balanceValue")} className={input} placeholder="0" />
              <p className="text-[11px] text-ink-soft mt-1">
                Boshlang&apos;ich qoldiq: biz bu kontragentga hozir qancha qarzdormiz. Keyingi to&apos;lovlar (chiqim) uni o&apos;zi kamaytiradi.
              </p>
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}

export function DeletePartyButton({
  id,
  name,
  hasHistory = false,
  redirectTo = "/kontragentlar",
  noun = "kontragent",
}: {
  id: string;
  name: string;
  /** Buyurtma yoki to'lov tarixi bor - "Arxivlash" deb ataladi */
  hasHistory?: boolean;
  redirectTo?: string;
  noun?: string;
}) {
  const router = useRouter();
  const { confirm, Dialog } = useDialog();
  const [loading, setLoading] = useState(false);
  const busyRef = useRef(false);
  const verb = hasHistory ? "Arxivlash" : "O'chirish";

  async function onDelete() {
    const ok = await confirm(
      `«${name}» ${noun}ni ${hasHistory ? "arxivlaysizmi" : "o'chirasizmi"}?\n\nU ro'yxatlardan yo'qoladi (Filtrlar - Holati - Arxivdagilar orqali topiladi va qaytariladi). Eski buyurtma va to'lovlar tarixi saqlanib qoladi. Qarzi bo'lsa, avval hisob-kitobni yoping.`,
      { title: `${noun[0].toUpperCase()}${noun.slice(1)}ni ${hasHistory ? "arxivlash" : "o'chirish"}`, confirmLabel: verb }
    );
    if (!ok || busyRef.current) return;
    busyRef.current = true;
    setLoading(true);
    const r = await callApi(`/api/counterparties/${encodeURIComponent(id)}`, "DELETE");
    if (!r.ok) {
      busyRef.current = false;
      setLoading(false);
      toast.error(r.message);
      return;
    }
    toast.success(hasHistory ? `«${name}» arxivlandi` : `«${name}» o'chirildi`);
    // Sahifa almashguncha tugma band turadi
    startNavProgress();
    router.push(redirectTo);
    router.refresh();
  }

  return (
    <>
      <button
        type="button"
        onClick={onDelete}
        disabled={loading}
        aria-busy={loading}
        className="btn-soft !text-danger"
      >
        {hasHistory ? <Archive size={15} aria-hidden /> : <Trash2 size={15} aria-hidden />} {verb}
      </button>
      {Dialog}
    </>
  );
}

/** Arxivdagi kontragentni qaytarish */
export function RestorePartyButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const { confirm, Dialog } = useDialog();
  const [loading, setLoading] = useState(false);

  async function restore() {
    const ok = await confirm(`«${name}» arxivdan qaytarilsinmi? U yana ro'yxatlarda ko'rinadi.`, {
      title: "Arxivdan qaytarish",
      confirmLabel: "Qaytarish",
      danger: false,
    });
    if (!ok) return;
    setLoading(true);
    const r = await callApi(`/api/counterparties/${encodeURIComponent(id)}`, "PATCH", { restore: true });
    setLoading(false);
    if (!r.ok) return toast.error(r.message);
    toast.success(`«${name}» arxivdan qaytarildi`);
    router.refresh();
  }

  return (
    <>
      <button type="button" onClick={restore} disabled={loading} aria-busy={loading} className="btn-primary">
        <RotateCcw size={15} aria-hidden /> Arxivdan qaytarish
      </button>
      {Dialog}
    </>
  );
}
