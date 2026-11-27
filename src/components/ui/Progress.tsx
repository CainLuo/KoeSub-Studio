import { cn } from "@/lib/cn";
import type { Tone } from "@/domain/labels";

const barTones: Record<Tone, string> = {
  accent: "bg-accent",
  good: "bg-good",
  warn: "bg-warn",
  bad: "bg-bad",
  info: "bg-info",
  neutral: "bg-ink-3",
};

export function Progress({
  value,
  tone = "accent",
  className,
  animated = false,
  label,
}: {
  /** Percentage, 0–100. */
  value: number;
  tone?: Tone;
  className?: string;
  animated?: boolean;
  label?: string;
}) {
  const clamped = Math.min(100, Math.max(0, value));
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
      aria-label={label}
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-panel-3", className)}
    >
      <div
        className={cn("h-full rounded-full transition-[width] duration-500 ease-out", barTones[tone])}
        style={{ width: `${clamped}%` }}
      >
        {animated && (
          <div className="h-full w-full animate-pulse bg-[linear-gradient(90deg,transparent,rgb(255_255_255/0.35),transparent)]" />
        )}
      </div>
    </div>
  );
}

export function RingProgress({
  value,
  size = 44,
  strokeWidth = 4,
  tone = "accent",
  children,
}: {
  value: number;
  size?: number;
  strokeWidth?: number;
  tone?: Tone;
  children?: React.ReactNode;
}) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.min(100, Math.max(0, value));
  const color = `var(--${tone === "neutral" ? "ink-3" : `${tone}-color`})`;
  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--panel-bg-3)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference - (clamped / 100) * circumference}
          className="transition-[stroke-dashoffset] duration-500 ease-out"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[10.5px] font-semibold tabular-nums text-ink">
        {children ?? Math.round(clamped)}
      </span>
    </div>
  );
}
