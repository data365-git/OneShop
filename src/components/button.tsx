import { forwardRef, type ButtonHTMLAttributes } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "dark" | "secondary" | "ghost" | "danger" | "outline" | "success";
type Size = "sm" | "md" | "lg";

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  /** Kutish holati: aylanuvchi belgi, kenglik o'zgarmaydi, bosib bo'lmaydi */
  loading?: boolean;
}

const variants: Record<Variant, string> = {
  primary: "bg-primary text-white hover:bg-primary-dark",
  dark: "bg-inverse text-inverse-ink hover:bg-inverse-hover",
  secondary: "bg-slate-100 text-slate-700 hover:bg-slate-200",
  ghost: "bg-transparent text-ink hover:bg-slate-100",
  danger: "border border-rose-200 bg-panel text-rose-600 hover:bg-rose-50",
  outline: "border border-border bg-panel text-ink hover:bg-panel-2",
  success: "bg-success text-white hover:opacity-90",
};
const sizes: Record<Size, string> = {
  sm: "h-8 px-3 text-xs rounded-[10px]",
  md: "h-9 px-3.5 text-[13px] rounded-xl",
  lg: "h-10 px-4 text-[13px] rounded-xl",
};

const Button = forwardRef<HTMLButtonElement, Props>(
  ({ className, variant = "primary", size = "md", loading, disabled, type = "button", children, ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        "relative inline-flex items-center justify-center gap-1.5 font-bold whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed",
        variants[variant],
        sizes[size],
        loading && "disabled:opacity-75 cursor-progress",
        className
      )}
      {...props}
    >
      {loading ? (
        <>
          <span className="invisible inline-flex items-center gap-1.5">{children}</span>
          <Loader2 size={16} className="absolute animate-spin" aria-hidden />
        </>
      ) : (
        children
      )}
    </button>
  )
);
Button.displayName = "Button";
export default Button;
