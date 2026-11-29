import { useMemo, useState } from "react";
import { GitCompareArrows, ListChecks, Play, Square } from "lucide-react";
import type { ModelRecord, TestRun } from "@/domain/types";
import { formatBytes } from "@/lib/format";
import { runLabTest, EngineUnavailableError, LabCancelledError } from "@/services/labService";
import { useModelStore } from "@/store/modelStore";
import { useAppStore } from "@/store/appStore";
import { Panel, PanelHeader } from "@/components/ui/Panel";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Progress } from "@/components/ui/Progress";
import { EmptyState } from "@/components/ui/EmptyState";
import { CompatibilityBadge } from "@/components/domain/StatusBadges";
import { pickDefaultBackend, pickDefaultVariant } from "@/features/lab/labConfig";
import { cn } from "@/lib/cn";

type RowStatus = "queued" | "running" | "passed" | "failed" | "cancelled";

interface CompareRow {
  modelId: string;
  status: RowStatus;
  run?: TestRun;
}

const rowStatusMeta: Record<RowStatus, { label: string; tone: "neutral" | "info" | "good" | "bad" }> = {
  queued: { label: "排队", tone: "neutral" },
  running: { label: "运行中", tone: "info" },
  passed: { label: "通过", tone: "good" },
  failed: { label: "失败", tone: "bad" },
  cancelled: { label: "已取消", tone: "neutral" },
};

