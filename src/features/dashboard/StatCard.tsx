import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Panel } from "@/components/ui/Panel";
import type { Tone } from "@/domain/labels";

const toneSurface: Record<Tone, string> = {
  accent: "bg-accent/10 text-accent border-accent/15",
  good: "bg-good/10 text-good border-good/15",
  warn: "bg-warn/10 text-warn border-warn/15",
  bad: "bg-bad/10 text-bad border-bad/15",
  info: "bg-info/10 text-info border-info/15",
  neutral: "bg-panel-3 text-ink-2 border-line",
};

export function StatCard({
  label,
  value,
  unit,
  hint,
  icon,
  tone = "accent",
}: {
  label: string;
  value: string;
  unit?: string;
  hint: ReactNode;
  icon: ReactNode;
  tone?: Tone;
}) {
  return (
    <Panel className="overflow-hidden p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="text-[11px] font-medium text-ink-3">{label}</div>
        <div className={cn("flex size-7 items-center justify-center rounded-[7px] border", toneSurface[tone])}>
          {icon}
        </div>
      </div>
      <div className="mt-2.5 flex items-baseline gap-1.5">
        <span className="text-[25px] font-semibold leading-none tracking-[-0.03em] tabular-nums text-ink">
          {value}
        </span>
        {unit && <span className="text-[11px] text-ink-3">{unit}</span>}
      </div>
      <div className="mt-2 text-[10.5px] leading-relaxed text-ink-3">{hint}</div>
    </Panel>
  );
}
