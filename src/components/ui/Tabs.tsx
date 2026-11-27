import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export interface TabItem {
  id: string;
  label: ReactNode;
  count?: number;
}

export function Tabs({
  items,
  value,
  onChange,
  className,
}: {
  items: TabItem[];
  value: string;
  onChange: (id: string) => void;
  className?: string;
}) {
  return (
    <div role="tablist" className={cn("flex items-center gap-0.5 border-b border-line", className)}>
      {items.map((item) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={cn(
              "relative -mb-px flex items-center gap-1.5 px-3 py-2 text-[12px] font-medium transition-colors duration-150",
              active ? "text-ink" : "text-ink-3 hover:text-ink-2",
            )}
          >
            {item.label}
            {typeof item.count === "number" && (
              <span
                className={cn(
                  "rounded-full px-1.5 py-px text-[10px] tabular-nums",
                  active ? "bg-accent/15 text-accent" : "bg-panel-3 text-ink-3",
                )}
              >
                {item.count}
              </span>
            )}
            {active && <span className="absolute inset-x-2 -bottom-px h-[2px] rounded-full bg-accent" />}
          </button>
        );
      })}
    </div>
  );
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  size = "sm",
  className,
}: {
  options: Array<{ value: T; label: ReactNode; icon?: ReactNode }>;
  value: T;
  onChange: (value: T) => void;
  size?: "xs" | "sm";
  className?: string;
}) {
  return (
    <div
      role="group"
      className={cn("inline-flex items-center gap-0.5 rounded-[8px] border border-line bg-panel-2 p-0.5", className)}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-[6px] font-medium transition-colors duration-150",
              size === "xs" ? "h-6 px-2 text-[11px]" : "h-7 px-2.5 text-[11.5px]",
              active
                ? "bg-panel-3 text-ink shadow-[0_1px_0_0_rgb(255_255_255/0.05)_inset]"
                : "text-ink-3 hover:text-ink-2",
            )}
          >
            {option.icon}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full border transition-colors duration-200 disabled:opacity-40",
        checked ? "border-accent/40 bg-accent" : "border-line-strong bg-panel-3",
      )}
    >
      <span
        className={cn(
          "block size-3 rounded-full bg-white shadow-sm transition-transform duration-200",
          checked ? "translate-x-[15px]" : "translate-x-[2px]",
        )}
      />
    </button>
  );
}
