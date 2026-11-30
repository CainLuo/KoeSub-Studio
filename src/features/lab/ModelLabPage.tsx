import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FlaskConical, Info, TestTube2 } from "lucide-react";
import { useModelStore } from "@/store/modelStore";
import { useAppStore } from "@/store/appStore";
import { SectionHeading } from "@/components/ui/Panel";
import { Tabs } from "@/components/ui/Tabs";
import { LabConfigPanel } from "@/features/lab/LabConfigPanel";
import { LabResultPanel } from "@/features/lab/LabResultPanel";
import { ComparePanel } from "@/features/lab/ComparePanel";
import { HistoryPanel } from "@/features/lab/HistoryPanel";
import { useLabRunner } from "@/features/lab/useLabRunner";
import {
  createDefaultLabConfig,
  describeDevice,
  type LabConfigState,
} from "@/features/lab/labConfig";

type LabTab = "single" | "compare" | "history";

export function ModelLabPage() {
  const models = useModelStore((state) => state.models);
  const testRuns = useModelStore((state) => state.testRuns);
  const modelDirectory = useAppStore((state) => state.settings.modelDirectory);
  const llmContextLength = useAppStore((state) => state.settings.llmContextLength);
  const llmTimeoutSeconds = useAppStore((state) => state.settings.llmTimeoutSeconds);
  const pushToast = useAppStore((state) => state.pushToast);
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState<LabTab>("single");
  const [config, setConfig] = useState<LabConfigState>(() =>
    createDefaultLabConfig(models, searchParams.get("model") ?? undefined),
  );
  const runner = useLabRunner();

  const selectedModel = useMemo(
    () => models.find((model) => model.id === config.modelId),
    [models, config.modelId],
  );
  const selectedVariant = selectedModel?.variants.find((variant) => variant.id === config.variantId);

  const updateConfig = (patch: Partial<LabConfigState>) =>
    setConfig((current) => ({ ...current, ...patch }));

  const handleRun = () => {
    if (!selectedModel || !selectedVariant) {
      pushToast({ tone: "bad", title: "无法开始测试", description: "请选择有效的模型与量化版本。" });
      return;
    }
    void runner.start({
      mode: config.mode,
      model: selectedModel,
      variant: selectedVariant,
      backend: config.backend,
      deviceLabel: describeDevice(config),
      audioName: config.audioName.trim(),
      prompt: config.prompt.trim(),
      referenceText: config.referenceText.trim(),
      language: config.language,
      threads: config.threads,
      temperature: config.temperature,
      contextLength: llmContextLength,
      timeoutSeconds: llmTimeoutSeconds,
      directory: modelDirectory,
    });
  };

  return (
    <div className="space-y-4 animate-fade-up">
      <SectionHeading
        eyebrow="Model Test Lab"
        title="模型实验室"
        description="在应用内完成模型兼容性、推理性能与准确率验证。测试通过的模型才可以进入正式字幕流水线。"
        actions={
          <div className="flex items-center gap-2 rounded-[8px] border border-line bg-panel px-3 py-1.5 text-[10.5px] text-ink-3">
            <TestTube2 size={12} />
            {testRuns.length} 条测试记录
          </div>
        }
      />

      <div className="flex items-center gap-2.5 rounded-[10px] border border-warn/20 bg-warn/[0.045] px-3.5 py-2.5">
        <FlaskConical size={14} className="shrink-0 text-warn" />
        <p className="flex-1 text-[11px] leading-relaxed text-ink-2">
          <span className="font-medium text-warn">部分模型可用：</span>
          Qwen3-4B 已接入本机 llama.cpp 的 CPU 推理，推理测试会真实加载模型并记录测得的耗时与内存；
          其余模型的推理适配器尚未实现，兼容性测试只检查安装记录、磁盘文件、GGUF 头部与量化声明，
          运行以
          <span className="mx-1 rounded bg-warn/10 px-1 font-mono text-[9.5px] text-warn">Missing runtime dependency</span>
          结束。
        </p>
        <Info size={13} className="hidden shrink-0 text-ink-3 sm:block" />
      </div>

      <Tabs
        items={[
          { id: "single", label: "单模型测试" },
          { id: "compare", label: "多模型对比" },
          { id: "history", label: "历史记录", count: testRuns.length },
        ]}
        value={tab}
        onChange={(id) => setTab(id as LabTab)}
      />

      {tab === "single" && (
        <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[352px_minmax(0,1fr)]">
          <LabConfigPanel
            models={models}
            config={config}
            onChange={updateConfig}
            running={runner.status === "running"}
            onRun={handleRun}
            onCancel={runner.cancel}
          />
          <LabResultPanel
            status={runner.status}
            progress={runner.progress}
            stageLabel={runner.stageLabel}
            logs={runner.logs}
            run={runner.run}
          />
        </div>
      )}

      {tab === "compare" && (
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-[8px] border border-line bg-panel px-3 py-2 text-[10.5px] text-ink-3">
            <span>
              共享音频来自单模型测试配置：{config.audioName || "尚未选择"}。默认串行加载模型，避免 16GB 设备内存不足。
            </span>
            <button onClick={() => setTab("single")} className="shrink-0 font-medium text-accent hover:underline">
              返回配置
            </button>
          </div>
          <ComparePanel models={models} audioName={config.audioName} referenceText={config.referenceText} />
        </div>
      )}

      {tab === "history" && <HistoryPanel runs={testRuns} />}
    </div>
  );
}
