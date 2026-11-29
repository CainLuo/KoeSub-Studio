import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Check,
  Download,
  ExternalLink,
  FlaskConical,
  Star,
  Trash2,
} from "lucide-react";
import type { ModelRecord } from "@/domain/types";
import { formatBytes } from "@/lib/format";
import { useModelStore, downloadKey } from "@/store/modelStore";
import { useAppStore } from "@/store/appStore";
import { canManageModelFiles } from "@/services/modelService";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Progress } from "@/components/ui/Progress";
import { CompatibilityBadge } from "@/components/domain/StatusBadges";
import { MirrorRetryButton } from "@/components/domain/MirrorRetryButton";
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
  const uninstallVariant = useModelStore((state) => state.uninstallVariant);
  const downloadVariant = useModelStore((state) => state.downloadVariant);
  const retryWithMirror = useModelStore((state) => state.downloadVariantViaMirror);
  const downloads = useModelStore((state) => state.downloads);
  const cancelVariantDownload = useModelStore((state) => state.cancelVariantDownload);
  const setDefaultVariant = useModelStore((state) => state.setDefaultVariant);
  const modelDirectory = useAppStore((state) => state.settings.modelDirectory);
  const downloadSource = useAppStore((state) => state.settings.downloadSource);
  const pushToast = useAppStore((state) => state.pushToast);
  const [confirmingVariant, setConfirmingVariant] = useState<string | null>(null);

  const desktop = canManageModelFiles();
  const notify = (title: string, error: unknown) =>
    pushToast({
      tone: "bad",
      title,
      description: error instanceof Error ? error.message : String(error),
    });

  if (!model) return null;

  const metadata: Array<[string, React.ReactNode]> = [
    ["模型架构", model.architecture],
    ["模型版本", model.version],
    ["模型家族", model.family],
    ["内存需求", model.memoryRequirementGb > 0 ? `${model.memoryRequirementGb} GB` : "未知"],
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
            兼容性只有在当前设备通过 Model Test Lab 的真实测试后才会变成 Supported。
            目前所有条目均为 `not_tested`，没有可用的实测结果。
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
              const sourceUnverified = variant.sha256 === null;
              const download = downloads[downloadKey(model.id, variant.id)];
              const busy =
                download?.state === "downloading" || download?.state === "verifying";
              const percent =
                download && download.total > 0
                  ? Math.min(100, Math.round((download.downloaded / download.total) * 100))
                  : 0;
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

                  {sourceUnverified && (
                    <p className="mt-1.5 rounded-[6px] border border-warn/20 bg-warn/[0.05] px-2 py-1 text-[9.5px] text-warn">
                      SHA-256 未核对 · 下载已禁用
                    </p>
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
                            setConfirmingVariant(null);
                            void uninstallVariant(model.id, variant.id, modelDirectory).catch(
                              (error: unknown) => notify("删除失败", error),
                            );
                          }}
                        >
                          删除
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-line/60 pt-2">
                      {busy && download ? (
                        <>
                          <div className="min-w-[110px] flex-1">
                            <Progress value={percent} tone="accent" />
                          </div>
                          <span className="text-[9.5px] tabular-nums text-ink-3">
                            {download.state === "verifying"
                              ? "校验 SHA-256…"
                              : `${percent}% · ${formatBytes(download.downloaded)}`}
                          </span>
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => void cancelVariantDownload(model.id, variant.id)}
                          >
                            取消
                          </Button>
                        </>
                      ) : (
                        !variant.installed && (
                          <Button
                            size="xs"
                            variant="subtle"
                            icon={<Download size={10} />}
                            disabled={!desktop || sourceUnverified}
                            title={
                              !desktop
                                ? "浏览器预览不下载模型"
                                : sourceUnverified
                                  ? "来源与 SHA-256 未核对，下载保持禁用"
                                  : `下载到 ${modelDirectory}`
                            }
                            onClick={() => {
                              void downloadVariant(model.id, variant.id, modelDirectory).catch(
                                (error: unknown) => notify("下载失败", error),
                              );
                            }}
                          >
                            {download?.state === "failed"
                              ? "重试下载"
                              : download?.state === "cancelled"
                                ? "继续下载"
                                : "下载"}
                          </Button>
                        )
                      )}
                      {download?.state === "failed" && (
                        <span className="text-[9.5px] text-bad">上次下载失败</span>
                      )}
                      {download?.state === "failed" && downloadSource === "official" && (
                        <MirrorRetryButton
                          onRetry={() => {
                            void retryWithMirror(model.id, variant.id, modelDirectory).catch(
                              (error: unknown) => notify("镜像下载也失败了", error),
                            );
                          }}
                        />
                      )}
                      {download?.state === "cancelled" && (
                        <span className="text-[9.5px] text-ink-3">
                          已暂停 · 已下载 {formatBytes(download.downloaded)}，可继续
                        </span>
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
