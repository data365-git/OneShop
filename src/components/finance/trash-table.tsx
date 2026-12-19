"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RotateCcw, Flame, Eraser } from "lucide-react";
import PageHeader from "@/components/page-header";
import { formatDate, formatDateTime, formatMoney, cn } from "@/lib/utils";
import { toast } from "@/components/toast";
import { useDialog } from "@/components/use-dialog";
import type { PaymentRow } from "@/lib/finance";
import { ReceiptModal } from "./modals";
import { CounterpartyLink, DirBadge, EntityLink, postJson } from "./ui";

// Korzina: "Tiklash" - yozuv ro'yxatga va ta'siri balansga qaytadi.
// "Butunlay o'chirish" va "Korzinani tozalash" - faqat finance.manage.
/** Sahifa sarlavhasi: «Korzinani tozalash» shu yerda (jadval ustida alohida qator emas) */
export function TrashHeader({
  count,
  filteredCount,
  filters,
  canManage,
}: {
  /** Korzinadagi hamma operatsiyalar */
  count: number;
  /** Faol filtrga mos operatsiyalar (filtr bo'lmasa - count) */
  filteredCount: number;
  /** Faol filtrlar: bo'sh bo'lmasa, tozalash faqat shularga tegadi */
  filters: { q?: string; dir?: string; from?: string; to?: string };
  canManage: boolean;
}) {
  const router = useRouter();
  const { confirm, Dialog } = useDialog();
  const [busy, setBusy] = useState(false);
  const isFiltered = !!(filters.q?.trim() || filters.dir || filters.from || filters.to);
  const target = isFiltered ? filteredCount : count;

  async function clear() {
    if (busy) return;
    const msg = isFiltered
      ? `Filtrga mos ${target} ta operatsiya butunlay o'chiriladi (korzinada jami ${count} ta). Ularni qaytarib bo'lmaydi.`
      : `Korzinadagi ${target} ta operatsiya butunlay o'chiriladi. Ularni qaytarib bo'lmaydi.`;
    if (!(await confirm(msg, { danger: true, title: "Korzinani tozalash", confirmLabel: `${target} tasini o'chirish` }))) return;
    setBusy(true);
    try {
      await postJson("/api/moliya/korzina", isFiltered ? { filters } : undefined, "DELETE");
      toast.success(`${target} ta operatsiya butunlay o'chirildi`);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Xatolik");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {Dialog}
      <PageHeader
        title="Korzina"
        subtitle={`O'chirilgan operatsiyalar: tiklash yoki butunlay o'chirish${count ? ` · ${count} ta` : ""}`}
        actions={
          canManage && count > 0 && target > 0 ? (
            <button type="button" disabled={busy} aria-busy={busy} onClick={clear} className="btn-soft text-danger">
              <Eraser size={15} aria-hidden /> {isFiltered ? `Filtrdagilarni tozalash (${target})` : `Korzinani tozalash (${target})`}
            </button>
          ) : undefined
        }
      />
    </>
  );
}

export default function TrashTable({
  rows,
  canWrite,
  canManage,
}: {
  rows: PaymentRow[];
  canWrite: boolean;
  canManage: boolean;
}) {
  const router = useRouter();
  const { confirm, alert, Dialog } = useDialog();
  const [busy, setBusy] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [viewing, setViewing] = useState<PaymentRow | null>(null);

  const allSelected = rows.length > 0 && rows.every((r) => selected.includes(r.id));
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const selectable = canWrite || canManage;

  async function run(id: string, fn: () => Promise<unknown>, done?: string) {
    setBusy(id);
    try {
      await fn();
      setSelected([]);
      if (done) toast.success(done);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Xatolik");
    } finally {
      setBusy(null);
    }
  }

  async function restoreSelected() {
    const blocked = rows.find((r) => selected.includes(r.id) && r.restoreBlock);
    if (blocked) return alert(`${blocked.number}: ${blocked.restoreBlock}`);
    if (!(await confirm(`${selected.length} ta operatsiya tiklansinmi? Ularning ta'siri hisoblar balansiga qaytadi.`, { title: "Tiklash", confirmLabel: "Tiklash" }))) return;
    await run("bulk", () => postJson("/api/moliya/tranzaksiya/restore-batch", { ids: selected }), `${selected.length} ta operatsiya tiklandi`);
  }

  async function purgeSelected() {
    if (
      !(await confirm(`${selected.length} ta operatsiya butunlay o'chirilsinmi? Ularni qaytarib bo'lmaydi.`, {
        danger: true,
        title: "Butunlay o'chirish",
        confirmLabel: "Butunlay o'chirish",
      }))
    )
      return;
    await run("bulk", () => postJson("/api/moliya/korzina", { ids: selected }), `${selected.length} ta operatsiya butunlay o'chirildi`);
  }

  return (
    <>
      {Dialog}
      {selected.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b border-border bg-accent-soft" role="toolbar" aria-label="Tanlangan operatsiyalar">
          <span className="text-sm font-semibold text-primary">{selected.length} ta tanlandi</span>
          {canWrite && (
            <button type="button" disabled={busy !== null} onClick={restoreSelected} className="btn-soft h-8 px-3 text-xs">
              <RotateCcw size={13} aria-hidden /> Tiklash
            </button>
          )}
          {canManage && (
            <button type="button" disabled={busy !== null} onClick={purgeSelected} className="btn-soft h-8 px-3 text-xs text-danger">
              <Flame size={13} aria-hidden /> Butunlay o&apos;chirish
            </button>
          )}
          <button type="button" onClick={() => setSelected([])} className="text-xs text-ink-soft hover:text-ink ml-auto">
            Tanlovni bekor qilish
          </button>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]" data-page-table="korzina">
          <thead>
            <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
              {selectable && (
                <th className="w-10 px-3 py-3" data-noexport>
                  <input
                    type="checkbox"
                    aria-label="Hammasini tanlash"
                    checked={allSelected}
                    onChange={() => setSelected(allSelected ? [] : rows.map((r) => r.id))}
                    className="size-[18px] align-middle cursor-pointer accent-[var(--color-primary)]"
                  />
                </th>
              )}
              <th className="text-left px-4 py-3">Raqam</th>
              <th className="text-left px-4 py-3">Tur</th>
              <th className="text-left px-4 py-3">Sana</th>
              <th className="text-left px-4 py-3">Hisob</th>
              <th className="text-left px-4 py-3">Kontragent / izoh</th>
              <th className="text-right px-4 py-3">Summa</th>
              <th className="text-left px-4 py-3">O&apos;chirilgan</th>
              <th className="text-right px-4 py-3">
                <span className="sr-only">Amallar</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} onClick={() => setViewing(r)} className="border-b border-border/50 cursor-pointer hover:bg-panel-2">
                {selectable && (
                  <td className="px-3 py-3" data-noexport onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      aria-label={`Tanlash: ${r.number}`}
                      checked={selected.includes(r.id)}
                      onChange={() => toggle(r.id)}
                      className="size-[18px] align-middle cursor-pointer accent-[var(--color-primary)]"
                    />
                  </td>
                )}
                <td className="px-4 py-3 text-xs font-semibold text-ink-soft whitespace-nowrap">{r.number}</td>
                <td className="px-4 py-3">
                  <DirBadge dir={r.dir} />
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-ink-soft">
                  {formatDate(r.dateOnly)} {r.time}
                </td>
                <td className="px-4 py-3">
                  {r.dir === "TRANSFER" ? (
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      {r.accountId ? <EntityLink href={`/moliya/hisoblar/${r.accountId}`}>{r.accountName}</EntityLink> : r.accountName} →{" "}
                      {r.targetAccountId ? <EntityLink href={`/moliya/hisoblar/${r.targetAccountId}`}>{r.targetAccountName}</EntityLink> : r.targetAccountName}
                    </span>
                  ) : r.accountId ? (
                    <EntityLink href={`/moliya/hisoblar/${r.accountId}`}>{r.accountName ?? "-"}</EntityLink>
                  ) : (
                    (r.accountName ?? "-")
                  )}
                </td>
                <td className="px-4 py-3 max-w-[260px]">
                  <p className="font-medium truncate">
                    {r.counterpartyName ? (
                      <CounterpartyLink id={r.counterpartyId} type={r.counterpartyType} name={r.counterpartyName} />
                    ) : (
                      (r.categoryName ?? "-")
                    )}
                    {r.orderId && r.orderNumber && (
                      <>
                        {" "}
                        <EntityLink href={`/buyurtmalar/${r.orderId}`} className="text-xs font-semibold text-primary">
                          {r.orderNumber}
                        </EntityLink>
                      </>
                    )}
                  </p>
                  {r.description && <p className="text-xs text-ink-soft truncate">{r.description}</p>}
                </td>
                <td className={cn("px-4 py-3 text-right font-bold whitespace-nowrap tabular-nums", r.dir === "IN" ? "text-success" : r.dir === "OUT" ? "text-danger" : "text-ink")}>
                  {r.dir === "IN" ? "+" : r.dir === "OUT" ? "-" : ""}
                  {formatMoney(r.amount, r.currency)}
                </td>
                <td className="px-4 py-3 text-xs">
                  <p className="text-ink">{formatDateTime(r.deletedAt)}</p>
                  <p className="text-ink-soft">{r.deletedByName ?? "-"}</p>
                  {r.deletedReason && <p className="text-ink-soft line-clamp-2 max-w-[260px]" title={r.deletedReason}>Sabab: {r.deletedReason}</p>}
                </td>
                <td className="px-4 py-3 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                  <div className="inline-flex items-center justify-end gap-1.5">
                    {canWrite && (
                      <button
                        type="button"
                        disabled={busy !== null || !!r.restoreBlock}
                        aria-busy={busy === r.id}
                        onClick={() =>
                          run(r.id, () => postJson(`/api/moliya/tranzaksiya/${r.id}/restore`), `${r.number} tiklandi - Tranzaksiyalar ro'yxatiga qaytdi`)
                        }
                        title={r.restoreBlock ?? "Tiklash"}
                        className="btn-soft h-8 px-2.5 text-xs"
                      >
                        <RotateCcw size={13} aria-hidden /> {busy === r.id ? "Bajarilmoqda..." : "Tiklash"}
                      </button>
                    )}
                    {canManage && (
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={async () => {
                          if (
                            !(await confirm(`${r.number} butunlay o'chiriladi. Uni qaytarib bo'lmaydi.`, {
                              danger: true,
                              title: "Butunlay o'chirish",
                              confirmLabel: "Butunlay o'chirish",
                            }))
                          )
                            return;
                          await run(r.id, () => postJson(`/api/moliya/tranzaksiya/${r.id}`, undefined, "DELETE"), `${r.number} butunlay o'chirildi`);
                        }}
                        aria-label={`Butunlay o'chirish: ${r.number}`}
                        className="btn-soft h-8 px-2.5 text-xs text-danger"
                      >
                        <Flame size={13} aria-hidden /> Butunlay o&apos;chirish
                      </button>
                    )}
                  </div>
                  {r.restoreBlock && <p className="text-[11px] text-ink-soft mt-1 max-w-[220px] ml-auto text-right whitespace-normal">{r.restoreBlock}</p>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {viewing && <ReceiptModal payment={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}

/** Filtr yoqilgan, lekin hech narsa topilmadi */
export function TrashNoMatch() {
  return (
    <div className="p-12 text-center">
      <h3 className="font-semibold text-ink">Filtr bo&apos;yicha hech narsa topilmadi</h3>
      <Link href="/moliya/korzina" className="btn-soft mt-4 inline-flex">
        Filtrni tozalash
      </Link>
    </div>
  );
}
