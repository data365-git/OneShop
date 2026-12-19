"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { UserCheck } from "lucide-react";
import { NativeSelect } from "@/components/select";
import { toast } from "@/components/toast";
import { inputClass, postJson } from "@/components/finance/ui";

/**
 * Mijozning mas'ul sotuvchisi. Sotuvchi/menejer faqat o'z mijozlarini ko'radi;
 * biriktirishni rahbar (clients.assign) qiladi. Mijoz ma'lumoti o'chmaydi.
 */
export default function OwnerPanel({
  clientId,
  ownerId,
  ownerName,
  owners,
  canAssign,
}: {
  clientId: string;
  ownerId: string | null;
  ownerName: string | null;
  owners: { id: string; name: string }[];
  canAssign: boolean;
}) {
  const router = useRouter();
  const [value, setValue] = useState(ownerId ?? "");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const dirty = value !== (ownerId ?? "");

  async function save() {
    if (busyRef.current || !dirty) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await postJson(`/api/counterparties/${encodeURIComponent(clientId)}/owner`, { ownerId: value || null }, "PUT");
      toast.success(value ? "Mijoz sotuvchiga biriktirildi" : "Biriktirish olib tashlandi");
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Xatolik");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="panel p-5" data-section="client-owner">
      <h2 className="font-bold text-[15px] mb-3 flex items-center gap-2">
        <UserCheck size={16} aria-hidden className="text-ink-soft" /> Mas&apos;ul sotuvchi
      </h2>
      {canAssign ? (
        <div className="flex flex-wrap items-center gap-2">
          <NativeSelect value={value} onChange={(e) => setValue(e.target.value)} className={`${inputClass} flex-1 min-w-40`} aria-label="Mas'ul sotuvchi" disabled={busy}>
            <option value="">Biriktirilmagan</option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </NativeSelect>
          <button type="button" className="btn-primary" onClick={save} disabled={!dirty || busy} aria-busy={busy}>
            Saqlash
          </button>
        </div>
      ) : (
        <p className="text-[13px]">{ownerName ?? <span className="text-ink-soft">Biriktirilmagan</span>}</p>
      )}
      {canAssign && <p className="text-[11px] text-ink-soft mt-2">Sotuvchi faqat o&apos;ziga biriktirilgan mijozlarni ko&apos;radi.</p>}
    </div>
  );
}
