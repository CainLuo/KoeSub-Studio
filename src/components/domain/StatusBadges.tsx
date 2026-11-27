import {
  Boxes,
  Captions,
  FileInput,
  Languages,
  ListChecks,
  Mic,
  Scissors,
  Sparkles,
  Timer,
  Waves,
  type LucideIcon,
} from "lucide-react";
import type { CompatibilityStatus, CueStatus, ModelCategory, PipelineStage, ProjectStatus } from "@/domain/types";
import {
  compatibilityMeta,
  cueStatusMeta,
  modelCategoryShortLabels,
  pipelineStageLabels,
  projectStatusMeta,
} from "@/domain/labels";
import { Badge } from "@/components/ui/Badge";
import { cn } from "@/lib/cn";

const stageIcons: Record<PipelineStage, LucideIcon> = {
  import: FileInput,
  audio_extract: Scissors,
  vad: Waves,
  asr: Mic,
  compare: Sparkles,
  review: ListChecks,
  alignment: Timer,
  translation: Languages,
  export: Captions,
};

export function stageIcon(stage: PipelineStage): LucideIcon {
  return stageIcons[stage] ?? Boxes;
}

export function StageBadge({ stage, className }: { stage: PipelineStage; className?: string }) {
  const Icon = stageIcon(stage);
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

export function CueStatusBadge({ status }: { status: CueStatus }) {
  const meta = cueStatusMeta[status];
  return (
    <Badge tone={meta.tone} dot>
      {meta.label}
    </Badge>
  );
}

export function CompatibilityBadge({
  status,
  title,
}: {
  status: CompatibilityStatus;
  title?: string;
}) {
  const meta = compatibilityMeta[status];
  return (
    <Badge tone={meta.tone} title={title ?? meta.description}>
      {meta.label}
    </Badge>
  );
}

export function CategoryBadge({ category }: { category: ModelCategory }) {
  return (
    <Badge tone={category === "asr" ? "accent" : category === "llm" ? "info" : "neutral"}>
      {modelCategoryShortLabels[category]}
    </Badge>
  );
}
