import { Download, History, Trash2 } from "lucide-react";
import type { TestRun, TestRunStatus } from "@/domain/types";
import type { Tone } from "@/domain/labels";
import { formatDateTime } from "@/lib/format";
import { downloadJson } from "@/lib/download";
import { useModelStore } from "@/store/modelStore";
import { useAppStore } from "@/store/appStore";
import { Panel, PanelHeader } from "@/components/ui/Panel";
import { Badge } from "@/components/ui/Badge";
import { Button, IconButton } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";

const statusMeta: Record<TestRunStatus, { label: string; tone: Tone }> = {
  idle: { label: "待运行", tone: "neutral" },
  running: { label: "运行中", tone: "info" },
  passed: { label: "通过", tone: "good" },
  failed: { label: "失败", tone: "bad" },
  cancelled: { label: "已取消", tone: "neutral" },
};

/** What produced the row: nothing is labelled as inference unless an engine ran. */
const provenanceLabels: Record<TestRun["dataSource"], string> = {
  mock: "示例数据",
  engine: "真实推理",
  inspection: "文件体检",
};

export function HistoryPanel({ runs }: { runs: TestRun[] }) {
  const clearTestRuns = useModelStore((state) => state.clearTestRuns);
  const pushToast = useAppStore((state) => state.pushToast);
  const passed = runs.filter((run) => run.status === "passed").length;
  const failed = runs.filter((run) => run.status === "failed").length;

  return (
    <Panel>
      <PanelHeader
        icon={<History size={14} />}
        title="测试记录"
        description={`${runs.length} 条记录 · 通过 ${passed} · 失败 ${failed}`}
        actions={
          <>
            <Button
              size="xs"
              variant="ghost"
              icon={<Download size={11} />}
              disabled={runs.length === 0}
              onClick={() => downloadJson("koesub-test-report.json", runs)}
            >
              导出全部
            </Button>
            <Button
              size="xs"
              variant="ghost"
              icon={<Trash2 size={11} />}
              disabled={runs.length === 0}
              onClick={async () => {
                try {
                  await clearTestRuns();
                  pushToast({ tone: "neutral", title: "测试记录已清空", description: "该操作只影响本地历史记录。" });
                } catch (error) {
                  pushToast({
                    tone: "bad",
                    title: "清空失败",
                    description: error instanceof Error ? error.message : String(error),
                  });
                }
              }}
            >
              清空
            </Button>
          </>
        }
      />
      {runs.length === 0 ? (
        <EmptyState
          icon={<History size={18} />}
          title="还没有测试记录"
          description="每次兼容性或推理测试都会自动保存时间、设备、指标与日志。"
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-y border-line bg-panel-2/40 text-[9.5px] uppercase tracking-[0.06em] text-ink-3">
                <th className="px-4 py-2 font-medium">时间</th>
                <th className="px-3 py-2 font-medium">模型</th>
                <th className="px-3 py-2 font-medium">量化 / 运行时</th>
                <th className="px-3 py-2 font-medium">音频</th>
                <th className="px-3 py-2 font-medium">状态</th>
                <th className="px-3 py-2 font-medium">加载</th>
                <th className="px-3 py-2 font-medium">RTF</th>
                <th className="px-3 py-2 font-medium">内存</th>
                <th className="px-3 py-2 font-medium">CER</th>
                <th className="px-4 py-2 text-right font-medium">报告</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((run) => {
                const meta = statusMeta[run.status];
                return (
                  <tr key={run.id} className="border-b border-line/60 text-[10.5px] last:border-0 hover:bg-panel-2/50">
                    <td className="whitespace-nowrap px-4 py-2 text-ink-3">{formatDateTime(run.startedAt)}</td>
                    <td className="px-3 py-2">
                      <div className="font-medium text-ink">{run.modelName}</div>
                      <div className="text-[9px] text-ink-3">
                        {provenanceLabels[run.dataSource]} · {run.variantId}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-ink-2">
                      {run.quantization.toUpperCase()} · {run.backend.toUpperCase()}
                    </td>
                    <td className="max-w-[140px] truncate px-3 py-2 font-mono text-[9.5px] text-ink-3">{run.audioName}</td>
                    <td className="px-3 py-2">
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                    </td>
                    <td className="px-3 py-2 tabular-nums text-ink-2">
                      {run.metrics.loadMs != null ? `${Math.round(run.metrics.loadMs)} ms` : "—"}
                    </td>
                    <td className="px-3 py-2 tabular-nums text-ink-2">
                      {run.metrics.realTimeFactor != null ? run.metrics.realTimeFactor.toFixed(2) : "—"}
                    </td>
                    <td className="px-3 py-2 tabular-nums text-ink-2">
                      {run.metrics.peakMemoryMb != null ? `${run.metrics.peakMemoryMb} MB` : "—"}
                    </td>
                    <td className="px-3 py-2 tabular-nums text-ink-2">
                      {run.metrics.cer != null ? `${(run.metrics.cer * 100).toFixed(2)}%` : "—"}
                    </td>
                    <td className="px-4 py-2 text-right">
                      <IconButton label="导出测试报告 JSON" onClick={() => downloadJson(`koesub-test-${run.id}.json`, run)}>
                        <Download size={12} />
                      </IconButton>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="border-t border-line px-4 py-2 text-[9.5px] text-ink-3">
        测试记录包含设备信息、参数、指标与日志。记录中不会保存完整本地路径。
      </div>
    </Panel>
  );
}
