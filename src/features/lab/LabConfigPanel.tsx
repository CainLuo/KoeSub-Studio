import { AudioWaveform, FlaskConical, Play, SlidersHorizontal, Square, Upload, XCircle } from "lucide-react";
import type { ModelRecord } from "@/domain/types";
import { runtimeLabels } from "@/domain/labels";
import { formatBytes } from "@/lib/format";
import { useAppStore } from "@/store/appStore";
import { Panel, PanelHeader } from "@/components/ui/Panel";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { SegmentedControl } from "@/components/ui/Tabs";
import {
  getLabModels,
  pickDefaultBackend,
  pickDefaultVariant,
  platformRuntimeAvailability,
  type LabConfigState,
  type LabMode,
} from "@/features/lab/labConfig";
import { cn } from "@/lib/cn";

const waveformHeights = Array.from({ length: 56 }, (_, index) => {
  const value = Math.abs(Math.sin(index * 1.7) * 0.55 + Math.sin(index * 0.43) * 0.35);
  return 18 + value * 82;
});

export function LabConfigPanel({
  models,
  config,
  onChange,
  running,
  onRun,
  onCancel,
}: {
  models: ModelRecord[];
  config: LabConfigState;
  onChange: (patch: Partial<LabConfigState>) => void;
  running: boolean;
  onRun: () => void;
  onCancel: () => void;
}) {
  const pushToast = useAppStore((state) => state.pushToast);
  const labModels = getLabModels(models);
  const model = labModels.find((item) => item.id === config.modelId) ?? labModels[0];
  const variant =
    model?.variants.find((item) => item.id === config.variantId) ??
    (model ? pickDefaultVariant(model) : undefined);

  const isTextModel = model?.category === "llm";
  const runtimeOptions = (variant?.runtimes ?? []).map((runtime) => {
    const support = platformRuntimeAvailability[runtime];
    return {
      value: runtime,
      label: `${runtimeLabels[runtime]}${support.available ? "" : " · 当前平台不可用"}`,
      disabled: !support.available,
    };
  });

  const deviceOptions = [
    { value: "auto", label: "自动选择" },
    ...(model?.devices ?? [])

      .map((device) => ({
        value: device,
        label: device === "cpu" ? "CPU" : device === "gpu" ? "GPU" : "NPU",
      })),
  ];

  const handleModelChange = (modelId: string) => {
    const nextModel = labModels.find((item) => item.id === modelId);
    if (!nextModel) return;
    const nextVariant = pickDefaultVariant(nextModel);
    onChange({
      modelId,
      variantId: nextVariant.id,
      backend: pickDefaultBackend(nextVariant),
      device: "auto",
    });
  };

  const handleVariantChange = (variantId: string) => {
    const nextVariant = model?.variants.find((item) => item.id === variantId);
    if (!nextVariant) return;
    const currentBackendSupported = nextVariant.runtimes.includes(config.backend);
    onChange({
      variantId,
      backend: currentBackendSupported ? config.backend : pickDefaultBackend(nextVariant),
    });
  };

  const inferenceInputReady = isTextModel
    ? config.prompt.trim().length > 0
    : config.audioName.trim().length > 0;
  const canRun = Boolean(model && variant) && (config.mode === "compatibility" || inferenceInputReady);
  const blockedReason =
    config.mode === "inference" && !inferenceInputReady
      ? isTextModel
        ? "推理测试需要先填写待翻译的文本。"
        : "推理测试需要先选择测试音频。"
      : null;

  return (
    <Panel className="flex flex-col">
      <PanelHeader
        icon={<SlidersHorizontal size={14} />}
        title="测试配置"
        description="只展示当前平台与模型真正可用的组合"
        actions={
          <Badge tone={model?.engineState === "available" ? "good" : "warn"}>
            {model?.engineState === "available" ? "本机推理可用" : "引擎未接入"}
          </Badge>
        }
      />
      <div className="space-y-3.5 px-4 pb-4">
        <div>
          <div className="mb-1.5 text-[11.5px] font-medium text-ink-2">测试类型</div>
          <SegmentedControl<LabMode>
            value={config.mode}
            onChange={(mode) => onChange({ mode })}
            options={[
              { value: "compatibility", label: "兼容性测试" },
              { value: "inference", label: "推理测试" },
            ]}
            className="w-full [&>button]:flex-1"
          />
          <p className="mt-1.5 text-[10px] leading-relaxed text-ink-3">
            {config.mode === "compatibility"
              ? "检查系统、架构、运行时、依赖与模型加载能力。"
              : isTextModel
                ? "把测试文本交给本机 llama.cpp 生成译文，并记录加载时间、首字延迟与内存。"
                : "使用测试音频执行真实推理，并记录加载时间、RTF、内存与识别文本。"}
          </p>
        </div>

        <Field label="模型" htmlFor="lab-model">
          <Select
            id="lab-model"
            value={model?.id ?? ""}
            onChange={(event) => handleModelChange(event.target.value)}
            options={labModels.map((item) => {
              const installed = item.variants.some((entry) => entry.installed);
              return {
                value: item.id,
                label: `${item.name}${installed ? "" : "（未安装）"}`,
              };
            })}
            disabled={running}
          />
          {model && (
            <div className="mt-1 flex items-center gap-1.5 text-[9.5px] text-ink-3">
              <span>{model.architecture}</span>
              {model.engineState === "coming_soon" && <Badge tone="neutral">引擎未接入</Badge>}
            </div>
          )}
        </Field>

        <div className="grid grid-cols-2 gap-2.5">
          <Field label="量化版本" htmlFor="lab-variant">
            <Select
              id="lab-variant"
              value={variant?.id ?? ""}
              onChange={(event) => handleVariantChange(event.target.value)}
              options={(model?.variants ?? []).map((item) => ({
                value: item.id,
                label: `${item.quantization.toUpperCase()} · ${item.sizeBytes > 0 ? formatBytes(item.sizeBytes) : "远程"}`,
              }))}
              disabled={running}
            />
          </Field>
          <Field label="推理运行时" htmlFor="lab-runtime">
            <Select
              id="lab-runtime"
              value={config.backend}
              onChange={(event) => onChange({ backend: event.target.value as LabConfigState["backend"] })}
              options={runtimeOptions}
              disabled={running}
            />
          </Field>
        </div>

        <Field label="计算设备" htmlFor="lab-device">
          <Select
            id="lab-device"
            value={config.device}
            onChange={(event) => onChange({ device: event.target.value as LabConfigState["device"] })}
            options={deviceOptions}
            disabled={running}
          />
        </Field>

        {isTextModel ? (
          <Field
            label="翻译测试文本（日语）"
            htmlFor="lab-prompt"
            hint="交给本机 llama.cpp 生成简体中文译文；提示词模板固定，结果写入测试记录。"
          >
            <Textarea
              id="lab-prompt"
              value={config.prompt}
              onChange={(event) => onChange({ prompt: event.target.value })}
              placeholder="おはよう。今日も早いね。"
              className="min-h-16 text-[11px]"
              disabled={running}
            />
          </Field>
        ) : (
          <>
            <Field
              label="测试音频"
              htmlFor="lab-audio"
              hint="Phase 1 不会读取真实音频；Phase 3 将接入 FFmpeg 解码与真实切片。"
            >
              <div className="flex gap-2">
                <Input
                  id="lab-audio"
                  value={config.audioName}
                  onChange={(event) => onChange({ audioName: event.target.value })}
                  placeholder="sample_office_01.wav"
                  disabled={running}
                  className="font-mono text-[11px]"
                />
                <Button
                  variant="secondary"
                  className="shrink-0"
                  icon={<Upload size={12} />}
                  disabled={running}
                  onClick={() => onChange({ audioName: "sample_office_01.wav" })}
                >
                  示例
                </Button>
              </div>
            </Field>

            {config.audioName ? (
              <div className="rounded-[8px] border border-line bg-panel-2/60 p-2.5">
                <div className="mb-1.5 flex items-center justify-between text-[9.5px] text-ink-3">
                  <span className="inline-flex items-center gap-1">
                    <AudioWaveform size={10} /> {config.audioName}
                  </span>
                  <span className="tabular-nums">00:60 · 16kHz mono</span>
                </div>
                <div className="flex h-7 items-center gap-px">
                  {waveformHeights.map((height, index) => (
                    <span
                      key={index}
                      className={cn(
                        "flex-1 rounded-full",
                        index < 22 ? "bg-accent/70" : "bg-ink-3/25",
                      )}
                      style={{ height: `${height}%` }}
                    />
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-[8px] border border-dashed border-line px-2.5 py-3 text-[10px] text-ink-3">
                <AudioWaveform size={13} />
                {config.mode === "inference" ? "选择音频后才能运行推理测试" : "兼容性测试不需要音频"}
              </div>
            )}
          </>
        )}

        <details className="group rounded-[8px] border border-line bg-panel-2/40">
          <summary className="cursor-pointer list-none px-3 py-2 text-[11px] font-medium text-ink-2">
            准确率参考与高级参数
            <span className="ml-1.5 text-[9.5px] font-normal text-ink-3">可选</span>
          </summary>
          <div className="space-y-2.5 border-t border-line px-3 py-2.5">
            <Field
              label="人工校对参考文本"
              htmlFor="lab-reference"
              hint="提供参考文本后，真实引擎会计算 CER / WER；引擎接入前不产生任何指标。"
            >
              <Textarea
                id="lab-reference"
                value={config.referenceText}
                onChange={(event) => onChange({ referenceText: event.target.value })}
                placeholder="おはよう。今日も早いね。"
                className="min-h-16 text-[11px]"
                disabled={running}
              />
            </Field>
            <div className="grid grid-cols-2 gap-2.5">
              <Field label="语言" htmlFor="lab-language">
                <Select
                  id="lab-language"
                  value={config.language}
                  onChange={(event) => onChange({ language: event.target.value })}
                  options={[
                    { value: "日语", label: "日语" },
                    { value: "自动", label: "自动检测" },
                    { value: "英语", label: "英语" },
                  ]}
                  disabled={running}
                />
              </Field>
              <Field label="CPU 线程" htmlFor="lab-threads">
                <Input
                  id="lab-threads"
                  type="number"
                  min={1}
                  max={12}
                  value={config.threads}
                  onChange={(event) => onChange({ threads: Math.max(1, Math.min(12, Number(event.target.value) || 1)) })}
                  disabled={running}
                />
              </Field>
            </div>
            <Field
              label={`温度 ${config.temperature.toFixed(1)}`}
              hint="仅对解码采样有效；ASR 默认值建议保持 0。"
            >
              <input
                type="range"
                min={0}
                max={1}
                step={0.1}
                value={config.temperature}
                onChange={(event) => onChange({ temperature: Number(event.target.value) })}
                disabled={running}
                className="w-full accent-[var(--accent-color)]"
              />
            </Field>
          </div>
        </details>

        {variant && !variant.installed && (
          <div className="flex items-start gap-2 rounded-[7px] border border-warn/20 bg-warn/[0.05] px-2.5 py-2 text-[10px] leading-relaxed text-ink-2">
            <XCircle size={12} className="mt-px shrink-0 text-warn" />
            该量化版本尚未安装。测试会如实返回 “Missing model file”，不会显示假成功。
          </div>
        )}
        {model?.engineState === "coming_soon" && (
          <div className="flex items-start gap-2 rounded-[7px] border border-warn/20 bg-warn/[0.05] px-2.5 py-2 text-[10px] leading-relaxed text-ink-2">
            <FlaskConical size={12} className="mt-px shrink-0 text-warn" />
            该模型的推理 Adapter 尚未实现。测试会返回 “Missing runtime dependency”，并在模型中显示 Coming Soon。
          </div>
        )}

        <div className="border-t border-line pt-3">
          {running ? (
            <Button variant="danger" size="md" className="w-full" icon={<Square size={12} />} onClick={onCancel}>
              取消测试
            </Button>
          ) : (
            <Button
              variant="primary"
              size="md"
              className="w-full"
              icon={<Play size={12} />}
              disabled={!canRun}
              onClick={onRun}
            >
              {config.mode === "compatibility" ? "运行兼容性测试" : "运行推理测试"}
            </Button>
          )}
          {blockedReason && <p className="mt-1.5 text-center text-[10px] text-ink-3">{blockedReason}</p>}
          {!running && (
            <button
              onClick={() =>
                pushToast({
                  tone: "info",
                  title: "为什么测试会失败",
                  description:
                    model?.engineState === "available"
                      ? "Qwen3-4B 会通过已安装的 llama.cpp 在本机真实加载并生成译文，记录真实加载、首字与总耗时以及峰值内存；其余模型仍未接入推理适配器。"
                      : "推理引擎尚未实现。兼容性测试会检查安装记录、文件、GGUF 头部与量化并写入测试记录；任何推理指标仍为空，运行以 Missing runtime dependency 结束。",
                })
              }
              className="mt-1.5 w-full text-center text-[10px] text-ink-3 transition-colors hover:text-ink-2"
            >
              为什么无法运行？
            </button>
          )}
        </div>
      </div>
    </Panel>
  );
}
