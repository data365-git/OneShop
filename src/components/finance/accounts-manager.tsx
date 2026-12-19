"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Plus, Pencil, Trash2, ArrowUp, ArrowDown, Scale, Wallet, Landmark, FolderDown, FolderUp, Check } from "lucide-react";
import PageHeader from "@/components/page-header";
import ListToolbar from "@/components/list-toolbar";
import RowMenu from "./row-menu";
import { signedMoney } from "./account-cards";
import { cn, formatMoney } from "@/lib/utils";
import Select from "@/components/select";
import MoneyInput from "@/components/money-input";
import { useDialog } from "@/components/use-dialog";
import { toast } from "@/components/toast";
import EmptyState from "@/components/empty-state";
import { accountTypeLabel } from "@/lib/labels";
import { Overlay } from "./modals";
import AdjustBalanceDialog from "./adjust-balance-dialog";
import { Field, inputClass, postJson, COLOR_NAMES, COLOR_DOT, COLOR_LABEL } from "./ui";
import type { ReactNode } from "react";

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
const ACCOUNT_SORTS = [
  { key: "order", label: "Qo'lda tartib (yuqoriga / pastga)" },
  { key: "name_asc", label: "Nom: A-Z" },
  { key: "name_desc", label: "Nom: Z-A" },
  { key: "balance_desc", label: "Balans: kattadan kichikka" },
  { key: "balance_asc", label: "Balans: kichikdan kattaga" },
  { key: "usage_desc", label: "Operatsiyalar soni: ko'pdan kamga" },
];

