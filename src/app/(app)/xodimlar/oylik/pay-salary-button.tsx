"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Pencil, X } from "lucide-react";
import MoneyInput from "@/components/money-input";
import { useDialog } from "@/components/use-dialog";
import Select from "@/components/select";

interface EmployeeOpt {
  id: string;
  name: string;
  position: string | null;
}

interface AccountOpt {
  id: string;
  name: string;
  currency: string;
}

interface EditingEntry {
  id: string;
  employeeId: string;
  accountId: string;
  period: string;
  amount: number;
  note: string;
}

function currentPeriod(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export default function PaySalaryButton({
  employees,
  accounts,
  editing,
}: {
  employees: EmployeeOpt[];
  accounts: AccountOpt[];
  // Berilsa — tugma kichik "tahrirlash" belgisi bo'lib chiqadi va mavjud
  // yozuvni PUT bilan yangilaydi; berilmasa — odatdagi "Oylik to'lash".
  editing?: EditingEntry;
}) {
  const router = useRouter();
  const { alert, Dialog } = useDialog();
  const [open, setOpen] = useState(false);
  const [employeeId, setEmployeeId] = useState(editing?.employeeId ?? "");
  const [accountId, setAccountId] = useState(editing?.accountId ?? "");
  const [period, setPeriod] = useState(editing?.period ?? currentPeriod());
  const [amountText, setAmountText] = useState(
    editing ? String(editing.amount) : ""
  );
  const [note, setNote] = useState(editing?.note ?? "");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  function reset() {
    if (editing) return; // tahrirlash rejimida qiymatlar saqlanib qoladi
    setEmployeeId("");
    setAccountId("");
    setPeriod(currentPeriod());
    setAmountText("");
    setNote("");
    setError("");
  }

  async function submit() {
    if (!employeeId) return setError("Xodimni tanlang");
    if (!accountId) return setError("Hisobni tanlang");
    const amount = Number(amountText);
    if (!amount || amount <= 0) return setError("Summani kiriting");
    setLoading(true);
    setError("");
    try {
      const res = await fetch(
        editing ? `/api/xodimlar/oylik/${editing.id}` : "/api/xodimlar/oylik",
        {
          method: editing ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            employeeId,
            accountId,
            period,
            amount,
            note: note.trim() || undefined,
          }),
        }
      );
      const data = await res.json();
      if (!data.ok) {
        setError(data.error?.message ?? "Xatolik yuz berdi");
        return;
      }
      setOpen(false);
      reset();
      router.refresh();
      if (data.data?.warning) alert(data.data.warning);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      {editing ? (
        <button
          onClick={() => setOpen(true)}
          className="p-1.5 rounded-lg hover:bg-gray-100 text-ink-soft hover:text-primary"
          title="Tahrirlash"
        >
          <Pencil size={14} />
        </button>
      ) : (
        <button
          onClick={() => setOpen(true)}
          className="btn-primary"
        >
          <Plus size={16} /> Oylik to'lash
        </button>
      )}

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f172a]/60 backdrop-blur-xs p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="bg-panel rounded-2xl p-6 max-w-sm w-full shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold">
                {editing ? "Oylikni tahrirlash" : "Oylik / avans to'lash"}
              </h3>
              <button
                onClick={() => setOpen(false)}
                className="p-1 rounded-lg hover:bg-gray-100 text-ink-soft"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-ink-soft mb-1">
                  Xodim
                </label>
                <Select
                  value={employeeId}
                  onChange={setEmployeeId}
                  placeholder="— tanlang —"
                  options={employees.map((e) => ({
                    value: e.id,
                    label: e.name + (e.position ? ` — ${e.position}` : ""),
                  }))}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-ink-soft mb-1">Oy</label>
                <input
                  type="month"
                  value={period}
                  onChange={(e) => setPeriod(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-border bg-panel text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-ink-soft mb-1">
                  Qaysi hisobdan
                </label>
                <Select
                  value={accountId}
                  onChange={setAccountId}
                  placeholder="— tanlang —"
                  options={accounts.map((a) => ({
                    value: a.id,
                    label: `${a.name} (${a.currency})`,
                  }))}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-ink-soft mb-1">
                  Summa
                </label>
                <MoneyInput
                  value={amountText}
                  onChange={setAmountText}
                  placeholder="0"
                  className="w-full px-3 py-2 rounded-xl border border-border bg-panel text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-ink-soft mb-1">
                  Izoh
                </label>
                <div className="flex gap-1.5 mb-1.5">
                  <button
                    type="button"
                    onClick={() => setNote("Oylik")}
                    className="px-2.5 py-1 rounded-lg border border-border text-xs font-semibold hover:bg-gray-50"
                  >
                    Oylik
                  </button>
                  <button
                    type="button"
                    onClick={() => setNote("Avans")}
                    className="px-2.5 py-1 rounded-lg border border-border text-xs font-semibold hover:bg-gray-50"
                  >
                    Avans
                  </button>
                </div>
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Masalan: Oylik + KPI"
                  className="w-full px-3 py-2 rounded-xl border border-border bg-panel text-sm"
                />
              </div>

              {error && <p className="text-sm text-danger">{error}</p>}
            </div>

            <button
              onClick={submit}
              disabled={loading}
              className="w-full mt-5 py-2.5 rounded-xl bg-primary text-white font-semibold hover:bg-primary-dark disabled:opacity-50"
            >
              {loading
                ? editing
                  ? "Saqlanmoqda..."
                  : "To'lanmoqda..."
                : editing
                  ? "Saqlash"
                  : "To'lash"}
            </button>
          </div>
        </div>
      )}
      {Dialog}
    </>
  );
}
