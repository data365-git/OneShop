"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import PhoneInput from "@/components/phone-input";
import { useRouter } from "next/navigation";
import { Truck, Save, Phone, Car, Plus, Pencil, MapPin, CalendarDays, User, Wallet } from "lucide-react";
import AddCounterpartyButton from "../../kontragentlar/add-counterparty-button";
import Select from "@/components/select";
import DatePicker from "@/components/date-picker";
import MoneyInput from "@/components/money-input";
import { toast } from "@/components/toast";
import { formatMoney, formatPhone } from "@/lib/utils";

interface Driver {
  id: string;
  name: string;
  phone: string | null;
  carNumber: string | null;
}

interface Props {
  orderId: string;
  drivers: Driver[];
  initial: {
    driverName: string;
    driverPhone: string;
    driverCarNumber: string;
    deliveryCost: number;
    deliveryAddress: string;
    receiverName: string;
    receiverPhone: string;
    expectedDeliveryDate: string;
    deliveryPaid: boolean;
  };
}

export default function LogisticsPanel({ orderId, drivers, initial }: Props) {
  const router = useRouter();
  const [f, setF] = useState(initial);
  // Yetkazish endi yangi buyurtma yaratilayotganda belgilanadi - shu
  // sabab, agar buyurtmada hali hech qanday yetkazish ma'lumoti bo'lmasa
  // (masalan bu funksiyadan oldin yaratilgan eski buyurtma, yoki mijoz
  // o'zi olib ketadigan buyurtma), forma yopiq turadi va bekorga bo'sh
  // joy egallamaydi - kerak bo'lsa "+ Yetkazish qo'shish" bilan ochiladi.
  const hasDeliveryData = Boolean(
    initial.driverName ||
      initial.driverPhone ||
      initial.deliveryAddress ||
      initial.deliveryCost ||
      initial.receiverName ||
      initial.receiverPhone ||
      initial.expectedDeliveryDate
  );
  // Saqlangan holat - ko'rish rejimida shu ko'rsatiladi, "Bekor qilish"
  // bosilsa forma shu qiymatlarga qaytadi.
  const [saved, setSaved] = useState(initial);
  const [hasSaved, setHasSaved] = useState(hasDeliveryData);
  // Saqlangan ma'lumot bo'lsa - avval faqat ko'rish rejimi; o'zgartirish
  // uchun alohida "Tahrirlash" tugmasi bosiladi.
  const [editing, setEditing] = useState(false);
  const [driversList, setDriversList] = useState(drivers);
  // Avval qo'lda kiritilgan (yoki hali tanlanmagan) buyurtmalar uchun -
  // telefon raqami bo'yicha mos haydovchini avtomatik topamiz.
  const [driverId, setDriverId] = useState(
    () => driversList.find((d) => d.phone && d.phone === initial.driverPhone)?.id ?? ""
  );
  // Raqam maydoni alohida matn sifatida boshqariladi - aks holda foydalanuvchi
  // "0" ni butunlay o'chirib bo'sh qoldira olmaydi (bo'sh qiymat darhol 0'ga
  // aylanib, ekranda yana "0" bo'lib qolaveradi).
  const [costText, setCostText] = useState(
    initial.deliveryCost ? String(initial.deliveryCost) : ""
  );
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // Xabar 3 soniyadan keyin o'zi yo'qoladi
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 3000);
    return () => clearTimeout(t);
  }, [msg]);

  function selectDriver(id: string) {
    setDriverId(id);
    const d = driversList.find((x) => x.id === id);
    setF((prev) => ({
      ...prev,
      driverName: d?.name ?? "",
      driverPhone: d?.phone ?? "",
      driverCarNumber: d?.carNumber ?? "",
    }));
  }

  async function save(e?: FormEvent) {
    e?.preventDefault();
    // Yangi haydovchi oynasi (portal) submit'i bu formni yubormasin
    if (e && e.target !== e.currentTarget) return;
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setMsg(null);
    try {
      // "Rejalashtirilgan sana" - faqat to'g'ri YYYY-MM-DD ko'rinishida
      // yuboriladi, aks holda serverga noto'g'ri sana (masalan qo'lda
      // kiritishda paydo bo'lgan xato yil) yuborilib xato beradi.
      const validDate = /^\d{4}-\d{2}-\d{2}$/.test(f.expectedDeliveryDate)
        ? f.expectedDeliveryDate
        : null;
      const res = await fetch(`/api/orders/${orderId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          driverName: f.driverName || null,
          driverPhone: f.driverPhone || null,
          driverCarNumber: f.driverCarNumber || null,
          deliveryCost: Number(costText) || null,
          deliveryAddress: f.deliveryAddress || null,
          receiverName: f.receiverName || null,
          receiverPhone: f.receiverPhone || null,
          expectedDeliveryDate: validDate,
          // Faqat belgi o'zgargandagina yuboriladi - aks holda har saqlashda
          // asl to'langan sana ustiga yozilib ketardi
          ...(f.deliveryPaid !== saved.deliveryPaid
            ? { deliveryPaidAt: f.deliveryPaid ? new Date().toISOString() : null }
            : {}),
        }),
      });
      const d = await res.json().catch(() => null);
      if (!d?.ok) {
        setErr(d?.error?.message ?? "Saqlab bo'lmadi");
        return;
      }
      setSaved({ ...f, deliveryCost: Number(costText) || 0 });
      setHasSaved(true);
      setEditing(false);
      toast.success("Yetkazish ma'lumoti saqlandi");
      router.refresh();
    } catch {
      setErr("Server bilan ulanib bo'lmadi. Qayta urinib ko'ring.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  function startEdit() {
    setMsg(null);
    setErr(null);
    setEditing(true);
  }

  function cancelEdit() {
    setF(saved);
    setCostText(saved.deliveryCost ? String(saved.deliveryCost) : "");
    setDriverId(driversList.find((d) => d.phone && d.phone === saved.driverPhone)?.id ?? "");
    setMsg(null);
    setErr(null);
    setEditing(false);
  }

  if (!hasSaved && !editing) {
    return (
      <div className="panel p-5">
        <h2 className="font-bold text-[15px] mb-1 flex items-center gap-2">
          <Truck size={16} className="text-primary" /> Yetkazish (logistika)
        </h2>
        <p className="text-xs text-ink-soft mb-3">
          Bu buyurtmada yetkazish ma&apos;lumoti kiritilmagan.
        </p>
        <button
          type="button"
          onClick={startEdit}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
        >
          <Plus size={14} aria-hidden /> Yetkazish qo&apos;shish
        </button>
      </div>
    );
  }

  // Ko'rish rejimi: saqlangan ma'lumotlar o'qish uchun, o'zgartirish -
  // faqat "Tahrirlash" tugmasi orqali.
  if (!editing) {
    const isLink = /^https?:\/\//i.test(saved.deliveryAddress.trim());
    const row = "flex items-start gap-2.5 py-2 border-b border-border/60 last:border-0";
    const icon = "text-ink-soft mt-0.5 shrink-0";
    return (
      <div className="panel p-5">
        <div className="flex items-center justify-between gap-2 mb-2">
          <h2 className="font-bold text-[15px] flex items-center gap-2">
            <Truck size={16} className="text-primary" /> Yetkazish (logistika)
          </h2>
          <button
            type="button"
            onClick={startEdit}
            className="btn-soft"
          >
            <Pencil size={13} /> Tahrirlash
          </button>
        </div>
        <div className="text-sm">
          <div className={row}>
            <MapPin size={15} className={icon} />
            <div className="min-w-0">
              <p className="text-xs text-ink-soft">Manzil</p>
              {!saved.deliveryAddress ? (
                <p className="text-ink-soft">-</p>
              ) : isLink ? (
                <a
                  href={saved.deliveryAddress.trim()}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-primary hover:underline"
                >
                  Xaritada ochish
                </a>
              ) : (
                <p className="font-medium break-words">{saved.deliveryAddress}</p>
              )}
            </div>
          </div>
          <div className={row}>
            <Truck size={15} className={icon} />
            <div className="min-w-0">
              <p className="text-xs text-ink-soft">Haydovchi</p>
              <p className="font-medium">{saved.driverName || "-"}</p>
              {(saved.driverPhone || saved.driverCarNumber) && (
                <div className="mt-1 flex items-center gap-2 flex-wrap">
                  {saved.driverPhone && (
                    <a
                      href={`tel:${saved.driverPhone}`}
                      className="inline-flex items-center gap-1 text-xs font-medium text-primary"
                    >
                      <Phone size={12} aria-hidden /> {formatPhone(saved.driverPhone)}
                    </a>
                  )}
                  {saved.driverCarNumber && (
                    <span className="inline-flex items-center gap-1 text-xs text-ink-soft">
                      <Car size={12} /> {saved.driverCarNumber}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
          <div className={row}>
            <Wallet size={15} className={icon} />
            <div className="flex-1 flex items-center justify-between gap-2">
              <div>
                <p className="text-xs text-ink-soft">{"Yo'l kira"}</p>
                <p className="font-medium">
                  {saved.deliveryCost ? formatMoney(saved.deliveryCost, "UZS") : "-"}
                </p>
              </div>
              {saved.deliveryCost > 0 && (
                <span
                  className={`chip ${
                    saved.deliveryPaid
                      ? "bg-emerald-100 text-emerald-700"
                      : "bg-amber-100 text-amber-700"
                  }`}
                >
                  {saved.deliveryPaid ? "To'langan" : "To'lanmagan"}
                </span>
              )}
            </div>
          </div>
          <div className={row}>
            <CalendarDays size={15} className={icon} />
            <div>
              <p className="text-xs text-ink-soft">Rejalashtirilgan sana</p>
              <p className="font-medium">
                {saved.expectedDeliveryDate
                  ? saved.expectedDeliveryDate.split("-").reverse().join(".")
                  : "-"}
              </p>
            </div>
          </div>
          <div className={row}>
            <User size={15} className={icon} />
            <div>
              <p className="text-xs text-ink-soft">Qabul qiluvchi</p>
              <p className="font-medium">{saved.receiverName || "-"}</p>
              {saved.receiverPhone && (
                <a
                  href={`tel:${saved.receiverPhone}`}
                  className="text-xs font-medium text-primary"
                >
                  {formatPhone(saved.receiverPhone)}
                </a>
              )}
            </div>
          </div>
        </div>
        <p aria-live="polite" className="text-xs text-center text-success mt-2 empty:hidden">{msg}</p>
      </div>
    );
  }

  return (
    <form onSubmit={save} className="panel p-5">
      <h2 className="font-bold text-[15px] mb-3 flex items-center gap-2">
        <Truck size={16} className="text-primary" /> Yetkazish (logistika)
      </h2>
      <div className="space-y-2 text-sm">
        <div>
          <label htmlFor="lg-address" className="block text-xs text-ink-soft mb-1">Manzil</label>
          <input
            id="lg-address"
            value={f.deliveryAddress}
            onChange={(e) => setF({ ...f, deliveryAddress: e.target.value })}
            placeholder="Google Maps havolasi yoki taxminiy manzil"
            className="w-full px-3 py-2 rounded-xl border border-border bg-panel"
          />
          <p className="text-xs text-ink-soft mt-1">
            Aniq lokatsiya bo&apos;lsa Google Maps havolasini qo&apos;ying; bilmasa, tuman yoki mahalla nomi ham bo&apos;ladi.
          </p>
        </div>
        <div>
          <label className="block text-xs text-ink-soft mb-1">Haydovchi</label>
          <Select
            value={driverId}
            onChange={selectDriver}
            placeholder="- tanlang -"
            options={driversList.map((d) => ({
              value: d.id,
              label: d.name + (d.phone ? ` (${d.phone})` : ""),
            }))}
          />
          {driverId && (f.driverPhone || f.driverCarNumber) && (
            <div className="mt-2 flex items-center gap-2 flex-wrap">
              {f.driverPhone && (
                <a
                  href={`tel:${f.driverPhone}`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-primary/5 border border-primary/15 text-xs font-medium text-ink hover:bg-primary/10"
                >
                  <Phone size={12} className="text-primary" /> {f.driverPhone}
                </a>
              )}
              {f.driverCarNumber && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gray-50 border border-border text-xs font-medium text-ink">
                  <Car size={12} className="text-ink-soft" /> {f.driverCarNumber}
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
                const nd: Driver = {
                  id: party.id,
                  name: party.name,
                  phone: party.phone,
                  carNumber: party.carNumber,
                };
                setDriversList((prev) => [nd, ...prev]);
                setDriverId(nd.id);
                setF((prev) => ({
                  ...prev,
                  driverName: nd.name,
                  driverPhone: nd.phone ?? "",
                  driverCarNumber: nd.carNumber ?? "",
                }));
              }}
            />
          </div>
        </div>
        <div>
          <label className="block text-xs text-ink-soft mb-1">Yo&apos;l kira (so&apos;m)</label>
          <MoneyInput
            placeholder="0"
            ariaLabel="Yo'l kira"
            value={costText}
            onChange={setCostText}
            className="w-full px-3 py-2 rounded-xl border border-border bg-panel text-right"
          />
        </div>
        <label className="flex items-center gap-2 p-2 rounded-xl bg-gray-50 cursor-pointer">
          <input
            type="checkbox"
            checked={f.deliveryPaid}
            onChange={(e) => setF({ ...f, deliveryPaid: e.target.checked })}
            className="w-4 h-4"
          />
          <span className="text-xs">
            <span className="font-semibold">Yo&apos;l kira haydovchiga to&apos;landi</span>
            <br />
            <span className="text-ink-soft">
              Belgilansa - haydovchi Telegram botdagi &quot;Yo&apos;l kira&quot; bo&apos;limida
              buni to&apos;langan deb ko&apos;radi. Bu faqat belgi - pul Moliyaga
              yozilmaydi (buyurtma sahifasidagi &quot;Moliyaga yozish&quot; tugmasidan
              foydalaning).
            </span>
          </span>
        </label>
        <div>
          <label className="block text-xs text-ink-soft mb-1">
            Rejalashtirilgan sana
          </label>
          <DatePicker
            value={f.expectedDeliveryDate}
            onChange={(v) => setF({ ...f, expectedDeliveryDate: v })}
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-xs text-ink-soft mb-1">
              Qabul qiluvchi
            </label>
            <input
              value={f.receiverName}
              onChange={(e) => setF({ ...f, receiverName: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-border bg-panel"
            />
          </div>
          <div>
            <label className="block text-xs text-ink-soft mb-1">Telefon</label>
            <PhoneInput
              value={f.receiverPhone}
              onChange={(v) => setF({ ...f, receiverPhone: v })}
              className="w-full px-3 py-2 rounded-xl border border-border bg-panel"
            />
          </div>
        </div>

        <div className="flex gap-2 mt-2">
          <button
            type="button"
            onClick={cancelEdit}
            disabled={saving}
            className="btn-soft flex-1"
          >
            Yopish
          </button>
          <button
            type="submit"
            aria-busy={saving}
            disabled={saving}
            className="btn-primary flex-1"
          >
            <Save size={14} aria-hidden /> Saqlash
          </button>
        </div>
        {err && <p role="alert" className="text-xs text-center text-danger">{err}</p>}
      </div>
    </form>
  );
}
