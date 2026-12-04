import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "dark" | "secondary" | "ghost" | "danger" | "outline" | "success";
type Size = "sm" | "md" | "lg";

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
}

const variants: Record<Variant, string> = {
  primary: "bg-primary text-white hover:bg-primary-dark",
  dark: "bg-[#0f172a] text-white hover:bg-[#1e293b] dark:bg-slate-900 dark:text-[#0f172a] dark:hover:bg-white",
  secondary: "bg-slate-100 text-slate-700 hover:bg-slate-200",
  ghost: "bg-transparent text-ink hover:bg-slate-100",
  danger: "border border-rose-200 bg-panel text-rose-600 hover:bg-rose-50",
  outline: "border border-border bg-panel text-ink hover:bg-panel-2",
  success: "bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-[#059669] dark:hover:bg-[#047857]",
};
const sizes: Record<Size, string> = {
  sm: "h-8 px-3 text-xs rounded-[10px]",
  md: "h-9 px-3.5 text-[13px] rounded-xl",
  lg: "h-10 px-4 text-[13px] rounded-xl",
};

const Button = forwardRef<HTMLButtonElement, Props>(
  ({ className, variant = "primary", size = "md", ...props }, ref) => (
    <button
      ref={ref}
      className={cn(
        "inline-flex items-center justify-center gap-1.5 font-bold whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed",
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    />
  )
);
Button.displayName = "Button";
export default Button;