export default function AccountsManager({
  accounts,
  canManage,
  canAdjust = canManage,
  canWrite,
  header,
  children,
}: {
  accounts: ManagedAccount[];
  canManage: boolean;
  /** `finance.adjust` - balansni to'g'rilash (standart: canManage) */
  canAdjust?: boolean;
  /** `finance.write` - yozish tugmalari faqat shu ruxsat bilan ko'rinadi */
  canWrite: boolean;
  /** Berilsa - sahifa sarlavhasi shu yerda chiziladi va «Yangi hisob» unga chiqadi */
  header?: { title: string; subtitle?: string };
  /** Sarlavha bilan jadval orasidagi kontent (masalan hisob kartalari) */
  children?: ReactNode;
}) {
  const router = useRouter();
  const { confirm, Dialog } = useDialog();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<ManagedAccount | null>(null);
  const [reassignTo, setReassignTo] = useState("");
  const [adjusting, setAdjusting] = useState<ManagedAccount | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const saveRef = useRef(false);
  const movingRef = useRef(false);

  const sp = useSearchParams();
  const q = (sp.get("q") ?? "").trim().toLowerCase();
  const sortKey = sp.get("sort") ?? "order";
  const statusF = sp.get("status") ?? "";
  const curF = sp.get("cur") ?? "";
  const typeF = sp.get("type") ?? "";
  const filtersOn = !!(q || statusF || curF || typeF);

  const groups = [...new Set(accounts.map((a) => a.groupName).filter((g): g is string => !!g))].sort();
  // Qo'lda tartib (yuqoriga / pastga) uchun to'liq, filtrsiz ro'yxat
  const manual = [...accounts].sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  const sorted = manual
    .filter((a) => {
      if (statusF === "active" && !a.isActive) return false;
      if (statusF === "archived" && a.isActive) return false;
      if (curF && a.currency !== curF) return false;
      if (typeF && a.type !== typeF) return false;
      if (!q) return true;
      return [a.name, a.groupName ?? "", a.accountNumber ?? "", a.notes ?? ""].some((t) => t.toLowerCase().includes(q));
    })
    .sort((a, b) => {
      switch (sortKey) {
        case "name_asc":
          return a.name.localeCompare(b.name);
        case "name_desc":
          return b.name.localeCompare(a.name);
        case "balance_desc":
          return b.balanceCache - a.balanceCache;
        case "balance_asc":
          return a.balanceCache - b.balanceCache;
        case "usage_desc":
          return b.usage - a.usage;
        default:
          return 0; // `manual` allaqachon tartiblangan
      }
    });
  const canReorder = canWrite && sortKey === "order" && !filtersOn;

  // Hisob sahifasidan "?edit=<id>": shu hisobning tahrir oynasi darhol ochiladi
  const editId = sp.get("edit");
  const editedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!editId || !canWrite || editedRef.current === editId) return;
    const a = accounts.find((x) => x.id === editId);
    if (!a) return;
    editedRef.current = editId;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- havoladan kelgan hisobni bir marta ochish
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
  }, [editId, canWrite, accounts]);

  async function act(fn: () => Promise<unknown>, done?: string) {
    try {
      await fn();
      if (done) toast.success(done);
      router.refresh();
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Xatolik");
      return false;
    }
  }

  async function save() {
    if (!draft || saveRef.current) return;
    if (!draft.name.trim()) return setErr("Nomini kiriting");
    saveRef.current = true;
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
        const unused = !!cur && cur.usage === 0;
        await postJson(
          `/api/accounts/${draft.id}`,
          {
            ...common,
            ...(unused && cur.currency !== draft.currency ? { currency: draft.currency } : {}),
            ...(unused && Number(draft.opening) !== cur.openingBalance ? { openingBalance: Number(draft.opening) || 0 } : {}),
            // Turi (naqd / bank) operatsiya bo'lgach o'zgarmaydi
            ...(!unused ? { type: undefined } : {}),
          },
          "PATCH"
        );
      } else {
        await postJson("/api/accounts", { ...common, currency: draft.currency, openingBalance: Number(draft.opening) || 0 });
      }
      toast.success(draft.id ? `"${common.name}" hisobi saqlandi` : `"${common.name}" hisobi yaratildi`);
      setDraft(null);
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Xatolik");
    } finally {
      saveRef.current = false;
      setSaving(false);
    }
  }

  async function move(a: ManagedAccount, dir: -1 | 1) {
    const list = manual.filter((x) => x.isActive === a.isActive);
    const i = list.findIndex((x) => x.id === a.id);
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    if (movingRef.current) return;
    movingRef.current = true;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    try {
      await act(() => Promise.all(next.map((x, k) => (x.sortOrder === k ? null : postJson(`/api/accounts/${x.id}`, { sortOrder: k }, "PATCH")))));
    } finally {
      movingRef.current = false;
    }
  }

  async function toggleArchive(a: ManagedAccount) {
    if (a.isActive && Math.abs(a.balanceCache) > 0.009) {
      const ok = await confirm(
        `"${a.name}" hisobida ${formatMoney(a.balanceCache, a.currency)} qoldiq bor. Arxivlansa, bu pul jami balansga kirmaydi va yangi operatsiya yozib bo'lmaydi. Davom etilsinmi?`,
        { title: "Hisobni arxivlash", confirmLabel: "Arxivlash", danger: false }
      );
      if (!ok) return;
    }
    await act(() => postJson(`/api/accounts/${a.id}`, { isActive: !a.isActive }, "PATCH"), a.isActive ? `"${a.name}" arxivlandi` : `"${a.name}" arxivdan qaytarildi`);
  }

  async function startDelete(a: ManagedAccount) {
    if (a.usage === 0) {
      if (!(await confirm(`"${a.name}" hisobi o'chirilsinmi? Unda operatsiya yo'q.`, { title: "Hisobni o'chirish", confirmLabel: "O'chirish" }))) return;
      await act(() => postJson(`/api/accounts/${a.id}`, undefined, "DELETE"), `"${a.name}" hisobi o'chirildi`);
      return;
    }
    setReassignTo("");
    setDeleting(a);
  }

  const reassignOptions = deleting
    ? accounts.filter((x) => x.id !== deleting.id && x.isActive && x.currency === deleting.currency)
    : [];

  const newButton = !canWrite ? (
    <span className="chip bg-slate-100 text-slate-700">Faqat ko&apos;rish</span>
  ) : (
    <button
      type="button"
      onClick={() => {
        setErr("");
        setDraft({ ...EMPTY });
      }}
      className={header ? "btn-primary" : "btn-soft h-8 px-3 text-xs"}
    >
      <Plus size={15} aria-hidden /> Yangi hisob
    </button>
  );

  return (
    <div>
      {Dialog}
      {header ? (
        <PageHeader title={header.title} subtitle={header.subtitle} actions={newButton} />
      ) : (
        <div className="flex justify-end mb-3">{newButton}</div>
      )}
      {children}

      <ListToolbar
        searchPlaceholder="Hisob nomi, guruh yoki raqam..."
        selects={[
          { key: "status", label: "Holat", options: [{ value: "", label: "Hammasi" }, { value: "active", label: "Faol" }, { value: "archived", label: "Arxivda" }] },
          { key: "cur", label: "Valyuta", options: [{ value: "", label: "Hammasi" }, ...["UZS", "USD", "EUR", "RUB"].map((c) => ({ value: c, label: c }))] },
          { key: "type", label: "Turi", options: [{ value: "", label: "Hammasi" }, { value: "CASH", label: "Kassa (naqd)" }, { value: "BANK", label: "Bank / karta" }] },
        ]}
        settings={{ pageKey: "hisoblar", title: "Hisoblar", sorts: ACCOUNT_SORTS, defaultSort: "order" }}
      />

      <section className={cn(header && "panel overflow-hidden")}>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]" data-page-table="hisoblar">
          <thead>
            <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
              <th className="text-left px-4 py-3">Hisob</th>
              <th className="text-left px-4 py-3 hidden sm:table-cell">Guruh</th>
              <th className="text-right px-4 py-3 hidden sm:table-cell">Boshlang&apos;ich</th>
              <th className="text-right px-4 py-3">Balans</th>
              <th className="text-left px-4 py-3 hidden sm:table-cell">Holat</th>
              {canWrite && (
                <th className="text-right px-4 py-3">
                  <span className="sr-only">Amallar</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {sorted.length === 0 && (
              <tr>
                <td colSpan={6}>
                  <EmptyState
                    title={filtersOn ? undefined : "Hisoblar yo'q"}
                    message={filtersOn ? undefined : canWrite ? "Yuqoridagi \"Yangi hisob\" tugmasi bilan birinchi kassani qo'shing" : undefined}
                    resetHref={filtersOn ? "/moliya/hisoblar" : undefined}
                  />
                </td>
              </tr>
            )}
            {sorted.map((a) => (
              <tr key={a.id} className={cn("border-b border-border last:border-0 hover:bg-panel-2", !a.isActive && "opacity-60")}>
                <td className="px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <span className="w-8 h-8 rounded-xl grid place-items-center bg-blue-50 text-blue-600 shrink-0" aria-hidden>
                      {a.type === "BANK" ? <Landmark size={14} /> : <Wallet size={14} />}
                    </span>
                    <span className="min-w-0">
                      <Link href={`/moliya/hisoblar/${a.id}`} className="font-semibold hover:text-primary">
                        {a.name}
                      </Link>
                      <span className="block text-[11px] font-normal text-ink-soft">
                        {accountTypeLabel[a.type]} · {a.currency}
                        {a.accountNumber && ` · ${a.accountNumber}`} ·{" "}
                        <Link href={`/moliya/tranzaksiyalar?account=${a.id}`} className="underline-offset-2 hover:underline hover:text-primary">
                          {a.usage} ta operatsiya
                        </Link>
                      </span>
                    </span>
                  </div>
                </td>
                <td className="px-4 py-2.5 text-ink-soft hidden sm:table-cell">{a.groupName ?? "-"}</td>
                <td className="px-4 py-2.5 text-right tabular-nums text-ink-soft hidden sm:table-cell">{signedMoney(a.openingBalance, a.currency)}</td>
                <td className={cn("px-4 py-2.5 text-right tabular-nums font-bold whitespace-nowrap", a.balanceCache < 0 && "text-danger")}>
                  {signedMoney(a.balanceCache, a.currency)}
                </td>
                <td className="px-4 py-2.5 hidden sm:table-cell">
                  <span className={cn("chip text-[11px]", a.isActive ? "bg-emerald-50 text-emerald-700" : "bg-gray-100 text-gray-600")}>
                    {a.isActive ? "Faol" : "Arxivda"}
                  </span>
                </td>
                {canWrite && (
                <td className="px-4 py-2.5">
                  <div className="flex items-center justify-end gap-0.5">
                    <button
                      type="button"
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
                      title="Tahrirlash"
                      aria-label={`Tahrirlash: ${a.name}`}
                      className="w-8 h-8 grid place-items-center rounded-lg hover:bg-panel-2 text-ink-soft hover:text-ink"
                    >
                      <Pencil size={15} aria-hidden />
                    </button>
                    <RowMenu
                      label={a.name}
                      items={[
                        { label: "Yuqoriga", icon: <ArrowUp size={14} />, hidden: !canReorder, onClick: () => move(a, -1) },
                        { label: "Pastga", icon: <ArrowDown size={14} />, hidden: !canReorder, onClick: () => move(a, 1) },
                        {
                          label: "Balansni to'g'rilash",
                          icon: <Scale size={14} />,
                          hidden: !canAdjust,
                          onClick: () => setAdjusting(a),
                        },
                        {
                          label: a.isActive ? "Arxivlash" : "Arxivdan qaytarish",
                          icon: a.isActive ? <FolderDown size={14} /> : <FolderUp size={14} />,
                          onClick: () => toggleArchive(a),
                        },
                        { label: "O'chirish", icon: <Trash2 size={14} aria-hidden />, danger: true, onClick: () => startDelete(a) },
                      ]}
                    />
                  </div>
                </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      </section>

      {draft && (
        <Overlay
          title={draft.id ? "Hisobni tahrirlash" : "Yangi hisob"}
          onClose={() => setDraft(null)}
          size="max-w-md"
          busy={saving}
          onSubmit={save}
          error={err}
          footer={
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDraft(null)} disabled={saving} className="btn-soft">
                Bekor qilish
              </button>
              <button type="submit" aria-busy={saving} disabled={saving} className="btn-primary">
                Saqlash
              </button>
            </div>
          }
        >
          <div className="space-y-3">
            <Field label="Nomi" required>
              <input autoFocus value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={inputClass} placeholder="Masalan: Asosiy kassa" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Turi" hint={draft.id && (accounts.find((a) => a.id === draft.id)?.usage ?? 0) > 0 ? "Operatsiyasi bor - o'zgarmaydi" : undefined}>
                <Select
                  disabled={!!draft.id && (accounts.find((a) => a.id === draft.id)?.usage ?? 0) > 0}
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
            {(!draft.id || (accounts.find((a) => a.id === draft.id)?.usage ?? 0) === 0) && (
              <Field label="Boshlang'ich qoldiq" hint="Hisob tizimga kiritilgan paytdagi haqiqiy pul. Operatsiya paydo bo'lgach o'zgartirish - Balansni to'g'rilash orqali.">
                <MoneyInput value={draft.opening} onChange={(v) => setDraft({ ...draft, opening: v })} currency={draft.currency} allowNegative className={inputClass} placeholder="0" />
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
                  aria-pressed={!draft.color}
                  onClick={() => setDraft({ ...draft, color: "" })}
                  className={cn("px-2 h-8 rounded-lg border text-xs", !draft.color ? "border-primary text-primary" : "border-border text-ink-soft")}
                >
                  Avto
                </button>
                {COLOR_NAMES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={COLOR_LABEL[c] ?? c}
                    title={COLOR_LABEL[c] ?? c}
                    aria-pressed={draft.color === c}
                    onClick={() => setDraft({ ...draft, color: c })}
                    className={cn("w-8 h-8 rounded-lg grid place-items-center text-white", COLOR_DOT[c], draft.color === c && "ring-2 ring-offset-2 ring-primary")}
                  >
                    {draft.color === c && <Check size={14} aria-hidden />}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Izoh">
              <textarea value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} rows={2} className={inputClass} />
            </Field>
          </div>
        </Overlay>
      )}

      {deleting && (
        <Overlay
          title={`"${deleting.name}" hisobini o'chirish`}
          onClose={() => setDeleting(null)}
          size="max-w-md"
          busy={deleteBusy}
          footer={
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setDeleting(null)} disabled={deleteBusy} className="btn-soft">
                Bekor qilish
              </button>
              {canManage && (
                <button
                  type="button"
                  disabled={!reassignTo || deleteBusy}
                  aria-busy={deleteBusy}
                  onClick={async () => {
                    const to = reassignOptions.find((x) => x.id === reassignTo);
                    if (!to) return;
                    const ok = await confirm(
                      `${deleting.usage} ta operatsiya "${to.name}" hisobiga ko'chiriladi, "${deleting.name}" hisobi o'chiriladi. Bu amalni qaytarib bo'lmaydi.`,
                      { title: "Ko'chirib o'chirish", confirmLabel: "Ko'chirib o'chirish" }
                    );
                    if (!ok) return;
                    setDeleteBusy(true);
                    try {
                      if (await act(() => postJson(`/api/accounts/${deleting.id}?reassignTo=${reassignTo}`, undefined, "DELETE"), `${deleting.usage} ta operatsiya "${to.name}" hisobiga ko'chirildi, hisob o'chirildi`)) setDeleting(null);
                    } finally {
                      setDeleteBusy(false);
                    }
                  }}
                  className="btn-soft text-danger"
                >
                  <Trash2 size={14} aria-hidden /> Ko&apos;chirib o&apos;chirish
                </button>
              )}
              <button
                type="button"
                disabled={deleteBusy}
                onClick={async () => {
                  if (await act(() => postJson(`/api/accounts/${deleting.id}`, { isActive: false }, "PATCH"), `"${deleting.name}" arxivlandi`)) setDeleting(null);
                }}
                className="btn-primary"
              >
                <FolderDown size={14} aria-hidden /> Faqat arxivlash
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
        <AdjustBalanceDialog
          open
          onClose={() => setAdjusting(null)}
          account={{ id: adjusting.id, name: adjusting.name, currency: adjusting.currency, balance: adjusting.balanceCache }}
        />
      )}
    </div>
  );
}