export function ComparePanel({
  models,
  audioName,
  referenceText,
}: {
  models: ModelRecord[];
  audioName: string;
  referenceText: string;
}) {
  const addTestRun = useModelStore((state) => state.addTestRun);
  const pushToast = useAppStore((state) => state.pushToast);
  const asrModels = useMemo(
    () => models.filter((model) => model.category === "asr" && model.variants.some((variant) => variant.installed)),
    [models],
  );
  const [selected, setSelected] = useState<string[]>(() => asrModels.map((model) => model.id));
  const [rows, setRows] = useState<CompareRow[]>([]);
  const [running, setRunning] = useState(false);
  const [controller, setController] = useState<AbortController | null>(null);
  const [currentLog, setCurrentLog] = useState("");
  const [progress, setProgress] = useState(0);

  const toggleModel = (modelId: string) => {
    setSelected((current) =>
      current.includes(modelId) ? current.filter((id) => id !== modelId) : [...current, modelId],
    );
  };

  const start = async () => {
    if (running) return;
    const targets = asrModels.filter((model) => selected.includes(model.id));
    if (targets.length === 0) {
      pushToast({ tone: "warn", title: "请至少选择一个模型" });
      return;
    }
    if (!audioName.trim()) {
      pushToast({ tone: "warn", title: "缺少测试音频", description: "请在「单模型测试」中选择音频后再开始对比。" });
      return;
    }
    const abortController = new AbortController();
    setController(abortController);
    setRunning(true);
    setRows(targets.map((model) => ({ modelId: model.id, status: "queued" })));

    try {
      for (let index = 0; index < targets.length; index += 1) {
        const model = targets[index];
        if (!model) continue;
        if (abortController.signal.aborted) break;
        setRows((current) =>
          current.map((row) => (row.modelId === model.id ? { ...row, status: "running" } : row)),
        );
        setCurrentLog(`序列加载 ${model.name} · 避免同时占用内存`);
        const variant = pickDefaultVariant(model);
        const run = await runLabTest(
          {
            mode: "inference",
            model,
            variant,
            backend: pickDefaultBackend(variant),
            deviceLabel: "未检测",
            audioName,
            referenceText,
            language: "日语",
            threads: 8,
            temperature: 0,
            directory: useAppStore.getState().settings.modelDirectory,
          },
          {
            signal: abortController.signal,
            onProgress: (value) => {
              const overall = ((index + value / 100) / targets.length) * 100;
              setProgress(overall);
            },
            onLog: (line) => setCurrentLog(line.message),
          },
        );
        addTestRun(run);
        setRows((current) =>
          current.map((row) =>
            row.modelId === model.id ? { ...row, status: run.status === "passed" ? "passed" : "failed", run } : row,
          ),
        );
      }
      if (!abortController.signal.aborted) {
        setProgress(100);
        pushToast({ tone: "good", title: "多模型对比结束", description: `${targets.length} 个模型已完成串行测试。` });
      }
    } catch (error) {
      // Any terminal failure leaves no measurement, so pending rows must stop
      // showing 「运行中」 and the bar must not read as completed.
      const failPendingRows = () =>
        setRows((current) =>
          current.map((row) =>
            row.status === "running" || row.status === "queued" ? { ...row, status: "failed" } : row,
          ),
        );
      if (error instanceof LabCancelledError) {
        setRows((current) =>
          current.map((row) =>
            row.status === "running" || row.status === "queued" ? { ...row, status: "cancelled" } : row,
          ),
        );
      } else if (error instanceof EngineUnavailableError) {
        failPendingRows();
        setProgress(0);
        pushToast({ tone: "bad", title: "测试未执行", description: error.message });
      } else {
        failPendingRows();
        setProgress(0);
        pushToast({ tone: "bad", title: "对比测试异常", description: String(error) });
      }
    } finally {
      setRunning(false);
      setController(null);
      setCurrentLog("");
    }
  };

  const cancel = () => controller?.abort();

  const completed = rows.filter((row) => row.run);

  return (
    <div className="space-y-3">
      <Panel>
        <PanelHeader
          icon={<GitCompareArrows size={14} />}
          title="多模型对比"
          description="对同一音频独立识别，按串行方式加载以避免内存不足"
          actions={<Badge tone="neutral">NOT_IMPLEMENTED</Badge>}
        />
        <div className="px-4 pb-4">
          {asrModels.length === 0 ? (
            <EmptyState
              icon={<ListChecks size={18} />}
              title="没有已安装的 ASR 模型"
              description="先在模型中心安装至少一个 ASR 模型，再进行对比测试。"
              className="py-8"
            />
          ) : (
            <>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {asrModels.map((model) => {
                  const variant = pickDefaultVariant(model);
                  const checked = selected.includes(model.id);
                  return (
                    <button
                      key={model.id}
                      onClick={() => toggleModel(model.id)}
                      disabled={running}
                      className={cn(
                        "flex items-start gap-2.5 rounded-[8px] border px-3 py-2.5 text-left transition-colors disabled:opacity-60",
                        checked ? "border-accent/30 bg-accent/[0.05]" : "border-line bg-panel-2/50 hover:border-line-strong",
                      )}
                    >
                      <span
                        className={cn(
                          "mt-0.5 flex size-3.5 shrink-0 items-center justify-center rounded-[4px] border",
                          checked ? "border-accent bg-accent text-white" : "border-line-strong",
                        )}
                      >
                        {checked && <span className="text-[9px] leading-none">✓</span>}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-[11.5px] font-medium text-ink">{model.name}</span>
                          <CompatibilityBadge status={variant.compatibility} />
                        </span>
                        <span className="mt-0.5 block text-[9.5px] text-ink-3">
                          {variant.quantization.toUpperCase()} · {formatBytes(variant.sizeBytes)} · {model.architecture}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="mt-3 flex items-center gap-2">
                {running ? (
                  <Button variant="danger" size="sm" icon={<Square size={11} />} onClick={cancel}>
                    取消对比
                  </Button>
                ) : (
                  <Button variant="primary" size="sm" icon={<Play size={11} />} onClick={start}>
                    开始对比测试
                  </Button>
                )}
                <span className="text-[10px] text-ink-3">
                  已选 {selected.length} 个 · 音频：{audioName || "未选择"}
                </span>
              </div>

              {running && (
                <div className="mt-3">
                  <Progress value={progress} animated />
                  <div className="mt-1 truncate font-mono text-[9.5px] text-ink-3">› {currentLog}</div>
                </div>
              )}

              {rows.length > 0 && (
                <div className="mt-3 overflow-hidden rounded-[8px] border border-line">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-line bg-panel-2/60 text-[9.5px] uppercase tracking-[0.06em] text-ink-3">
                        <th className="px-3 py-2 font-medium">模型</th>
                        <th className="px-3 py-2 font-medium">状态</th>
                        <th className="px-3 py-2 font-medium">加载</th>
                        <th className="px-3 py-2 font-medium">RTF</th>
                        <th className="px-3 py-2 font-medium">CER</th>
                        <th className="px-3 py-2 font-medium">内存</th>
                        <th className="px-3 py-2 font-medium">识别文本</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => {
                        const model = models.find((item) => item.id === row.modelId);
                        const meta = rowStatusMeta[row.status];
                        return (
                          <tr key={row.modelId} className="border-b border-line/60 text-[10.5px] last:border-0">
                            <td className="px-3 py-2 font-medium text-ink">{model?.name ?? row.modelId}</td>
                            <td className="px-3 py-2"><Badge tone={meta.tone}>{meta.label}</Badge></td>
                            <td className="px-3 py-2 tabular-nums text-ink-2">
                              {row.run?.metrics.loadMs != null ? `${Math.round(row.run.metrics.loadMs)} ms` : "—"}
                            </td>
                            <td className="px-3 py-2 tabular-nums text-ink-2">
                              {row.run?.metrics.realTimeFactor != null ? row.run.metrics.realTimeFactor.toFixed(2) : "—"}
                            </td>
                            <td className="px-3 py-2 tabular-nums text-ink-2">
                              {row.run?.metrics.cer != null ? `${(row.run.metrics.cer * 100).toFixed(2)}%` : "—"}
                            </td>
                            <td className="px-3 py-2 tabular-nums text-ink-2">
                              {row.run?.metrics.peakMemoryMb != null ? `${row.run.metrics.peakMemoryMb} MB` : "—"}
                            </td>
                            <td className="max-w-[260px] px-3 py-2">
                              <span className="line-clamp-1 text-ink-2">
                                {row.run?.errorSummary ?? row.run?.transcript ?? "—"}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {completed.length > 1 && (
                <p className="mt-2 text-[9.5px] text-ink-3">
                  只有真实引擎返回的实测结果才会写入历史；当前没有任何可用引擎。
                </p>
              )}
            </>
          )}
        </div>
      </Panel>
    </div>
  );
}
