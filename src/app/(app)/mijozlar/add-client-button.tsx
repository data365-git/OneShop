"use client";

import { useRef, useState } from "react";
import { Label } from "@/components/field";
import Link from "next/link";
import PhoneInput from "@/components/phone-input";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import Select from "@/components/select";
import Modal from "@/components/modal";
import { callApi } from "@/components/staff/api-call";
import { toast } from "@/components/toast";
import { customerKindLabel } from "@/lib/labels";

const input = "w-full px-3 py-2 rounded-xl border border-border bg-panel";

export interface CreatedClient {
  id: string;
  name: string;
  phone: string | null;
  companyName?: string | null;
}

/** Yangi mijoz oynasi: Enter saqlaydi, Esc yopadi. Tashqaridan ham (buyurtma formasi) ishlatiladi. */
export function NewClientModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (c: CreatedClient) => void;
}) {
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  const [phone, setPhone] = useState("");
  const [phone2, setPhone2] = useState("");
  const [telegram, setTelegram] = useState("");
  const [address, setAddress] = useState("");
  const [inn, setInn] = useState("");
  const [kind, setKind] = useState<"RETAIL" | "RESELLER">("RETAIL");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [errHref, setErrHref] = useState<string | undefined>();
  const busyRef = useRef(false);

  const dirty = !!(name || company || phone || phone2 || telegram || address || inn);

  function reset() {
    setName("");
    setCompany("");
    setPhone("");
    setPhone2("");
    setTelegram("");
    setAddress("");
    setInn("");
    setKind("RETAIL");
    setErr(null);
    setErrHref(undefined);
  }

  async function save() {
    if (busyRef.current) return;
    setErr(null);
    setErrHref(undefined);
    if (!name.trim()) {
      setErr("Mijoz ismini kiriting");
      return;
    }
    busyRef.current = true;
    setSaving(true);
    const r = await callApi<{ party: CreatedClient }>("/api/counterparties", "POST", {
      type: "CLIENT",
      name,
      companyName: company,
      phone,
      phone2,
      telegram,
      address,
      inn,
      customerKind: kind,
    });
    busyRef.current = false;
    setSaving(false);
    if (!r.ok) {
      setErr(r.message);
      setErrHref(r.href);
      return;
    }
    toast.success("Mijoz qo'shildi");
    const party = r.data.party;
    reset();
    onCreated({ id: party.id, name: party.name ?? name, phone: party.phone ?? null, companyName: company.trim() || null });
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title="Yangi mijoz qo'shish"
      busy={saving}
      dirty={dirty}
      onSubmit={save}
      footer={
        <>
          <button
            type="button"
            onClick={() => {
              reset();
              onClose();
            }}
            disabled={saving}
            className="btn-soft"
          >
            Yopish
          </button>
          <button type="submit" aria-busy={saving} disabled={saving} className="btn-primary">
            Saqlash
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <Label htmlFor="nc-name" required className="block text-sm font-medium mb-1">Ismi</Label>
            <input id="nc-name" value={name} onChange={(e) => setName(e.target.value)} className={input} placeholder="Alisher Karimov" autoFocus />
          </div>
          <div>
            <label htmlFor="nc-company" className="block text-sm font-medium mb-1">Kompaniya</label>
            <input id="nc-company" value={company} onChange={(e) => setCompany(e.target.value)} className={input} placeholder="ixtiyoriy" />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium mb-1">Mijoz turi</label>
          <Select
            value={kind}
            onChange={(v) => setKind(v as "RETAIL" | "RESELLER")}
            options={[
              { value: "RETAIL", label: customerKindLabel.RETAIL },
              { value: "RESELLER", label: customerKindLabel.RESELLER },
            ]}
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-sm font-medium mb-1">Telefon</label>
            <PhoneInput value={phone} onChange={setPhone} className={input} />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Qo&apos;shimcha</label>
            <PhoneInput value={phone2} onChange={setPhone2} className={input} placeholder="ixtiyoriy" />
          </div>
        </div>

        <div>
          <label htmlFor="nc-tg" className="block text-sm font-medium mb-1">Telegram (username)</label>
          <input id="nc-tg" value={telegram} onChange={(e) => setTelegram(e.target.value)} className={input} placeholder="@username" />
        </div>

        <div>
          <label htmlFor="nc-addr" className="block text-sm font-medium mb-1">Manzil</label>
          <input id="nc-addr" value={address} onChange={(e) => setAddress(e.target.value)} className={input} />
        </div>

        <div>
          <label htmlFor="nc-inn" className="block text-sm font-medium mb-1">INN</label>
          <input id="nc-inn" value={inn} onChange={(e) => setInn(e.target.value)} className={input} placeholder="ixtiyoriy" />
        </div>

        {err && (
          <div role="alert" className="p-2 rounded-lg bg-danger-light/30 border border-danger/40 text-sm text-danger">
            {err}
            {errHref && (
              <>
                {" "}
                <Link href={errHref} className="underline font-semibold">
                  Mijozni ochish
                </Link>
              </>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

export default function AddClientButton() {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="btn-primary">
        <Plus size={16} aria-hidden /> Yangi mijoz
      </button>
      <NewClientModal
        open={open}
        onClose={() => setOpen(false)}
        onCreated={() => {
          setOpen(false);
          router.refresh();
        }}
      />
    </>
  );
}
