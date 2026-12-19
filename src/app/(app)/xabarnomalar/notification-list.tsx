"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCheck, Eraser, Mail, MailOpen, X, Trash2 } from "lucide-react";
import { cn, formatDateTime, relativeTime } from "@/lib/utils";
import { startNavProgress } from "@/components/nav-progress";
import { useDialog } from "@/components/use-dialog";
import { toast } from "@/components/toast";

export interface NotificationRowData {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  read: boolean;
  createdAt: string;
  /** Umumiy (hamma ko'radigan) bildirishnoma */
  shared: boolean;
}

const DOT: Record<string, string> = {
  DANGER: "bg-danger",
  WARNING: "bg-warning",
  SUCCESS: "bg-success",
  INFO: "bg-info",
};

async function call(url: string, method: string, body?: unknown): Promise<{ ok: boolean; message?: string }> {
  try {
    const res = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const d = await res.json().catch(() => null);
    if (!d?.ok) return { ok: false, message: d?.error?.message ?? "Xatolik yuz berdi" };
    return { ok: true };
  } catch {
    return { ok: false, message: "Tarmoq xatosi - aloqani tekshirib qaytadan urinib ko'ring" };
  }
}

export default function NotificationList({
  rows,
  unread,
  canDeleteShared,
}: {
  rows: NotificationRowData[];
  unread: number;
  canDeleteShared: boolean;
}) {
  const router = useRouter();
  const { confirm, Dialog } = useDialog();
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const refresh = () => startTransition(() => router.refresh());
  const fail = (message?: string) => toast.error(message ?? "Xatolik yuz berdi");

  async function open(n: NotificationRowData) {
    if (busy) return;
    setBusy(n.id);
    // Ochilganda o'qilgan deb belgilanadi (havola bo'lsa ham, bo'lmasa ham)
    if (!n.read) {
      const r = await call(`/api/xabarnomalar/${n.id}`, "PATCH", { read: true });
      if (!r.ok) {
        setBusy(null);
        return fail(r.message);
      }
    }
    if (n.link) {
      startNavProgress();
      router.push(n.link);
      return;
    }
    setBusy(null);
    refresh();
  }

  async function toggleRead(n: NotificationRowData) {
    setBusy(n.id);
    const r = await call(`/api/xabarnomalar/${n.id}`, "PATCH", { read: !n.read });
    setBusy(null);
    if (!r.ok) return fail(r.message);
    toast.success(n.read ? "O'qilmagan qilindi" : "O'qilgan qilindi");
    refresh();
  }

  async function remove(n: NotificationRowData, forAll = false) {
    const ok = await confirm(
      forAll
        ? `"${n.title}" umumiy bildirishnoma hamma xodimdan o'chiriladi. Qaytarib bo'lmaydi.`
        : n.shared
          ? `"${n.title}" faqat sizning ro'yxatingizdan olib tashlanadi, boshqa xodimlarda qoladi.`
          : `"${n.title}" bildirishnomasi o'chiriladi. Qaytarib bo'lmaydi.`,
      {
        title: forAll ? "Hamma uchun o'chirish" : "Bildirishnomani o'chirish",
        confirmLabel: forAll ? "Hamma uchun o'chirish" : "O'chirish",
        danger: true,
      }
    );
    if (!ok) return;
    setBusy(n.id);
    const r = await call(`/api/xabarnomalar/${n.id}${forAll ? "?all=1" : ""}`, "DELETE");
    setBusy(null);
    if (!r.ok) return fail(r.message);
    toast.success(forAll ? "Hamma uchun o'chirildi" : n.shared ? "Ro'yxatingizdan olib tashlandi" : "Bildirishnoma o'chirildi");
    refresh();
  }

  async function bulk(action: "read-all" | "clear-read") {
    if (action === "clear-read") {
      const ok = await confirm("Barcha o'qilgan bildirishnomalar sizning ro'yxatingizdan olib tashlanadi (umumiylari boshqa xodimlarda qoladi). Qaytarib bo'lmaydi.", {
        title: "O'qilganlarni tozalash",
        confirmLabel: "Tozalash",
      });
      if (!ok) return;
    }
    setBusy(action);
    const r = await call("/api/xabarnomalar/bulk", "POST", { action });
    setBusy(null);
    if (!r.ok) return fail(r.message);
    toast.success(action === "read-all" ? "Hammasi o'qilgan qilindi" : "O'qilganlar tozalandi");
    refresh();
  }

  const locked = pending || busy !== null;

  return (
    <div>
      {Dialog}
      <div className="flex items-center justify-end gap-2 px-4 py-2.5 border-b border-border" data-print-hide>
        {unread > 0 && (
          <button type="button" onClick={() => bulk("read-all")} disabled={locked} aria-busy={busy === "read-all"} className="btn-soft h-8 px-3 text-xs">
            <CheckCheck size={14} aria-hidden /> Hammasini o&apos;qilgan qilish
          </button>
        )}
        <button type="button" onClick={() => bulk("clear-read")} disabled={locked} aria-busy={busy === "clear-read"} className="btn-soft h-8 px-3 text-xs">
          <Eraser size={14} aria-hidden /> O&apos;qilganlarni tozalash
        </button>
      </div>
      <table className="w-full text-[13px]" data-page-table="xabarnomalar">
        <thead className="sr-only">
          <tr>
            <th>Sarlavha</th>
            <th>Matn</th>
            <th>Vaqt</th>
            <th data-noexport>Amal</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((n) => (
            <tr
              key={n.id}
              onClick={(e) => {
                if ((e.target as HTMLElement).closest("button")) return;
                open(n);
              }}
              onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && open(n)}
              tabIndex={0}
              role="link"
              aria-busy={busy === n.id || undefined}
              className={cn(
                "cursor-pointer hover:bg-panel-2 transition-colors focus:outline-none focus-visible:bg-panel-2",
                !n.read && "bg-blue-50/40 dark:bg-blue-500/5",
                busy === n.id && "opacity-60 cursor-progress"
              )}
            >
              <td className={cn("pl-5 pr-2 py-3.5 w-4 align-top border-l-[3px]", n.read ? "border-l-transparent" : "border-l-primary")}>
                <span aria-hidden className={cn("block w-2 h-2 rounded-full mt-[5px]", DOT[n.type] ?? "bg-info", n.read && "opacity-40")} />
              </td>
              <td className="px-2 py-3.5 align-top">
                <span className={cn("block", n.read ? "font-medium text-ink-soft" : "font-bold text-ink")}>
                  {!n.read && <span className="sr-only">O&apos;qilmagan: </span>}
                  {n.title}
                </span>
                {n.body && <span className="block text-ink-soft mt-0.5 whitespace-pre-line">{n.body}</span>}
              </td>
              <td className="px-2 py-3.5 align-top text-xs text-ink-soft whitespace-nowrap tabular-nums" title={formatDateTime(n.createdAt)}>
                {relativeTime(n.createdAt)}
              </td>
              <td className="pl-2 pr-4 py-3 align-top text-right whitespace-nowrap" data-noexport>
                <button
                  type="button"
                  onClick={() => toggleRead(n)}
                  disabled={locked}
                  className="size-8 inline-grid place-items-center rounded-lg hover:bg-panel text-ink-soft hover:text-ink disabled:opacity-40"
                  title={n.read ? "O'qilmagan qilish" : "O'qilgan qilish"}
                  aria-label={n.read ? "O'qilmagan qilish" : "O'qilgan qilish"}
                >
                  {n.read ? <Mail size={15} aria-hidden /> : <MailOpen size={15} aria-hidden />}
                </button>
                <button
                  type="button"
                  onClick={() => remove(n)}
                  disabled={locked}
                  className="size-8 inline-grid place-items-center rounded-lg hover:bg-panel text-ink-soft hover:text-danger disabled:opacity-40"
                  title={n.shared ? "Mendan olib tashlash" : "O'chirish"}
                  aria-label={n.shared ? "Mendan olib tashlash" : "O'chirish"}
                >
                  <X size={15} aria-hidden />
                </button>
                {n.shared && canDeleteShared && (
                  <button
                    type="button"
                    onClick={() => remove(n, true)}
                    disabled={locked}
                    className="ml-2 pl-2 border-l border-border h-8 inline-flex items-center gap-1 text-xs font-semibold text-ink-soft hover:text-danger disabled:opacity-40"
                    title="Hamma xodimdan o'chiradi"
                  >
                    <Trash2 size={14} aria-hidden /> Hamma uchun
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
