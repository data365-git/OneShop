"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { StickyNote, Trash2 } from "lucide-react";
import { useDialog } from "@/components/use-dialog";
import { callApi } from "@/components/staff/api-call";
import { toast } from "@/components/toast";

export interface PartyNote {
  id: string;
  text: string;
  createdAt: string;
  createdBy: string | null;
}

/** Kontragent izohlari: qo'shish va o'chirish (panel doim ko'rinadi) */
export default function PartyNotes({ partyId, notes, canWrite }: { partyId: string; notes: PartyNote[]; canWrite: boolean }) {
  const router = useRouter();
  const { confirm, Dialog } = useDialog();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  async function add() {
    if (!text.trim() || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const r = await callApi(`/api/counterparties/${encodeURIComponent(partyId)}/notes`, "POST", { text });
    busyRef.current = false;
    setBusy(false);
    if (!r.ok) return toast.error(r.message);
    setText("");
    toast.success("Izoh qo'shildi");
    router.refresh();
  }

  async function remove(n: PartyNote) {
    const ok = await confirm(`Izoh o'chirilsinmi?\n\n«${n.text.slice(0, 120)}»`, { title: "Izohni o'chirish", confirmLabel: "O'chirish" });
    if (!ok || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const r = await callApi(`/api/counterparties/${encodeURIComponent(partyId)}/notes/${encodeURIComponent(n.id)}`, "DELETE");
    busyRef.current = false;
    setBusy(false);
    if (!r.ok) return toast.error(r.message);
    toast.success("Izoh o'chirildi");
    router.refresh();
  }

  return (
    <div className="panel p-5">
      <h3 className="font-bold text-[15px] mb-3 flex items-center gap-2">
        <StickyNote size={16} className="text-primary" /> Izohlar ({notes.length})
      </h3>
      {canWrite && (
        <div className="flex gap-2 mb-3">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && add()}
            aria-label="Izoh"
            placeholder="Izoh yozing…"
            maxLength={2000}
            className="flex-1 px-3 py-2 rounded-xl border border-border bg-panel text-[13px]"
          />
          <button type="button" onClick={add} disabled={busy || !text.trim()} aria-busy={busy} className="btn-soft">
            Qo&apos;shish
          </button>
        </div>
      )}
      {notes.length === 0 ? (
        <p className="text-[13px] text-ink-soft">Hozircha izoh yo&apos;q</p>
      ) : (
        <ul className="space-y-2">
          {notes.map((n) => (
            <li key={n.id} className="text-[13px] p-2 rounded-lg border border-border flex items-start gap-2">
              <div className="flex-1 min-w-0">
                <p className="whitespace-pre-wrap break-words">{n.text}</p>
                <p className="text-xs text-ink-soft mt-1">
                  {n.createdAt}
                  {n.createdBy ? ` - ${n.createdBy}` : ""}
                </p>
              </div>
              {canWrite && (
                <button
                  type="button"
                  onClick={() => remove(n)}
                  disabled={busy}
                  aria-label="Izohni o'chirish"
                  className="size-8 grid place-items-center rounded-lg text-ink-soft hover:text-danger hover:bg-panel-2 disabled:opacity-50"
                >
                  <Trash2 size={14} aria-hidden />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {Dialog}
    </div>
  );
}
