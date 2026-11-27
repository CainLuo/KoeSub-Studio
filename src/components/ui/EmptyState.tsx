import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-14 text-center", className)}>
      {icon && (
        <div className="mb-3 flex size-10 items-center justify-center rounded-[10px] border border-line bg-panel-2 text-ink-3">
          {icon}
        </div>
      )}
      <h3 className="text-[13px] font-semibold text-ink">{title}</h3>
      {description && <p className="mt-1.5 max-w-sm text-[11.5px] leading-relaxed text-ink-3">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton rounded-[6px]", className)} aria-hidden />;
}

export function KeyHint({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded-[4px] border border-line bg-panel-3 px-1 py-px font-mono text-[9.5px] leading-[14px] text-ink-3">
      {children}
    </kbd>
  );
}
