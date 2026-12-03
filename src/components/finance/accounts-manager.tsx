"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Plus, Pencil, Archive, ArchiveRestore, Trash2, ArrowUp, ArrowDown, Scale, Wallet, Landmark } from "lucide-react";
import { cn, formatMoney } from "@/lib/utils";
import Select from "@/components/select";
import MoneyInput from "@/components/money-input";
import { useDialog } from "@/components/use-dialog";
import { accountTypeLabel } from "@/lib/labels";
import { Overlay } from "./modals";
import { Field, inputClass, postJson, COLOR_NAMES, COLOR_DOT } from "./ui";

export interface ManagedAccount {
  id: string;
  name: string;
  type: "CASH" | "BANK";
  currency: string;
  balanceCache: number;
  openingBalance: number;
  isActive: boolean;
  accountNumber: string | null;
  color: string | null;
  groupName: string | null;
  notes: string | null;
  sortOrder: number;
  usage: number;
}

interface Draft {
  id?: string;
  name: string;
  type: "CASH" | "BANK";
  currency: string;
  opening: string;
  accountNumber: string;
  color: string;
  groupName: string;
  notes: string;
}

const EMPTY: Draft = { name: "", type: "CASH", currency: "UZS", opening: "", accountNumber: "", color: "", groupName: "", notes: "" };

