import { useNavigate } from "react-router-dom";
import { Pause, Play, Square, X } from "lucide-react";
import type { BackgroundJob } from "@/domain/types";
import { jobStatusMeta, pipelineStageLabels } from "@/domain/labels";
import { formatClock } from "@/lib/format";
import { useProjectStore } from "@/store/projectStore";
import { useAppStore } from "@/store/appStore";
import { Badge } from "@/components/ui/Badge";
import { IconButton } from "@/components/ui/Button";
import { Progress } from "@/components/ui/Progress";
import { stageIcon } from "@/components/domain/StatusBadges";
import { cn } from "@/lib/cn";

export function JobCard({ job }: { job: BackgroundJob }) {
  const navigate = useNavigate();
  const pauseJob = useProjectStore((state) => state.pauseJob);
  const resumeJob = useProjectStore((state) => state.resumeJob);
  const cancelJob = useProjectStore((state) => state.cancelJob);
  const pushToast = useAppStore((state) => state.pushToast);
  const Icon = stageIcon(job.stage);
  const status = jobStatusMeta[job.status];

  const handleCancel = () => {
    cancelJob(job.id);
    pushToast({
      tone: "neutral",
      title: "任务已取消",
      description: `${job.projectTitle} · ${pipelineStageLabels[job.stage]}`,
    });
  };

  return (
    <div className="group rounded-[9px] border border-line bg-panel-2/60 p-3 transition-colors hover:border-line-strong">
      <div className="flex items-start gap-2.5">
        <div
          className={cn(
            "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-[7px] border",
            job.status === "running"
              ? "border-accent/20 bg-accent/10 text-accent"
              : "border-line bg-panel-3 text-ink-3",
          )}
        >
          <Icon size={14} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <button
              onClick={() => navigate(job.projectId === "p-002" ? "/review" : "/editor")}
              className="truncate text-left text-[12px] font-medium text-ink hover:text-accent"
            >
              {job.projectTitle}
            </button>
            <Badge tone={status.tone}>{status.label}</Badge>
            <span className="ml-auto shrink-0 text-[10.5px] tabular-nums text-ink-3">
              {Math.round(job.progress)}%
            </span>
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-ink-3">
            <span>{pipelineStageLabels[job.stage]}</span>
            <span className="text-ink-3/50">·</span>
            <span className="truncate">{job.detail}</span>
          </div>
          <div className="mt-2 flex items-center gap-3">
            <Progress
              value={job.progress}
              tone={job.status === "running" ? "accent" : "neutral"}
              animated={job.status === "running"}
              label={`${job.projectTitle} 进度`}
            />
            <span className="shrink-0 text-[10px] text-ink-3">{job.etaLabel}</span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
          {job.status === "running" && (
            <IconButton label="暂停任务" onClick={() => pauseJob(job.id)}>
              <Pause size={12} />
            </IconButton>
          )}
          {job.status === "paused" && (
            <IconButton label="继续任务" onClick={() => resumeJob(job.id)}>
              <Play size={12} />
            </IconButton>
          )}
          {job.status !== "completed" && job.status !== "failed" && (
            <IconButton label="取消任务" onClick={handleCancel}>
              <X size={12} />
            </IconButton>
          )}
        </div>
      </div>
      {job.status === "running" && (
        <div className="mt-2 flex items-center justify-between border-t border-line/60 pt-1.5 text-[9.5px] text-ink-3">
          <span className="inline-flex items-center gap-1">
            <Square size={7} className="fill-current" />
            后台异步处理，不阻塞界面
          </span>
          <span>{formatClock(Date.now() % 3_600_000)} 开始</span>
        </div>
      )}
    </div>
  );
}
