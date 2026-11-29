import { useNavigate } from "react-router-dom";
import {
  Brain,
  Download,
  FlaskConical,
  Languages,
  Lock,
  Mic,
  Timer,
  Trash2,
  Waves,
} from "lucide-react";
import type { ModelCategory, ModelRecord } from "@/domain/types";
import { modelCategoryShortLabels } from "@/domain/labels";
import { formatBytes } from "@/lib/format";
import { Panel } from "@/components/ui/Panel";
import { Badge } from "@/components/ui/Badge";
import { Button, IconButton } from "@/components/ui/Button";
import { Progress } from "@/components/ui/Progress";
import { CompatibilityBadge } from "@/components/domain/StatusBadges";
import { MirrorRetryButton } from "@/components/domain/MirrorRetryButton";
import { useModelStore, downloadKey } from "@/store/modelStore";
import { useAppStore } from "@/store/appStore";
import { canManageModelFiles } from "@/services/modelService";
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
  const downloads = useModelStore((state) => state.downloads);
  const startDownload = useModelStore((state) => state.downloadVariant);
  const retryWithMirror = useModelStore((state) => state.downloadVariantViaMirror);
  const cancelDownloadTask = useModelStore((state) => state.cancelVariantDownload);
  const modelDirectory = useAppStore((state) => state.settings.modelDirectory);
  const downloadSource = useAppStore((state) => state.settings.downloadSource);
  const pushToast = useAppStore((state) => state.pushToast);
  const desktop = canManageModelFiles();

  const defaultVariant =
    model.variants.find((variant) => variant.id === model.defaultVariantId) ?? model.variants[0];
  const installedSize = model.variants
    .filter((variant) => variant.installed)
    .reduce((sum, variant) => sum + variant.sizeBytes, 0);
  const hasUnverifiedSource = model.variants.some((variant) => variant.sha256 === null);
  const Icon = categoryIcon[model.category];
  const download = defaultVariant
    ? downloads[downloadKey(model.id, defaultVariant.id)]
    : undefined;
  const busy = download?.state === "downloading" || download?.state === "verifying";
  const percent =
    download && download.total > 0
      ? Math.min(100, Math.round((download.downloaded / download.total) * 100))
      : 0;

  const handleDownload = () => {
    if (!defaultVariant) return;
    void startDownload(model.id, defaultVariant.id, modelDirectory).catch((error: unknown) => {
      pushToast({
        tone: "bad",
        title: "下载失败",
        description: error instanceof Error ? error.message : String(error),
      });
    });
  };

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
            {defaultVariant && defaultVariant.sizeBytes > 0 ? formatBytes(defaultVariant.sizeBytes) : "未知"}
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
                : "border-line bg-panel-2 text-ink-3 hover:border-line-strong hover:text-ink-2",
            )}
          >
            <span className={cn("size-1 rounded-full", variant.installed ? "bg-good" : "bg-ink-3/60")} />
            {variant.quantization.toUpperCase()}
          </button>
        ))}
      </div>
      {busy && download && (
        <div className="px-3.5 pt-2">
          <Progress value={percent} tone="accent" />
          <p className="mt-1 text-[9.5px] text-ink-3">
            {download.state === "verifying"
              ? "正在校验 SHA-256…"
              : `下载中 ${percent}% · ${formatBytes(download.downloaded)} / ${formatBytes(download.total)}`}
          </p>
        </div>
      )}
      <p className="px-3.5 pt-1.5 text-[9.5px] text-ink-3">
        {!desktop
          ? "浏览器预览不下载模型；请在桌面应用中管理。"
          : download?.state === "failed"
            ? "上次下载失败，可重试。"
            : download?.state === "cancelled"
              ? `已暂停 · 已下载 ${formatBytes(download.downloaded)} / ${formatBytes(download.total)}，可继续。`
              : `模型保存在 ${modelDirectory}`}
        {hasUnverifiedSource ? " · 部分来源与 SHA-256 待核对" : ""}
      </p>

      {download?.state === "failed" && downloadSource === "official" && defaultVariant && (
        <div className="px-3.5 pb-2">
          <MirrorRetryButton
            onRetry={() => {
              void retryWithMirror(model.id, defaultVariant.id, modelDirectory).catch(
                (error: unknown) =>
                  pushToast({
                    tone: "bad",
                    title: "镜像下载也失败了",
                    description: error instanceof Error ? error.message : String(error),
                  }),
              );
            }}
          />
        </div>
      )}

      <div className="mt-auto flex items-center gap-1.5 px-3.5 py-3">
        <span className="text-[10px] text-ink-3">
          {installedSize > 0 ? `已安装 ${formatBytes(installedSize)}` : "未安装"}
        </span>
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
          ) : busy ? (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                if (!defaultVariant) return;
                void cancelDownloadTask(model.id, defaultVariant.id);
              }}
            >
              取消
            </Button>
          ) : (
            <Button
              size="xs"
              variant="subtle"
              icon={<Download size={11} />}
              disabled={!desktop || !defaultVariant || defaultVariant.sha256 === null}
              title={
                !desktop
                  ? "浏览器预览不下载模型"
                  : defaultVariant?.sha256 === null
                    ? "来源与 SHA-256 未核对，下载保持禁用"
                    : `下载到 ${modelDirectory}`
              }
              onClick={handleDownload}
            >
              {download?.state === "failed"
                ? "重试下载"
                : download?.state === "cancelled"
                  ? "继续下载"
                  : "下载"}
            </Button>
          )}
        </div>
      </div>
    </Panel>
  );
}