// Hisoblar: guruhlar, tartib, tahrir, arxiv, balansni to'g'rilash va
// ishlatilgan hisobni faqat arxivlash yoki operatsiyalarini shu valyutadagi
// boshqa hisobga ko'chirib o'chirish. Operatsiyalarni o'chiradigan yo'l YO'Q.
export default function AccountsManager({
  accounts,
  canManage,
}: {
  accounts: ManagedAccount[];
  canManage: boolean;
}) {
  const router = useRouter();
  const { confirm, alert, Dialog } = useDialog();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<ManagedAccount | null>(null);
  const [reassignTo, setReassignTo] = useState("");
  const [adjusting, setAdjusting] = useState<ManagedAccount | null>(null);
  const [actual, setActual] = useState("");
  const [adjustNote, setAdjustNote] = useState("");

  const groups = [...new Set(accounts.map((a) => a.groupName).filter((g): g is string => !!g))].sort();
  const sorted = [...accounts].sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));

  async function act(fn: () => Promise<unknown>) {
    try {
      await fn();
      router.refresh();
      return true;
    } catch (e) {
      alert(e instanceof Error ? e.message : "Xatolik");
      return false;
    }
  }

  async function save() {
    if (!draft) return;
    if (!draft.name.trim()) return setErr("Nomini kiriting");
    setSaving(true);
    setErr("");
    try {
      const common = {
        name: draft.name.trim(),
        type: draft.type,
        accountNumber: draft.accountNumber.trim() || null,
        color: draft.color || null,
        groupName: draft.groupName.trim() || null,
        notes: draft.notes.trim() || null,
      };
      if (draft.id) {
        const cur = accounts.find((a) => a.id === draft.id);
        await postJson(
          `/api/accounts/${draft.id}`,
          { ...common, ...(cur && cur.usage === 0 && cur.currency !== draft.currency ? { currency: draft.currency } : {}) },
          "PATCH"
        );
      } else {
        await postJson("/api/accounts", { ...common, currency: draft.currency, openingBalance: Number(draft.opening) || 0 });
      }
      setDraft(null);
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Xatolik");
    } finally {
      setSaving(false);
    }
  }

  async function move(a: ManagedAccount, dir: -1 | 1) {
    const list = sorted.filter((x) => x.isActive === a.isActive);
    const i = list.findIndex((x) => x.id === a.id);
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    await act(() => Promise.all(next.map((x, k) => (x.sortOrder === k ? null : postJson(`/api/accounts/${x.id}`, { sortOrder: k }, "PATCH")))));
  }

  async function startDelete(a: ManagedAccount) {
    if (a.usage === 0) {
      if (!(await confirm(`"${a.name}" hisobi o'chirilsinmi?`))) return;
      await act(() => postJson(`/api/accounts/${a.id}`, undefined, "DELETE"));
      return;
    }
    setReassignTo("");
    setDeleting(a);
  }

  const reassignOptions = deleting
    ? accounts.filter((x) => x.id !== deleting.id && x.isActive && x.currency === deleting.currency)
    : [];

  return (
    <div>
      {Dialog}
      <div className="flex justify-end mb-3">
        <button
          onClick={() => {
            setErr("");
            setDraft({ ...EMPTY });
          }}
          className="inline-flex items-center gap-1.5 h-9 px-3.5 text-sm font-semibold rounded-xl bg-primary text-white hover:bg-primary-dark"
        >
          <Plus size={15} /> Yangi hisob
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-ink-soft uppercase border-b border-border">
              <th className="text-left px-3 py-2">Hisob</th>
              <th className="text-left px-3 py-2">Guruh</th>
              <th className="text-right px-3 py-2">Boshlang&apos;ich</th>
              <th className="text-right px-3 py-2">Balans</th>
              <th className="text-left px-3 py-2">Holat</th>
              <th className="text-right px-3 py-2">Amallar</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((a) => (
              <tr key={a.id} className={cn("border-b border-border/50", !a.isActive && "opacity-60")}>
                <td className="px-3 py-2.5">
                  <Link href={`/moliya/hisoblar/${a.id}`} className="flex items-center gap-2 font-semibold hover:text-primary">
                    <span className={cn("w-7 h-7 rounded-lg grid place-items-center text-white shrink-0", COLOR_DOT[a.color ?? ""] ?? "bg-indigo-500")}>
                      {a.type === "BANK" ? <Landmark size={14} /> : <Wallet size={14} />}
                    </span>
                    <span>
                      {a.name}
                      <span className="block text-[11px] font-normal text-ink-soft">
                        {accountTypeLabel[a.type]} · {a.currency}
                        {a.accountNumber && ` · ${a.accountNumber}`} · {a.usage} ta operatsiya
                      </span>
                    </span>
                  </Link>
                </td>
                <td className="px-3 py-2.5 text-ink-soft">{a.groupName ?? "-"}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-ink-soft">{formatMoney(a.openingBalance, a.currency)}</td>
                <td className={cn("px-3 py-2.5 text-right tabular-nums font-bold", a.balanceCache < 0 && "text-danger")}>
                  {formatMoney(a.balanceCache, a.currency)}
                </td>
                <td className="px-3 py-2.5">
                  <span className={cn("chip text-[11px]", a.isActive ? "bg-emerald-50 text-emerald-700" : "bg-gray-100 text-gray-600")}>
                    {a.isActive ? "Faol" : "Arxivda"}
                  </span>
                </td>
                <td className="px-3 py-2.5">
                  <div className="flex items-center justify-end gap-0.5">
                    <button onClick={() => move(a, -1)} aria-label={`Yuqoriga: ${a.name}`} className="p-1.5 rounded-lg hover:bg-gray-100 text-ink-soft">
                      <ArrowUp size={14} />
                    </button>
                    <button onClick={() => move(a, 1)} aria-label={`Pastga: ${a.name}`} className="p-1.5 rounded-lg hover:bg-gray-100 text-ink-soft">
                      <ArrowDown size={14} />
                    </button>
                    {canManage && (
                      <button
                        onClick={() => {
                          setActual(String(a.balanceCache));
                          setAdjustNote("");
                          setAdjusting(a);
                        }}
                        title="Balansni to'g'rilash"
                        aria-label={`Balansni to'g'rilash: ${a.name}`}
                        className="p-1.5 rounded-lg hover:bg-gray-100 text-ink-soft"
                      >
                        <Scale size={14} />
                      </button>
                    )}
                    <button
                      onClick={() => {
                        setErr("");
                        setDraft({
                          id: a.id,
                          name: a.name,
                          type: a.type,
                          currency: a.currency,
                          opening: String(a.openingBalance),
                          accountNumber: a.accountNumber ?? "",
                          color: a.color ?? "",
                          groupName: a.groupName ?? "",
                          notes: a.notes ?? "",
                        });
                      }}
                      aria-label={`Tahrirlash: ${a.name}`}
                      className="p-1.5 rounded-lg hover:bg-gray-100 text-ink-soft"
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      onClick={() => act(() => postJson(`/api/accounts/${a.id}`, { isActive: !a.isActive }, "PATCH"))}
                      title={a.isActive ? "Arxivlash" : "Arxivdan qaytarish"}
                      aria-label={`${a.isActive ? "Arxivlash" : "Arxivdan qaytarish"}: ${a.name}`}
                      className="p-1.5 rounded-lg hover:bg-gray-100 text-ink-soft"
                    >
                      {a.isActive ? <Archive size={14} /> : <ArchiveRestore size={14} />}
                    </button>
                    <button onClick={() => startDelete(a)} aria-label={`O'chirish: ${a.name}`} className="p-1.5 rounded-lg hover:bg-danger/5 text-danger">
                      <Trash2 size={14} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {draft && (
        <Overlay
          title={draft.id ? "Hisobni tahrirlash" : "Yangi hisob"}
          onClose={() => setDraft(null)}
          size="max-w-md"
          footer={
            <div className="flex justify-end gap-2">
              <button onClick={() => setDraft(null)} className="px-4 py-2 rounded-xl border border-border text-sm font-semibold">
                Bekor qilish
              </button>
              <button onClick={save} disabled={saving} className="px-5 py-2 rounded-xl bg-primary text-white text-sm font-semibold disabled:opacity-50">
                {saving ? "Saqlanmoqda..." : "Saqlash"}
              </button>
            </div>
          }
        >
          <div className="space-y-3">
            <Field label="Nomi">
              <input autoFocus value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={inputClass} placeholder="Masalan: Asosiy kassa" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Turi">
                <Select
                  value={draft.type}
                  onChange={(v) => setDraft({ ...draft, type: v as "CASH" | "BANK" })}
                  options={[
                    { value: "CASH", label: "Kassa (naqd)" },
                    { value: "BANK", label: "Bank / karta" },
                  ]}
                />
              </Field>
              <Field label="Valyuta" hint={draft.id && (accounts.find((a) => a.id === draft.id)?.usage ?? 0) > 0 ? "Operatsiyasi bor - o'zgarmaydi" : undefined}>
                <Select
                  value={draft.currency}
                  onChange={(v) => setDraft({ ...draft, currency: v })}
                  disabled={!!draft.id && (accounts.find((a) => a.id === draft.id)?.usage ?? 0) > 0}
                  options={["UZS", "USD", "EUR", "RUB"].map((c) => ({ value: c, label: c }))}
                />
              </Field>
            </div>
            {!draft.id && (
              <Field label="Boshlang'ich qoldiq" hint="Hisob tizimga kiritilgan paytdagi haqiqiy pul. Keyin o'zgartirish - Balansni to'g'rilash orqali.">
                <MoneyInput value={draft.opening} onChange={(v) => setDraft({ ...draft, opening: v })} decimals={draft.currency !== "UZS"} className={inputClass} placeholder="0" />
              </Field>
            )}
            <Field label="Hisob raqami / terminal kodi">
              <input value={draft.accountNumber} onChange={(e) => setDraft({ ...draft, accountNumber: e.target.value })} className={inputClass} placeholder="ixtiyoriy" />
            </Field>
            <Field label="Guruh" hint="Masalan: Naqd, Bank hisoblari. Bir xil guruhdagilar birga ko'rinadi.">
              <input list="account-groups" value={draft.groupName} onChange={(e) => setDraft({ ...draft, groupName: e.target.value })} className={inputClass} placeholder="ixtiyoriy" />
              <datalist id="account-groups">
                {groups.map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
            </Field>
            <Field label="Rang">
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setDraft({ ...draft, color: "" })}
                  className={cn("px-2 h-7 rounded-lg border text-xs", !draft.color ? "border-primary text-primary" : "border-border text-ink-soft")}
                >
                  Avto
                </button>
                {COLOR_NAMES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={c}
                    onClick={() => setDraft({ ...draft, color: c })}
                    className={cn("w-7 h-7 rounded-lg", COLOR_DOT[c], draft.color === c && "ring-2 ring-offset-2 ring-primary")}
                  />
                ))}
              </div>
            </Field>
            <Field label="Izoh">
              <textarea value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} rows={2} className={inputClass} />
            </Field>
            {err && <p className="text-sm text-danger">{err}</p>}
          </div>
        </Overlay>
      )}

      {deleting && (
        <Overlay
          title={`"${deleting.name}" hisobini o'chirish`}
          onClose={() => setDeleting(null)}
          size="max-w-md"
          footer={
            <div className="flex flex-wrap justify-end gap-2">
              <button
                onClick={async () => {
                  if (await act(() => postJson(`/api/accounts/${deleting.id}`, { isActive: false }, "PATCH"))) setDeleting(null);
                }}
                className="px-4 py-2 rounded-xl border border-border text-sm font-semibold"
              >
                Faqat arxivlash
              </button>
              <button
                disabled={!reassignTo || !canManage}
                onClick={async () => {
                  if (await act(() => postJson(`/api/accounts/${deleting.id}?reassignTo=${reassignTo}`, undefined, "DELETE"))) setDeleting(null);
                }}
                className="px-4 py-2 rounded-xl bg-danger text-white text-sm font-semibold disabled:opacity-40"
              >
                Ko&apos;chirib o&apos;chirish
              </button>
            </div>
          }
        >
          <div className="space-y-3 text-sm">
            <p>
              Bu hisobda <b>{deleting.usage}</b> ta operatsiya bor. Ularni o&apos;chirib bo&apos;lmaydi: hisobni arxivlang yoki
              operatsiyalarini (boshlang&apos;ich qoldig&apos;i bilan) shu valyutadagi boshqa hisobga ko&apos;chiring.
            </p>
            {canManage ? (
              <Field label={`Qaysi hisobga ko'chirilsin (${deleting.currency})`}>
                <Select
                  value={reassignTo}
                  onChange={setReassignTo}
                  placeholder={reassignOptions.length ? "Hisobni tanlang" : "Shu valyutada boshqa faol hisob yo'q"}
                  options={reassignOptions.map((x) => ({ value: x.id, label: x.name }))}
                />
              </Field>
            ) : (
              <p className="text-xs text-ink-soft">Operatsiyalarni ko&apos;chirish uchun moliyani boshqarish ruxsati kerak.</p>
            )}
          </div>
        </Overlay>
      )}

      {adjusting && (
        <Overlay
          title="Balansni to'g'rilash"
          onClose={() => setAdjusting(null)}
          size="max-w-md"
          footer={
            <div className="flex justify-end gap-2">
              <button onClick={() => setAdjusting(null)} className="px-4 py-2 rounded-xl border border-border text-sm font-semibold">
                Bekor qilish
              </button>
              <button
                onClick={async () => {
                  if (
                    await act(() =>
                      postJson(`/api/accounts/${adjusting.id}/adjust`, { actualBalance: Number(actual) || 0, note: adjustNote.trim() || undefined })
                    )
                  )
                    setAdjusting(null);
                }}
                className="px-5 py-2 rounded-xl bg-primary text-white text-sm font-semibold"
              >
                To&apos;g&apos;rilash
              </button>
            </div>
          }
        >
          <div className="space-y-3">
            <p className="text-sm">
              <b>{adjusting.name}</b>: tizimdagi balans <b>{formatMoney(adjusting.balanceCache, adjusting.currency)}</b>. Haqiqatda qancha pul
              borligini kiriting - farq alohida &quot;Balansni to&apos;g&apos;rilash&quot; operatsiyasi bo&apos;lib yoziladi.
            </p>
            <Field label={`Haqiqiy qoldiq (${adjusting.currency})`}>
              <MoneyInput value={actual} onChange={setActual} decimals={adjusting.currency !== "UZS"} className={inputClass} />
            </Field>
            {Number(actual) - adjusting.balanceCache !== 0 && (
              <p className={cn("text-sm font-semibold", Number(actual) - adjusting.balanceCache > 0 ? "text-success" : "text-danger")}>
                Farq: {Number(actual) - adjusting.balanceCache > 0 ? "+" : ""}
                {formatMoney(Number(actual) - adjusting.balanceCache, adjusting.currency)}
              </p>
            )}
            <Field label="Sababi">
              <input value={adjustNote} onChange={(e) => setAdjustNote(e.target.value)} className={inputClass} placeholder="Masalan: inventarizatsiya" />
            </Field>
          </div>
        </Overlay>
      )}
    </div>
  );
}
