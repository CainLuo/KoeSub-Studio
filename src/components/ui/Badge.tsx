import type { ReactNode } from "react";
import type { Tone } from "@/domain/labels";
import { cn } from "@/lib/cn";

const toneClasses: Record<Tone, string> = {
  good: "border-good/25 bg-good/10 text-good",
  warn: "border-warn/25 bg-warn/10 text-warn",
  bad: "border-bad/25 bg-bad/10 text-bad",
  info: "border-info/25 bg-info/10 text-info",
  accent: "border-accent/25 bg-accent/12 text-accent",
  neutral: "border-line-strong bg-panel-3 text-ink-2",
};

export interface BadgeProps {
  tone?: Tone;
  children: ReactNode;
  className?: string;
  dot?: boolean;
  title?: string;
}

export function Badge({ tone = "neutral", children, className, dot = false, title }: BadgeProps) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-[3px] text-[10.5px] font-medium leading-none tracking-[0.01em]",
        toneClasses[tone],
        className,
      )}
    >
      {dot && <span className="size-1.5 rounded-full bg-current" aria-hidden />}
      {children}
    </span>
  );
}

export function StatusDot({
  tone = "neutral",
  pulse = false,
  className,
}: {
  tone?: Tone;
  pulse?: boolean;
  className?: string;
}) {
  const colors: Record<Tone, string> = {
    good: "bg-good",
    warn: "bg-warn",
    bad: "bg-bad",
    info: "bg-info",
    accent: "bg-accent",
    neutral: "bg-ink-3",
  };
  return (
    <span
      className={cn("inline-block size-1.5 rounded-full", colors[tone], pulse && "animate-pulse-dot", className)}
      aria-hidden
    />
  );
}
