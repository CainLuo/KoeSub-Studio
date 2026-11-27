import { useNavigate } from "react-router-dom";
import {
  Brain,
  Download,
  FlaskConical,
  Languages,
  Lock,
  Mic,
  Pause,
  Play,
  Timer,
  Trash2,
  Waves,
  X,
} from "lucide-react";
import type { ModelCategory, ModelRecord } from "@/domain/types";
import { modelCategoryShortLabels } from "@/domain/labels";
import { formatBytes } from "@/lib/format";
import { useModelStore } from "@/store/modelStore";
import { Panel } from "@/components/ui/Panel";
import { Badge } from "@/components/ui/Badge";
import { Button, IconButton } from "@/components/ui/Button";
import { Progress } from "@/components/ui/Progress";
import { CompatibilityBadge } from "@/components/domain/StatusBadges";
import { cn } from "@/lib/cn";

const categoryIcon: Record<ModelCategory, typeof Mic> = {
  asr: Mic,
  aligner: Timer,
  vad: Waves,
  llm: Brain,
  translation: Languages,
};

export function ModelCard({
  model,
  onOpenDetail,
  onRequestDelete,
}: {
  model: ModelRecord;
  onOpenDetail: () => void;
  onRequestDelete: () => void;
}) {
  const navigate = useNavigate();
  const startDownload = useModelStore((state) => state.startDownload);
  const pauseDownload = useModelStore((state) => state.pauseDownload);
  const resumeDownload = useModelStore((state) => state.resumeDownload);
  const cancelDownload = useModelStore((state) => state.cancelDownload);

  const defaultVariant =
    model.variants.find((variant) => variant.id === model.defaultVariantId) ?? model.variants[0];
  const activeDownload = model.variants.find(
    (variant) =>
      variant.downloadState === "downloading" ||
      variant.downloadState === "paused" ||
      variant.downloadState === "verifying",
  );
  const installedSize = model.variants
    .filter((variant) => variant.installed)
    .reduce((sum, variant) => sum + variant.sizeBytes, 0);
  const Icon = categoryIcon[model.category];

  return (
    <Panel className="flex flex-col overflow-hidden transition-colors duration-200 hover:border-line-strong">
      <div className="flex items-start gap-3 p-3.5">
        <div
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-[9px] border",
            model.category === "asr"
              ? "border-accent/20 bg-accent/10 text-accent"
              : model.category === "llm"
                ? "border-info/20 bg-info/10 text-info"
                : "border-line bg-panel-3 text-ink-2",
          )}
        >
          <Icon size={16} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="truncate text-[13px] font-semibold tracking-[-0.01em] text-ink">{model.name}</h3>
                <Badge tone="neutral" className="shrink-0">{model.version}</Badge>
                {model.engineState === "coming_soon" && (
                  <Badge tone="neutral" className="shrink-0">引擎未接入</Badge>
                )}
              </div>
              <p className="mt-0.5 text-[10px] text-ink-3">
                {modelCategoryShortLabels[model.category]} · {model.family} · {model.architecture}
              </p>
            </div>
            <CompatibilityBadge status={defaultVariant?.compatibility ?? "not_tested"} />
          </div>
          <p className="mt-2 line-clamp-2 text-[11px] leading-relaxed text-ink-2">{model.description}</p>
        </div>
      </div>

      <div className="grid grid-cols-4 gap-px border-y border-line bg-line">
        <div className="bg-panel px-3 py-2">
          <div className="text-[9px] uppercase tracking-[0.08em] text-ink-3">量化</div>
          <div className="mt-0.5 text-[11px] font-medium text-ink">{defaultVariant?.quantization.toUpperCase() ?? "—"}</div>
        </div>
        <div className="bg-panel px-3 py-2">
          <div className="text-[9px] uppercase tracking-[0.08em] text-ink-3">大小</div>
          <div className="mt-0.5 text-[11px] font-medium text-ink">
            {defaultVariant && defaultVariant.sizeBytes > 0 ? formatBytes(defaultVariant.sizeBytes) : "远程"}
          </div>
        </div>
        <div className="bg-panel px-3 py-2">
          <div className="text-[9px] uppercase tracking-[0.08em] text-ink-3">内存</div>
          <div className="mt-0.5 text-[11px] font-medium text-ink">
            {model.memoryRequirementGb > 0 ? `${model.memoryRequirementGb} GB` : "—"}
          </div>
        </div>
        <div className="bg-panel px-3 py-2">
          <div className="text-[9px] uppercase tracking-[0.08em] text-ink-3">授权</div>
          <div className="mt-0.5 flex items-center gap-1 truncate text-[11px] font-medium text-ink">
            <Lock size={9} className="text-ink-3" />
            {model.license}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 px-3.5 pt-2.5">
        {model.variants.map((variant) => (
          <button
            key={variant.id}
            onClick={onOpenDetail}
            title={`${variant.quantization.toUpperCase()} · ${formatBytes(variant.sizeBytes)}`}
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2 py-[3px] text-[9.5px] font-medium transition-colors",
              variant.installed
                ? "border-good/25 bg-good/10 text-good"
                : variant.downloadState === "downloading" || variant.downloadState === "paused"
                  ? "border-accent/25 bg-accent/10 text-accent"
                  : "border-line bg-panel-2 text-ink-3 hover:border-line-strong hover:text-ink-2",
            )}
          >
            <span
              className={cn(
                "size-1 rounded-full",
                variant.installed
                  ? "bg-good"
                  : variant.downloadState === "downloading"
                    ? "animate-pulse-dot bg-accent"
                    : "bg-ink-3/60",
              )}
            />
            {variant.quantization.toUpperCase()}
          </button>
        ))}
      </div>

      {activeDownload && (
        <div className="mx-3.5 mt-2.5 rounded-[7px] border border-accent/20 bg-accent/[0.05] px-2.5 py-2">
          <div className="flex items-center justify-between gap-2 text-[10px]">
            <span className="truncate text-ink-2">
              {activeDownload.downloadState === "verifying"
                ? "SHA256 校验中…"
                : `${activeDownload.quantization.toUpperCase()} · ${Math.round(activeDownload.downloadProgress ?? 0)}%`}
            </span>
            <div className="flex items-center gap-0.5">
              {activeDownload.downloadState === "downloading" && (
                <IconButton label="暂停下载" size="sm" onClick={() => pauseDownload(model.id, activeDownload.id)}>
                  <Pause size={11} />
                </IconButton>
              )}
              {activeDownload.downloadState === "paused" && (
                <IconButton label="继续下载" size="sm" onClick={() => resumeDownload(model.id, activeDownload.id)}>
                  <Play size={11} />
                </IconButton>
              )}
              <IconButton label="取消下载" size="sm" onClick={() => cancelDownload(model.id, activeDownload.id)}>
                <X size={11} />
              </IconButton>
            </div>
          </div>
          <Progress value={activeDownload.downloadProgress ?? 0} animated className="mt-1.5 h-1" />
        </div>
      )}

      <div className="mt-auto flex items-center gap-1.5 px-3.5 py-3">
        {installedSize > 0 ? (
          <span className="text-[10px] text-ink-3">
            已安装 {formatBytes(installedSize)}
          </span>
        ) : activeDownload ? (
          <span className="text-[10px] text-accent">
            {activeDownload.downloadState === "paused" ? "下载已暂停" : "下载进行中"}
          </span>
        ) : (
          <span className="text-[10px] text-ink-3">未安装</span>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          <Button size="xs" variant="ghost" onClick={onOpenDetail}>
            详情
          </Button>
          {(model.category === "asr" || model.category === "aligner" || model.category === "vad") && (
            <Button
              size="xs"
              variant="secondary"
              icon={<FlaskConical size={11} />}
              onClick={() => navigate(`/lab?model=${model.id}`)}
            >
              测试
            </Button>
          )}
          {installedSize > 0 ? (
            <IconButton label={`删除 ${model.name} 的模型文件`} onClick={onRequestDelete}>
              <Trash2 size={12} />
            </IconButton>
          ) : activeDownload ? null : defaultVariant && defaultVariant.sizeBytes > 0 ? (
            <Button
              size="xs"
              variant="subtle"
              icon={<Download size={11} />}
              onClick={() => startDownload(model.id, defaultVariant.id)}
            >
              模拟下载
            </Button>
          ) : (
            <Badge tone="neutral">远程端点</Badge>
          )}
        </div>
      </div>
    </Panel>
  );
}
