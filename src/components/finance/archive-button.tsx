"use client";

import { Archive, ArchiveRestore } from "lucide-react";
import { cn } from "@/lib/utils";

// Faqat ikonka tushunarsiz edi (oddiy kulrang quti) - shuning uchun yozuvli
// va rangli tugma: arxivlash - sariq, arxivdan qaytarish - yashil.
export default function ArchiveButton({
  archived,
  name,
  onClick,
  compact,
}: {
  archived: boolean;
  name: string;
  onClick: () => void;
  compact?: boolean;
}) {
  const label = archived ? "Qaytarish" : "Arxivlash";
  const full = archived ? "Arxivdan qaytarish" : "Arxivlash";
  const Icon = archived ? ArchiveRestore : Archive;
  return (
    <button
      type="button"
      onClick={onClick}
      title={`${full} (tarixda qoladi, ro'yxatdan yashiriladi)`}
      aria-label={`${full}: ${name}`}
      className={cn(
        "inline-flex items-center gap-1 rounded-lg font-semibold whitespace-nowrap transition-colors",
        compact ? "px-1.5 py-0.5 text-[11px]" : "px-2 py-1 text-xs",
        archived
          ? "bg-success/10 text-success hover:bg-success/20"
          : "bg-amber-500/10 text-amber-700 hover:bg-amber-500/20 dark:text-amber-300"
      )}
    >
      <Icon size={compact ? 12 : 14} />
      {label}
    </button>
  );
}
