"use client";

import { FolderDown, FolderUp } from "lucide-react";
import { cn } from "@/lib/utils";

// Oddiy "Archive" ikonkasi (qopqoqli quti) arxivga o'xshamas edi - shuning
// uchun papka: arxivlash - papkaga tushirish, qaytarish - papkadan chiqarish.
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
  const label = archived ? "Arxivdan qaytarish" : "Arxivlash";
  const Icon = archived ? FolderUp : FolderDown;
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={`${label}: ${name}`}
      className={cn(
        "rounded-lg text-ink-soft transition-colors",
        compact ? "p-1" : "p-1.5",
        archived ? "hover:bg-success/10 hover:text-success" : "hover:bg-amber-500/10 hover:text-amber-700 dark:hover:text-amber-300"
      )}
    >
      <Icon size={compact ? 14 : 16} />
    </button>
  );
}
