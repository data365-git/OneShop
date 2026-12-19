"use client";

import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { WarehouseFormModal } from "../sozlamalar/warehouses-manager";

/** "Yangi filial" - Sozlamalarga o'tmasdan shu yerning o'zida oyna ochadi */
export function NewWarehouseButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-soft" onClick={() => setOpen(true)}>
        <Plus size={16} aria-hidden /> Yangi filial
      </button>
      <WarehouseFormModal open={open} onClose={() => setOpen(false)} />
    </>
  );
}

export function EditWarehouseButton({ warehouse }: { warehouse: { id: string; name: string; address: string | null; isActive: boolean } }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-soft" onClick={() => setOpen(true)}>
        <Pencil size={14} aria-hidden /> Tahrirlash
      </button>
      <WarehouseFormModal open={open} onClose={() => setOpen(false)} warehouse={warehouse} />
    </>
  );
}
