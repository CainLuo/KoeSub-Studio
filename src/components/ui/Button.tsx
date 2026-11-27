import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/cn";

type ButtonVariant = "primary" | "secondary" | "ghost" | "subtle" | "danger";
type ButtonSize = "xs" | "sm" | "md";

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    "bg-accent text-white shadow-[0_1px_0_0_rgb(255_255_255/0.16)_inset,0_8px_20px_-10px_var(--accent-color)] hover:brightness-110 active:brightness-95",
  secondary:
    "border border-line bg-panel-2 text-ink hover:border-line-strong hover:bg-panel-3 active:brightness-95",
  ghost: "text-ink-2 hover:bg-panel-3 hover:text-ink active:brightness-95",
  subtle:
    "border border-accent/25 bg-accent/10 text-accent hover:bg-accent/15 active:brightness-95",
  danger:
    "border border-bad/30 bg-bad/10 text-bad hover:bg-bad/18 active:brightness-95",
};

const sizeClasses: Record<ButtonSize, string> = {
  xs: "h-7 gap-1.5 rounded-[7px] px-2 text-[11.5px]",
  sm: "h-8 gap-1.5 rounded-[8px] px-3 text-[12.5px]",
  md: "h-9 gap-2 rounded-[9px] px-4 text-[13px]",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: ReactNode;
  trailingIcon?: ReactNode;
}

export function Button({
  variant = "secondary",
  size = "sm",
  loading = false,
  icon,
  trailingIcon,
  className,
  children,
  disabled,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cn(
        "inline-flex select-none items-center justify-center whitespace-nowrap font-medium transition-[background-color,border-color,color,filter,opacity] duration-150 disabled:pointer-events-none disabled:opacity-45",
        variantClasses[variant],
        sizeClasses[size],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 size={14} className="animate-spin" aria-hidden /> : icon}
      {children}
      {trailingIcon}
    </button>
  );
}

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  size?: "sm" | "md";
  active?: boolean;
}

export function IconButton({
  label,
  size = "sm",
  active = false,
  className,
  children,
  type = "button",
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-[7px] text-ink-2 transition-colors duration-150 hover:bg-panel-3 hover:text-ink disabled:pointer-events-none disabled:opacity-40",
        size === "sm" ? "size-7" : "size-8",
        active && "bg-panel-3 text-ink",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
