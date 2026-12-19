"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Trash2 } from "lucide-react";
import DatePicker from "@/components/date-picker";
import Select from "@/components/select";
import Modal from "@/components/modal";
import { useDialog } from "@/components/use-dialog";
import { toast } from "@/components/toast";
import { callApi } from "./api-call";

export interface AttendanceDraft {
  id?: string;
  employeeId: string;
  employeeName?: string;
  date: string;
  clockIn: string;
  clockOut: string | null;
}

// Hozirgi vaqt (Toshkent): "Keldi" uchun boshlang'ich qiymat. Tugallangan
// 09:00-18:00 smenasi emas - xodim hali ishda bo'lishi mumkin.
function nowTashkent(): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tashkent", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
}

const input = "w-full px-3 py-2 rounded-xl border border-border bg-panel text-[13px]";
const lbl = "block text-[11px] font-bold text-ink-soft mb-1";

/** Davomat yozuvini qo'shish / to'g'irlash oynasi (rahbar uchun) */
function AttendanceModal({
  draft,
  employees,
  today,
  onClose,
}: {
  draft: AttendanceDraft;
  employees?: { id: string; name: string }[];
  today: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const editing = !!draft.id;
  const [employeeId, setEmployeeId] = useState(draft.employeeId);
  const [date, setDate] = useState(draft.date);
  const [clockIn, setClockIn] = useState(draft.clockIn);
  const [clockOut, setClockOut] = useState(draft.clockOut ?? "");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const busyRef = useRef(false);
  const uid = useId();
  const dirty = reason !== "" || clockIn !== draft.clockIn || clockOut !== (draft.clockOut ?? "") || date !== draft.date || employeeId !== draft.employeeId;

  async function submit() {
    if (busyRef.current) return;
    setError("");
    if (!employeeId) return setError("Xodimni tanlang");
    if (!date) return setError("Sanani tanlang");
    if (!clockIn) return setError("Kelgan vaqtni kiriting");
    busyRef.current = true;
    setBusy(true);
    const body = { employeeId, date, clockIn, clockOut: clockOut || null, reason: reason.trim() || undefined };
    const r = editing
      ? await callApi(`/api/xodimlar/davomad/${encodeURIComponent(draft.id!)}`, "PATCH", body)
      : await callApi("/api/xodimlar/davomad", "POST", body);
    busyRef.current = false;
    setBusy(false);
    if (!r.ok) return setError(r.message);
    toast.success(editing ? "Davomat to'g'irlandi" : "Davomat qo'shildi");
    onClose();
    router.refresh();
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={editing ? "Davomatni to'g'irlash" : "Davomat qo'shish"}
      subtitle={draft.employeeName}
      size="sm"
      onSubmit={submit}
      busy={busy}
      dirty={dirty}
      footer={
        <>
          {error && (
            <p role="alert" className="mr-auto self-center text-sm text-danger">
              {error}
            </p>
          )}
          <button type="button" onClick={onClose} disabled={busy} className="btn-soft">
            Bekor qilish
          </button>
          <button type="submit" disabled={busy} aria-busy={busy} className="btn-primary">
            Saqlash
          </button>
        </>
      }
    >
      <div className="space-y-3">
        {employees && (
          <div>
            <label htmlFor={`${uid}-emp`} className={lbl}>Xodim</label>
            <Select
              id={`${uid}-emp`}
              value={employeeId}
              onChange={setEmployeeId}
              placeholder="Tanlang"
              disabled={editing}
              options={employees.map((e) => ({ value: e.id, label: e.name }))}
            />
          </div>
        )}
        <div>
          <label htmlFor={`${uid}-date`} className={lbl}>Kun</label>
          <DatePicker id={`${uid}-date`} value={date} onChange={setDate} />
          {date > today && <p className="text-[11px] text-danger mt-1">Kelajak sanasiga yozib bo&apos;lmaydi</p>}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor={`${uid}-in`} className={lbl}>Keldi</label>
            <input id={`${uid}-in`} type="time" value={clockIn} onChange={(e) => setClockIn(e.target.value)} className={input} required />
          </div>
          <div>
            <label htmlFor={`${uid}-out`} className={lbl}>Ketdi</label>
            <input id={`${uid}-out`} type="time" value={clockOut} onChange={(e) => setClockOut(e.target.value)} className={input} aria-describedby={`${uid}-out-hint`} />
          </div>
        </div>
        <p id={`${uid}-out-hint`} className={date < today && !clockOut ? "text-[11px] text-warning -mt-1" : "text-[11px] text-ink-soft -mt-1"}>
          {date < today && !clockOut
            ? "O'tgan kun uchun ketgan vaqtni ham kiriting, aks holda yozuv \"Ishda\" bo'lib qoladi."
            : "Ketdi bo'sh qoldirilsa - xodim hali ishda hisoblanadi."}
        </p>
        <div>
          <label htmlFor={`${uid}-reason`} className={lbl}>Sabab (jurnalga yoziladi)</label>
          <input id={`${uid}-reason`} value={reason} onChange={(e) => setReason(e.target.value)} className={input} placeholder="Masalan: belgilashni unutgan" maxLength={300} />
        </div>
      </div>
    </Modal>
  );
}

/** "Davomat qo'shish" tugmasi. `employeeId` berilsa xodim tanlanmaydi (profil sahifasi) */
export function AddAttendanceButton({
  today,
  employees,
  employeeId,
  employeeName,
  compact = false,
}: {
  today: string;
  employees?: { id: string; name: string }[];
  employeeId?: string;
  employeeName?: string;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={compact ? "btn-soft h-8 px-3 text-xs" : "btn-primary"}>
        <Plus size={compact ? 14 : 16} aria-hidden /> Davomat qo&apos;shish
      </button>
      {open && (
        <AttendanceModal
          draft={{ employeeId: employeeId ?? "", employeeName, date: today, clockIn: nowTashkent(), clockOut: null }}
          employees={employeeId ? undefined : employees}
          today={today}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

/** Jadval qatori uchun: tahrirlash va o'chirish */
export function AttendanceRowActions({ draft, today }: { draft: AttendanceDraft; today: string }) {
  const router = useRouter();
  const { confirm, Dialog } = useDialog();
  const [edit, setEdit] = useState(false);
  const [busy, setBusy] = useState(false);

  async function remove() {
    const ok = await confirm(
      `${draft.employeeName ?? "Xodim"}: ${draft.date} kungi davomat yozuvi (${draft.clockIn}${draft.clockOut ? ` - ${draft.clockOut}` : ""}) o'chirilsinmi?\n\nShu kunning ishlagan vaqti va kechikishi hisobotdan chiqib ketadi.`,
      { title: "Davomatni o'chirish", confirmLabel: "O'chirish" }
    );
    if (!ok) return;
    setBusy(true);
    const r = await callApi(`/api/xodimlar/davomad/${encodeURIComponent(draft.id!)}`, "DELETE", {});
    setBusy(false);
    if (!r.ok) return toast.error(r.message);
    toast.success("Davomat yozuvi o'chirildi");
    router.refresh();
  }

  return (
    <div className="flex items-center justify-end gap-1">
      <button type="button" onClick={() => setEdit(true)} className="size-8 grid place-items-center rounded-lg text-ink-soft hover:text-primary hover:bg-panel-2" title="To'g'irlash" aria-label="To'g'irlash">
        <Pencil size={14} aria-hidden />
      </button>
      <button type="button" onClick={remove} disabled={busy} className="size-8 grid place-items-center rounded-lg text-ink-soft hover:text-danger hover:bg-panel-2 disabled:opacity-50" title="O'chirish" aria-label="O'chirish" aria-busy={busy}>
        <Trash2 size={14} aria-hidden />
      </button>
      {edit && <AttendanceModal draft={draft} today={today} onClose={() => setEdit(false)} />}
      {Dialog}
    </div>
  );
}
