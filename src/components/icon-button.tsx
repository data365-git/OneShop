import Link from "next/link";
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { cn } from "@/lib/utils";

type Tone = "default" | "primary" | "danger" | "sidebar";
type Size = "sm" | "md" | "lg";

const tones: Record<Tone, string> = {
  default: "border-border bg-panel text-ink-soft hover:text-ink hover:bg-panel-2",
  primary: "border-primary/30 bg-panel text-primary hover:bg-accent-soft",
  danger: "border-danger/30 bg-panel text-danger hover:bg-danger/10",
  sidebar: "border-sidebar-border bg-transparent text-sidebar-ink hover:bg-sidebar-hover hover:text-white",
};
const sizes: Record<Size, string> = {
  sm: "w-8 h-8 rounded-[10px]",
  md: "w-10 h-10 rounded-xl",
  lg: "w-[42px] h-[42px] rounded-xl",
};

interface Common {
  /** Ikonka (lucide). Matn o'rniga shu ko'rinadi */
  icon: ReactNode;
  /** Majburiy: aria-label va hover izohi (title) shu matn */
  label: string;
  tone?: Tone;
  size?: Size;
  className?: string;
}

/**
 * Takrorlanuvchi amallar (nakladnoy, chop etish, PDF, CSV, qidiruv...) uchun
 * faqat ikonkali tugma. aria-label va hover izohi majburiy (ERP.md 6.4).
 */
const IconButton = forwardRef<
  HTMLButtonElement,
  Common & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "title">
>(({ icon, label, tone = "default", size = "md", className, type = "button", ...rest }, ref) => (
  <button
    ref={ref}
    type={type}
    aria-label={label}
    title={label}
    className={cn(
      "relative inline-grid shrink-0 place-items-center border transition-colors disabled:opacity-50 disabled:cursor-not-allowed",
      tones[tone],
      sizes[size],
      className
    )}
    {...rest}
  >
    {icon}
  </button>
));
IconButton.displayName = "IconButton";
export default IconButton;

/** Ikonkali havola. `/api/...` (fayl, PDF) oddiy <a>, qolgani Next Link */
export function IconLink({
  icon,
  label,
  href,
  tone = "default",
  size = "md",
  className,
  target,
}: Common & { href: string; target?: string }) {
  const cls = cn("inline-grid shrink-0 place-items-center border transition-colors", tones[tone], sizes[size], className);
  if (href.startsWith("/api/")) {
    return (
      <a href={href} target={target} rel={target === "_blank" ? "noopener noreferrer" : undefined} aria-label={label} title={label} className={cls}>
        {icon}
      </a>
    );
  }
  return (
    <Link href={href} target={target} aria-label={label} title={label} className={cls}>
      {icon}
    </Link>
  );
}
