"use client";

import { useCallback, useRef, useState } from "react";
import Modal from "@/components/modal";
import Select from "@/components/select";
import PhoneInput from "@/components/phone-input";
import MoneyInput from "@/components/money-input";
import { Truck } from "lucide-react";

interface Driver {
  id: string;
  name: string;
  phone: string | null;
  carNumber: string | null;
}

interface Form {
  driverName: string;
  driverPhone: string;
  driverCarNumber: string;
  deliveryAddress: string;
}

const field = "w-full px-3 py-2 rounded-xl border border-border bg-panel";

/**
 * OS-181: bosqichni "Yetkazilmoqda"/"Yetkazildi"ga o'tkazishda chiqadigan yetkazish
 * (haydovchi, telefon, manzil, yo'l kira) oynasi. Ma'lumot to'liq bo'lsa oyna
 * chiqmaydi. `askDelivery(id)`: true - davom etilsin, false - bekor qilindi.
 */
export function useDeliveryPrompt() {
  const [orderId, setOrderId] = useState<string | null>(null);
  const [orderNumber, setOrderNumber] = useState("");
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [driverId, setDriverId] = useState("");
  const [f, setF] = useState<Form>({ driverName: "", driverPhone: "", driverCarNumber: "", deliveryAddress: "" });
  const [cost, setCost] = useState("");
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const finish = useCallback((ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setOrderId(null);
  }, []);

  const askDelivery = useCallback(async (id: string, number: string): Promise<boolean> => {
    let data: {
      logistics: Form & { deliveryCost: number };
      drivers: Driver[];
    } | null = null;
    try {
      const res = await fetch(`/api/orders/${id}/logistics`);
      const d = await res.json().catch(() => null);
      if (d?.ok) data = d.data;
    } catch {
      /* oyna ochilmasa ham o'tkazish to'xtamasin */
    }
    // Ma'lumot yuklanmasa yoki allaqachon to'liq bo'lsa - o'tkazish to'xtamaydi
    if (!data) return true;
    if (data.logistics.driverPhone && data.logistics.deliveryAddress) return true;
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
      setDrivers(data!.drivers);
      setDriverId(data!.drivers.find((d) => d.phone && d.phone === data!.logistics.driverPhone)?.id ?? "");
      setF({
        driverName: data!.logistics.driverName,
        driverPhone: data!.logistics.driverPhone,
        driverCarNumber: data!.logistics.driverCarNumber,
        deliveryAddress: data!.logistics.deliveryAddress,
      });
      setCost(data!.logistics.deliveryCost ? String(data!.logistics.deliveryCost) : "");
      setErr("");
      setOrderNumber(number);
      setOrderId(id);
    });
  }, []);

  function pick(id: string) {
    setDriverId(id);
    const d = drivers.find((x) => x.id === id);
    setF((p) => ({ ...p, driverName: d?.name ?? "", driverPhone: d?.phone ?? "", driverCarNumber: d?.carNumber ?? "" }));
  }

  async function saveAndGo() {
    if (savingRef.current || !orderId) return;
    if (f.driverPhone.replace(/\D/g, "").length < 9) {
      setErr("Haydovchi telefon raqami majburiy");
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setErr("");
    try {
      const res = await fetch(`/api/orders/${orderId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          driverName: f.driverName || null,
          driverPhone: f.driverPhone || null,
          driverCarNumber: f.driverCarNumber || null,
          deliveryAddress: f.deliveryAddress || null,
          deliveryCost: Number(cost) || null,
        }),
      });
      const d = await res.json().catch(() => null);
      if (!d?.ok) {
        setErr(d?.error?.message ?? "Yetkazish ma'lumotini saqlab bo'lmadi");
        return;
      }
      finish(true);
    } catch {
      setErr("Server bilan ulanib bo'lmadi. Qayta urinib ko'ring.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const DeliveryDialog = (
    <Modal
      open={!!orderId}
      onClose={() => finish(false)}
      title="Yetkazib berish"
      subtitle={orderNumber}
      size="sm"
      busy={saving}
      onSubmit={() => void saveAndGo()}
      footer={
        <>
          <button type="button" className="btn-soft" disabled={saving} onClick={() => finish(false)}>
            Orqaga
          </button>
          <button type="button" className="btn-soft" disabled={saving} onClick={() => finish(true)} title="Mijoz o'zi olib ketadi yoki keyin to'ldiriladi">
            Ma&apos;lumotsiz o&apos;tkazish
          </button>
          <button type="submit" className="btn-primary" disabled={saving} aria-busy={saving}>
            <Truck size={14} aria-hidden /> Saqlab o&apos;tkazish
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        {err && (
          <p role="alert" className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-sm text-danger">
            {err}
          </p>
        )}
        <div>
          <label htmlFor="dm-address" className="block text-xs text-ink-soft mb-1">Manzil</label>
          <input
            id="dm-address"
            value={f.deliveryAddress}
            onChange={(e) => setF({ ...f, deliveryAddress: e.target.value })}
            placeholder="Google Maps havolasi yoki manzil"
            className={field}
          />
        </div>
        <div>
          <span className="block text-xs text-ink-soft mb-1">Haydovchi</span>
          <Select
            value={driverId}
            onChange={pick}
            placeholder="- tanlang -"
            options={drivers.map((d) => ({ value: d.id, label: d.name + (d.phone ? ` (${d.phone})` : "") }))}
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="dm-phone" className="block text-xs text-ink-soft mb-1">Telefon *</label>
            <PhoneInput id="dm-phone" value={f.driverPhone} onChange={(v) => setF({ ...f, driverPhone: v })} placeholder="+998 90 ..." className={field} />
          </div>
          <div>
            <label htmlFor="dm-car" className="block text-xs text-ink-soft mb-1">Mashina raqami</label>
            <input id="dm-car" value={f.driverCarNumber} onChange={(e) => setF({ ...f, driverCarNumber: e.target.value })} className={field} />
          </div>
        </div>
        <div>
          <label className="block text-xs text-ink-soft mb-1">Yo&apos;l kira (so&apos;m)</label>
          <MoneyInput placeholder="0" ariaLabel="Yo'l kira" value={cost} onChange={setCost} className={`${field} text-right`} />
        </div>
      </div>
    </Modal>
  );

  return { askDelivery, DeliveryDialog };
}
