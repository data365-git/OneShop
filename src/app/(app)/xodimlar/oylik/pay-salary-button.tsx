"use client";

import { useId, useRef, useState } from "react";
import { RequiredMark } from "@/components/field";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import MoneyInput from "@/components/money-input";
import DatePicker from "@/components/date-picker";
import Modal from "@/components/modal";
import { useDialog } from "@/components/use-dialog";
import Select from "@/components/select";
import { callApi } from "@/components/staff/api-call";
import { toast } from "@/components/toast";
import { formatMoney } from "@/lib/utils";
import { fmtMonth } from "@/lib/date-format";

export interface EmployeeOpt {
  id: string;
  name: string;
  position: string | null;
  salaryCurrency: string;
}

export interface AccountOpt {
  id: string;
  name: string;
  currency: string;
}

export interface EditingEntry {
  id: string;
  employeeId: string;
  /** Bo'sh - eski yozuv, bog'liq tranzaksiyasi yo'q */
  accountId: string;
  period: string;
  amount: number;
  note: string;
  /** To'lov sanasi YYYY-MM-DD */
  date: string;
}

export interface PayPrefill {
  employeeId?: string;
  period?: string;
  amount?: number;
}

function currentPeriod(): string {
  const d = new Date(Date.now() + 5 * 3_600_000);
  return d.toISOString().slice(0, 7);
}

function periodOptions(selected: string) {
  const now = currentPeriod();
  const [y, m] = now.split("-").map(Number);
  const list = Array.from({ length: 24 }, (_, i) => new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7));
  if (selected && !list.includes(selected)) list.push(selected);
  return list.sort().reverse().map((p) => ({ value: p, label: fmtMonth(p) }));
}

const lbl = "block text-xs font-medium text-ink-soft mb-1";
const input = "w-full px-3 py-2 rounded-xl border border-border bg-panel text-sm";

