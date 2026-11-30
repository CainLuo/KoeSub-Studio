import { useEffect, useRef } from "react";
import {
  Activity,
  Copy,
  Download,
  FileAudio,
  Gauge,
  HardDrive,
  ScrollText,
  Timer,
  TriangleAlert,
} from "lucide-react";
import type { TestLogLine, TestRun, TestRunStatus } from "@/domain/types";
import type { Tone } from "@/domain/labels";
import { formatBytes } from "@/lib/format";
import { downloadJson } from "@/lib/download";
import { useAppStore } from "@/store/appStore";
import { Panel, PanelHeader } from "@/components/ui/Panel";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Progress } from "@/components/ui/Progress";
import { EmptyState } from "@/components/ui/EmptyState";
import { cn } from "@/lib/cn";

const statusMeta: Record<TestRunStatus, { label: string; tone: Tone }> = {
  idle: { label: "待运行", tone: "neutral" },
  running: { label: "运行中", tone: "info" },
  passed: { label: "通过", tone: "good" },
  failed: { label: "失败", tone: "bad" },
  cancelled: { label: "已取消", tone: "neutral" },
};

const levelColor: Record<TestLogLine["level"], string> = {
  debug: "text-ink-3",
  info: "text-info",
  warn: "text-warn",
  error: "text-bad",
};

function MetricCell({
  label,
  value,
  icon,
  tone = "neutral",
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  tone?: Tone;
}) {
  const valueTone =
    tone === "good" ? "text-good" : tone === "warn" ? "text-warn" : tone === "bad" ? "text-bad" : "text-ink";
  return (
    <div className="rounded-[8px] border border-line bg-panel-2/50 px-2.5 py-2">
      <div className="flex items-center gap-1.5 text-[9px] uppercase tracking-[0.06em] text-ink-3">
        {icon}
        {label}
      </div>
      <div className={cn("mt-1 truncate text-[13px] font-semibold tabular-nums", valueTone)}>{value}</div>
    </div>
  );
}

