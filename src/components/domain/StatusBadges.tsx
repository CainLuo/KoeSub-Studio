import { Captions, FileInput, Mic, Scissors, type LucideIcon } from "lucide-react";
import type { PipelineStage, ProjectStatus } from "@/domain/types";
import { pipelineStageLabels, projectStatusMeta } from "@/domain/labels";
import { Badge } from "@/components/ui/Badge";
import { cn } from "@/lib/cn";

const stageIcons: Record<PipelineStage, LucideIcon> = {
  import: FileInput,
  extract: Scissors,
  transcribe: Mic,
  done: Captions,
};

export function StageBadge({ stage, className }: { stage: PipelineStage; className?: string }) {
  const Icon = stageIcons[stage];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border border-line bg-panel-2 px-2 py-[3px] text-[10.5px] font-medium text-ink-2",
        className,
      )}
    >
      <Icon size={11} className="text-ink-3" />
      {pipelineStageLabels[stage]}
    </span>
  );
}

export function ProjectStatusBadge({ status }: { status: ProjectStatus }) {
  const meta = projectStatusMeta[status];
  return (
    <Badge tone={meta.tone} dot>
      {meta.label}
    </Badge>
  );
}