/** Oylik to'lash / tahrirlash oynasi (Modal) */
export function PayrollModal({
  employees,
  accounts,
  editing,
  prefill,
  onClose,
}: {
  employees: EmployeeOpt[];
  accounts: AccountOpt[];
  editing?: EditingEntry;
  prefill?: PayPrefill;
  onClose: () => void;
}) {
  const router = useRouter();
  const { alert, Dialog } = useDialog();
  const [employeeId, setEmployeeId] = useState(editing?.employeeId ?? prefill?.employeeId ?? "");
  // Yagona mos hisob (xodim valyutasida yoki umuman bitta) - oldindan tanlanadi
  const [accountId, setAccountId] = useState(() => {
    if (editing) return editing.accountId;
    if (accounts.length === 1) return accounts[0].id;
    const cur = employees.find((e) => e.id === (prefill?.employeeId ?? ""))?.salaryCurrency;
    const match = cur ? accounts.filter((a) => a.currency === cur) : [];
    return match.length === 1 ? match[0].id : "";
  });
  const [period, setPeriod] = useState(editing?.period ?? prefill?.period ?? currentPeriod());
  const [amountText, setAmountText] = useState(editing ? String(editing.amount) : prefill?.amount ? String(prefill.amount) : "");
  const [date, setDate] = useState(editing?.date ?? "");
  const [note, setNote] = useState(editing?.note ?? "");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const busyRef = useRef(false);
  const uid = useId();
  const fid = (k: string) => `${uid}-${k}`;

  const legacy = !!editing && !editing.accountId;
  const emp = employees.find((e) => e.id === employeeId);
  const acc = accounts.find((a) => a.id === accountId);
  const mismatch = emp && acc && emp.salaryCurrency !== acc.currency;

  async function submit() {
    if (busyRef.current) return;
    if (!employeeId) return setError("Xodimni tanlang");
    if (!accountId && !legacy) return setError("Hisobni tanlang");
    const amount = Number(amountText);
    if (!amount || amount <= 0) return setError("Summani kiriting");
    busyRef.current = true;
    setLoading(true);
    setError("");
    const r = await callApi<{ warning?: string }>(
      editing ? `/api/xodimlar/oylik/${encodeURIComponent(editing.id)}` : "/api/xodimlar/oylik",
      editing ? "PUT" : "POST",
      { employeeId, accountId: accountId || undefined, period, amount, date: date || null, note: note.trim() || undefined }
    );
    busyRef.current = false;
    setLoading(false);
    if (!r.ok) return setError(r.message);
    toast.success(editing ? "Oylik yozuvi saqlandi" : `${emp?.name ?? "Xodim"}: ${formatMoney(amount, acc?.currency ?? emp?.salaryCurrency ?? "UZS")} to'landi`);
    onClose();
    router.refresh();
    if (r.data?.warning) alert(r.data.warning);
  }

  return (
    <>
      <Modal
        open
        onClose={onClose}
        title={editing ? "Oylikni tahrirlash" : "Oylik / avans to'lash"}
        size="sm"
        onSubmit={submit}
        busy={loading}
        dirty={amountText !== (editing ? String(editing.amount) : prefill?.amount ? String(prefill.amount) : "") || note !== (editing?.note ?? "")}
        footer={
          <>
            {error && (
              <p role="alert" className="mr-auto self-center text-sm text-danger">
                {error}
              </p>
            )}
            <button type="button" onClick={onClose} disabled={loading} className="btn-soft">
              Bekor qilish
            </button>
            <button type="submit" disabled={loading} aria-busy={loading} className="btn-primary">
              {editing ? "Saqlash" : "To'lash"}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label htmlFor={fid("emp")} className={lbl}>Xodim<RequiredMark /></label>
            <Select
              id={fid("emp")}
              value={employeeId}
              onChange={setEmployeeId}
              placeholder="Tanlang"
              options={employees.map((e) => ({ value: e.id, label: e.name + (e.position ? ` - ${e.position}` : "") }))}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={fid("period")} className={lbl}>Qaysi oy uchun</label>
              <Select id={fid("period")} value={period} onChange={setPeriod} options={periodOptions(period)} />
            </div>
            <div>
              <label htmlFor={fid("date")} className={lbl}>To&apos;lov sanasi</label>
              <DatePicker id={fid("date")} value={date} onChange={setDate} placeholder="Bugun" />
            </div>
          </div>

          <div>
            <label htmlFor={fid("acc")} className={lbl}>Qaysi hisobdan<RequiredMark /></label>
            <Select
              id={fid("acc")}
              value={accountId}
              onChange={setAccountId}
              placeholder={legacy ? "Bog'liq hisob yo'q" : "Tanlang"}
              options={accounts.map((a) => ({ value: a.id, label: `${a.name} (${a.currency})` }))}
            />
            {legacy && (
              <p className="text-[11px] text-ink-soft mt-1">
                Bu eski yozuv - unga bog&apos;liq tranzaksiya topilmadi, hisobni tanlasangiz ham balans o&apos;zgarmaydi.
              </p>
            )}
            {mismatch && (
              <p className="text-[11px] text-warning mt-1">
                Diqqat: xodim oyligi {emp!.salaryCurrency}da, hisob esa {acc!.currency}da.
              </p>
            )}
          </div>

          <div>
            <label htmlFor={fid("amount")} className={lbl}>Summa{acc ? ` (${acc.currency})` : ""}<RequiredMark /></label>
            <MoneyInput id={fid("amount")} value={amountText} onChange={setAmountText} placeholder="0" decimals={!!acc && acc.currency !== "UZS"} className={input} />
          </div>

          <div>
            <label htmlFor={fid("note")} className={lbl}>Izoh</label>
            <div className="flex gap-1.5 mb-1.5">
              <button type="button" onClick={() => setNote("Oylik")} className="px-2.5 py-1.5 min-h-8 rounded-lg border border-border text-xs font-semibold hover:bg-panel-2">
                Oylik
              </button>
              <button type="button" onClick={() => setNote("Avans")} className="px-2.5 py-1.5 min-h-8 rounded-lg border border-border text-xs font-semibold hover:bg-panel-2">
                Avans
              </button>
            </div>
            <input id={fid("note")} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Masalan: Oylik + KPI" className={input} />
          </div>

        </div>
      </Modal>
      {Dialog}
    </>
  );
}

/** "Oylik to'lash" tugmasi (sarlavhada, xodim profilida, qoldiq jadvalida) */
export default function PaySalaryButton({
  employees,
  accounts,
  prefill,
  label = "Oylik to'lash",
  variant = "primary",
}: {
  employees: EmployeeOpt[];
  accounts: AccountOpt[];
  prefill?: PayPrefill;
  label?: string;
  variant?: "primary" | "soft" | "small";
}) {
  const [open, setOpen] = useState(false);
  const cls = variant === "primary" ? "btn-primary" : variant === "soft" ? "btn-soft" : "btn-soft h-8 px-3 text-xs";
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cls}>
        <Plus size={variant === "small" ? 14 : 16} aria-hidden /> {label}
      </button>
      {open && <PayrollModal employees={employees} accounts={accounts} prefill={prefill} onClose={() => setOpen(false)} />}
    </>
  );
}