export function LabResultPanel({
  status,
  progress,
  stageLabel,
  logs,
  run,
}: {
  status: TestRunStatus;
  progress: number;
  stageLabel: string;
  logs: TestLogLine[];
  run: TestRun | null;
}) {
  const logEndRef = useRef<HTMLDivElement>(null);
  const pushToast = useAppStore((state) => state.pushToast);
  const meta = statusMeta[status];

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ block: "end" });
  }, [logs.length]);

  const copyLogs = async () => {
    const text = logs
      .map((line) => `${new Date(line.at).toLocaleTimeString("zh-CN")} [${line.level.toUpperCase()}] ${line.message}`)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      pushToast({ tone: "good", title: "日志已复制" });
    } catch {
      pushToast({ tone: "bad", title: "复制失败", description: "当前环境不允许访问剪贴板。" });
    }
  };

  const metrics = run?.metrics;
  const rtfTone = metrics?.realTimeFactor == null ? "neutral" : metrics.realTimeFactor < 0.3 ? "good" : "warn";

  return (
    <div className="space-y-3">
      <Panel>
        <PanelHeader
          icon={<Activity size={14} />}
          title="运行状态"
          description={run ? `${run.modelName} · ${run.variantId}` : "尚未执行测试"}
          actions={
            <div className="flex items-center gap-1.5">
              <Badge
                tone={
                  run?.dataSource === "engine"
                    ? "good"
                    : run?.dataSource === "inspection"
                      ? "info"
                      : "neutral"
                }
              >
                {run?.dataSource === "engine"
                  ? "真实推理"
                  : run?.dataSource === "inspection"
                    ? "文件体检"
                    : "NOT_IMPLEMENTED"}
              </Badge>
              <Badge tone={meta.tone} dot>{meta.label}</Badge>
            </div>
          }
        />
        <div className="px-4 pb-4">
          <div className="flex items-center justify-between text-[10.5px]">
            <span className="text-ink-3">{stageLabel || (status === "idle" ? "等待配置" : "—")}</span>
            <span className="tabular-nums text-ink-2">{Math.round(progress)}%</span>
          </div>
          <Progress
            value={progress}
            tone={status === "failed" ? "bad" : status === "passed" ? "good" : "accent"}
            animated={status === "running"}
            className="mt-1.5"
            label="测试进度"
          />
          <div className="mt-2 grid grid-cols-2 gap-1.5 text-[10px] sm:grid-cols-4">
            <div className="rounded-[6px] border border-line bg-panel-2/40 px-2 py-1.5">
              <div className="text-[9px] text-ink-3">运行时</div>
              <div className="mt-0.5 truncate font-medium text-ink-2">{run ? run.backend.toUpperCase() : "—"}</div>
            </div>
            <div className="rounded-[6px] border border-line bg-panel-2/40 px-2 py-1.5">
              <div className="text-[9px] text-ink-3">设备</div>
              <div className="mt-0.5 truncate font-medium text-ink-2">{run?.deviceLabel ?? "—"}</div>
            </div>
            <div className="rounded-[6px] border border-line bg-panel-2/40 px-2 py-1.5">
              <div className="text-[9px] text-ink-3">量化</div>
              <div className="mt-0.5 truncate font-medium text-ink-2">{run?.quantization.toUpperCase() ?? "—"}</div>
            </div>
            <div className="rounded-[6px] border border-line bg-panel-2/40 px-2 py-1.5">
              <div className="text-[9px] text-ink-3">音频</div>
              <div className="mt-0.5 truncate font-medium text-ink-2">{run?.audioName || "—"}</div>
            </div>
          </div>
        </div>
      </Panel>

      <Panel>
        <PanelHeader
          icon={<Gauge size={14} />}
          title="性能指标"
          description="缺失的指标保持为空，不伪造置信度"
          actions={
            run && (
              <Button
                size="xs"
                variant="ghost"
                icon={<Download size={11} />}
                onClick={() => downloadJson(`koesub-test-${run.id}.json`, run)}
              >
                导出 JSON
              </Button>
            )
          }
        />
        <div className="grid grid-cols-3 gap-2 px-4 pb-4">
          <MetricCell label="加载时间" value={metrics?.loadMs != null ? `${Math.round(metrics.loadMs)} ms` : "—"} icon={<Timer size={10} />} />
          <MetricCell label="首次推理" value={metrics?.firstTokenMs != null ? `${Math.round(metrics.firstTokenMs)} ms` : "—"} icon={<Activity size={10} />} />
          <MetricCell label="总耗时" value={metrics?.totalMs != null ? `${(metrics.totalMs / 1000).toFixed(1)} s` : "—"} icon={<Timer size={10} />} />
          <MetricCell
            label="实时率 RTF"
            value={metrics?.realTimeFactor != null ? metrics.realTimeFactor.toFixed(2) : "—"}
            icon={<Gauge size={10} />}
            tone={rtfTone}
          />
          <MetricCell
            label="峰值内存"
            value={metrics?.peakMemoryMb != null ? `${metrics.peakMemoryMb} MB` : "—"}
            icon={<HardDrive size={10} />}
          />
          <MetricCell
            label="音频时长"
            value={metrics?.audioDurationMs != null ? `${Math.round(metrics.audioDurationMs / 1000)} s` : "—"}
            icon={<FileAudio size={10} />}
          />
        </div>
        {metrics?.cer != null && (
          <div className="mx-4 mb-4 flex items-center gap-4 rounded-[7px] border border-line bg-panel-2/40 px-3 py-2 text-[10.5px]">
            <span className="text-ink-3">CER <span className="ml-1 font-semibold tabular-nums text-ink">{(metrics.cer * 100).toFixed(2)}%</span></span>
            <span className="text-ink-3">WER <span className="ml-1 font-semibold tabular-nums text-ink">{((metrics.wer ?? 0) * 100).toFixed(2)}%</span></span>
            <span className="text-ink-3">漏句 <span className="ml-1 font-semibold tabular-nums text-ink">{((metrics.missingLineRate ?? 0) * 100).toFixed(1)}%</span></span>
            <span className="ml-auto text-[9.5px] text-warn">实测值</span>
          </div>
        )}
      </Panel>

      <Panel>
        <PanelHeader
          icon={<ScrollText size={14} />}
          title={
            run?.modelName.includes("VAD")
              ? "检测结果"
              : run?.dataSource === "engine"
                ? "生成译文"
                : "日语识别结果"
          }
          description={
            run?.dataSource === "engine"
              ? "由本机 llama.cpp 真实生成；未做参考文本评分"
              : "体检记录不含识别文本；引擎未接入时也不会产生"
          }
        />
        <div className="px-4 pb-4">
          {run?.errorSummary ? (
            <div className="flex items-start gap-2 rounded-[8px] border border-bad/25 bg-bad/[0.06] px-3 py-2.5">
              <TriangleAlert size={14} className="mt-px shrink-0 text-bad" />
              <div>
                <div className="text-[11px] font-medium text-bad">Compatibility Test Failed</div>
                <p className="mt-0.5 font-mono text-[10px] leading-relaxed text-ink-2">{run.errorSummary}</p>
              </div>
            </div>
          ) : run?.transcript ? (
            <pre className="whitespace-pre-wrap rounded-[8px] border border-line bg-panel-2/50 px-3 py-2.5 font-sans text-[12.5px] leading-relaxed text-ink">
              {run.transcript}
            </pre>
          ) : status === "idle" ? (
            <EmptyState
              icon={<ScrollText size={17} />}
              title="等待测试"
              description="选择模型与音频后运行测试。结果、日志与指标会显示在这里。"
              className="py-8"
            />
          ) : (
            <div className="rounded-[8px] border border-dashed border-line px-3 py-6 text-center text-[11px] text-ink-3">
              本次运行没有识别文本
            </div>
          )}
          {run?.referenceText && (
            <div className="mt-2 rounded-[7px] border border-line bg-panel-2/40 px-3 py-2">
              <div className="text-[9px] uppercase tracking-[0.08em] text-ink-3">参考文本</div>
              <p className="mt-0.5 text-[11px] leading-relaxed text-ink-2">{run.referenceText}</p>
            </div>
          )}
        </div>
      </Panel>

      <Panel>
        <PanelHeader
          icon={<ScrollText size={14} />}
          title="运行日志"
          description={`${logs.length} 条 · 自动滚动`}
          actions={
            <Button size="xs" variant="ghost" icon={<Copy size={11} />} onClick={copyLogs} disabled={logs.length === 0}>
              复制
            </Button>
          }
        />
        <div className="mx-4 mb-4 h-[190px] overflow-y-auto rounded-[8px] border border-line bg-[#08080c] px-2.5 py-2 font-mono text-[10px] leading-[1.75]">
          {logs.length === 0 ? (
            <div className="px-1 py-2 text-ink-3/70">// 运行测试后，日志会实时输出到这里</div>
          ) : (
            logs.map((line) => (
              <div key={line.id} className="flex gap-2">
                <span className="shrink-0 text-ink-3/60">
                  {new Date(line.at).toLocaleTimeString("zh-CN", { hour12: false })}
                </span>
                <span className={cn("w-10 shrink-0 uppercase", levelColor[line.level])}>{line.level}</span>
                <span className="min-w-0 break-words text-ink-2">{line.message}</span>
              </div>
            ))
          )}
          <div ref={logEndRef} />
        </div>
        <div className="px-4 pb-3 text-[9.5px] text-ink-3">
          模型内存预算：{run ? formatBytes(run.metrics.peakMemoryMb ? run.metrics.peakMemoryMb * 1024 ** 2 : 0) : "—"} · 日志中不会记录完整本地路径
        </div>
      </Panel>
    </div>
  );
}
