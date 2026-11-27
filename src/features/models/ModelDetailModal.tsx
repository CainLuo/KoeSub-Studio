import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Check,
  Download,
  ExternalLink,
  FlaskConical,
  Pause,
  Play,
  Star,
  Trash2,
  X,
} from "lucide-react";
import type { ModelRecord } from "@/domain/types";
import { formatBytes } from "@/lib/format";
import { useModelStore } from "@/store/modelStore";
import { Modal } from "@/components/ui/Modal";
import { Button, IconButton } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Progress } from "@/components/ui/Progress";
import { CompatibilityBadge } from "@/components/domain/StatusBadges";
import { runtimeLabels } from "@/domain/labels";
import { cn } from "@/lib/cn";

export function ModelDetailModal({
  model,
  open,
  onClose,
}: {
  model: ModelRecord | null;
  open: boolean;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const startDownload = useModelStore((state) => state.startDownload);
  const pauseDownload = useModelStore((state) => state.pauseDownload);
  const resumeDownload = useModelStore((state) => state.resumeDownload);
  const cancelDownload = useModelStore((state) => state.cancelDownload);
  const removeVariant = useModelStore((state) => state.removeVariant);
  const setDefaultVariant = useModelStore((state) => state.setDefaultVariant);
  const [confirmingVariant, setConfirmingVariant] = useState<string | null>(null);

  if (!model) return null;

  const metadata: Array<[string, React.ReactNode]> = [
    ["模型架构", model.architecture],
    ["模型版本", model.version],
    ["模型家族", model.family],
    ["内存需求", model.memoryRequirementGb > 0 ? `${model.memoryRequirementGb} GB` : "无（远程服务）"],
    ["授权协议", model.license],
    ["支持系统", model.operatingSystems.join(" · ")],
    ["CPU 架构", model.cpuArchitectures.join(" · ")],
    ["推理运行时", model.runtimes.map((runtime) => runtimeLabels[runtime]).join(" · ")],
    ["可用设备", model.devices.map((device) => device.toUpperCase()).join(" · ")],
  ];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          {model.name}
          <Badge tone="neutral">{model.version}</Badge>
          <CompatibilityBadge status={model.variants.find((v) => v.id === model.defaultVariantId)?.compatibility ?? "not_tested"} />
        </span>
      }
      description={model.description}
      width="max-w-3xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>关闭</Button>
          {(model.category === "asr" || model.category === "aligner" || model.category === "vad") && (
            <Button
              variant="primary"
              icon={<FlaskConical size={13} />}
              onClick={() => {
                onClose();
                navigate(`/lab?model=${model.id}`);
              }}
            >
              在实验室测试
            </Button>
          )}
        </>
      }
    >
      <div className="grid grid-cols-1 gap-5 md:grid-cols-[1fr_1.1fr]">
        <div className="space-y-3">
          <div className="rounded-[9px] border border-line bg-panel-2/50">
            {metadata.map(([label, value], index) => (
              <div
                key={label}
                className={cn(
                  "flex items-start justify-between gap-4 px-3 py-1.5 text-[11px]",
                  index !== metadata.length - 1 && "border-b border-line/60",
                )}
              >
                <span className="shrink-0 text-ink-3">{label}</span>
                <span className="text-right text-ink-2">{value}</span>
              </div>
            ))}
          </div>

          <div>
            <div className="mb-1.5 text-[10px] font-medium uppercase tracking-[0.08em] text-ink-3">支持语言</div>
            <div className="flex flex-wrap gap-1">
              {model.languages.map((language) => (
                <Badge key={language} tone="neutral">{language}</Badge>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1.5 text-[10px] font-medium uppercase tracking-[0.08em] text-ink-3">下载来源</div>
            <a
              href={model.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="flex items-start gap-1.5 rounded-[7px] border border-line bg-panel-2 px-2.5 py-2 text-[10px] text-ink-2 transition-colors hover:border-line-strong hover:text-ink"
            >
              <ExternalLink size={11} className="mt-px shrink-0 text-ink-3" />
              <span className="break-all">{model.sourceUrl}</span>
            </a>
          </div>

          <div className="rounded-[8px] border border-warn/20 bg-warn/[0.04] px-3 py-2 text-[10px] leading-relaxed text-ink-2">
            兼容性状态必须在当前设备通过 Model Test Lab 的真实测试后才能标记为 Supported。
            Phase 1 显示的数值为演示数据。
          </div>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <div className="text-[10px] font-medium uppercase tracking-[0.08em] text-ink-3">
              版本与量化 · {model.variants.length}
            </div>
            <span className="text-[9.5px] text-ink-3">不同量化不会合并为同一条目</span>
          </div>
          <div className="space-y-2">
            {model.variants.map((variant) => {
              const isDefault = variant.id === model.defaultVariantId;
              const isDownloading = variant.downloadState === "downloading";
              const isPaused = variant.downloadState === "paused";
              const isVerifying = variant.downloadState === "verifying";
              const showProgress = isDownloading || isPaused || isVerifying;
              return (
                <div
                  key={variant.id}
                  className={cn(
                    "rounded-[8px] border p-2.5 transition-colors",
                    isDefault ? "border-accent/25 bg-accent/[0.04]" : "border-line bg-panel-2/50",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11.5px] font-semibold text-ink">
                          {variant.quantization.toUpperCase()}
                        </span>
                        {isDefault && <Badge tone="accent">默认</Badge>}
                        {variant.installed && (
                          <span className="inline-flex items-center gap-0.5 text-[9.5px] text-good">
                            <Check size={9} /> 已安装
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[10px] text-ink-3">
                        {formatBytes(variant.sizeBytes)} · {variant.files.length} 个文件
                      </div>
                    </div>
                    <CompatibilityBadge status={variant.compatibility} />
                  </div>

                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {variant.runtimes.map((runtime) => (
                      <span key={runtime} className="rounded border border-line bg-panel px-1.5 py-px text-[9px] text-ink-3">
                        {runtimeLabels[runtime]}
                      </span>
                    ))}
                  </div>

                  {variant.compatibilityNote && (
                    <p className="mt-1.5 text-[9.5px] leading-relaxed text-ink-3">{variant.compatibilityNote}</p>
                  )}

                  {showProgress && (
                    <div className="mt-2">
                      <Progress value={variant.downloadProgress ?? 0} animated={isDownloading} className="h-1" />
                      <div className="mt-1 flex items-center justify-between text-[9px] text-ink-3">
                        <span>
                          {isVerifying ? "校验 SHA256…" : `${Math.round(variant.downloadProgress ?? 0)}%`}
                        </span>
                        <div className="flex items-center gap-0.5">
                          {isDownloading && (
                            <IconButton label="暂停" onClick={() => pauseDownload(model.id, variant.id)}>
                              <Pause size={10} />
                            </IconButton>
                          )}
                          {isPaused && (
                            <IconButton label="继续" onClick={() => resumeDownload(model.id, variant.id)}>
                              <Play size={10} />
                            </IconButton>
                          )}
                          <IconButton label="取消" onClick={() => cancelDownload(model.id, variant.id)}>
                            <X size={10} />
                          </IconButton>
                        </div>
                      </div>
                    </div>
                  )}

                  {confirmingVariant === variant.id ? (
                    <div className="mt-2 flex items-center justify-between gap-2 rounded-[6px] border border-bad/25 bg-bad/[0.06] px-2 py-1.5">
                      <span className="text-[10px] text-bad">删除模型文件？共享引擎会保留。</span>
                      <div className="flex gap-1">
                        <Button size="xs" variant="ghost" onClick={() => setConfirmingVariant(null)}>取消</Button>
                        <Button
                          size="xs"
                          variant="danger"
                          onClick={() => {
                            removeVariant(model.id, variant.id);
                            setConfirmingVariant(null);
                          }}
                        >
                          删除
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-2 flex items-center gap-1.5 border-t border-line/60 pt-2">
                      {!variant.installed && !showProgress && variant.sizeBytes > 0 && (
                        <Button
                          size="xs"
                          variant="subtle"
                          icon={<Download size={10} />}
                          onClick={() => startDownload(model.id, variant.id)}
                        >
                          模拟下载
                        </Button>
                      )}
                      {!variant.installed && variant.sizeBytes === 0 && (
                        <Badge tone="neutral">远程端点</Badge>
                      )}
                      {model.engineState === "coming_soon" && (
                        <Badge tone="neutral">引擎未接入 · 测试会失败</Badge>
                      )}
                      {variant.installed && !isDefault && (
                        <Button
                          size="xs"
                          variant="ghost"
                          icon={<Star size={10} />}
                          onClick={() => setDefaultVariant(model.id, variant.id)}
                        >
                          设为默认
                        </Button>
                      )}
                      {variant.installed && (
                        <Button
                          size="xs"
                          variant="ghost"
                          className="ml-auto text-ink-3 hover:text-bad"
                          icon={<Trash2 size={10} />}
                          onClick={() => setConfirmingVariant(variant.id)}
                        >
                          删除
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </Modal>
  );
}
