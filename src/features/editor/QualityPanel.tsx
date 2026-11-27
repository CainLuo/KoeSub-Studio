import { useMemo } from "react";
import { ShieldCheck, TriangleAlert } from "lucide-react";
import type { SubtitleCue } from "@/domain/types";
import { analyzeSubtitleQuality } from "@/domain/quality";
import { Panel, PanelHeader } from "@/components/ui/Panel";
import { Badge } from "@/components/ui/Badge";
import { cn } from "@/lib/cn";

export function QualityPanel({
  cues,
  onSelectCue,
}: {
  cues: SubtitleCue[];
  onSelectCue: (cueId: string) => void;
}) {
  const report = useMemo(() => analyzeSubtitleQuality(cues), [cues]);
  const topIssues = [...report.issues]
    .sort((a, b) => (a.severity === b.severity ? a.order - b.order : a.severity === "error" ? -1 : 1))
    .slice(0, 6);

  return (
    <Panel>
      <PanelHeader
        icon={<ShieldCheck size={14} />}
        title="字幕质量检查"
        description="导出前实时检查时长、重叠、空文本与阅读速度"
        actions={
          <Badge tone={report.errorCount > 0 ? "bad" : report.warningCount > 0 ? "warn" : "good"}>
            {report.errorCount > 0
              ? `${report.errorCount} 个错误`
              : report.warningCount > 0
                ? `${report.warningCount} 个提示`
                : "通过"}
          </Badge>
        }
      />
      <div className="grid grid-cols-3 gap-px border-y border-line bg-line">
        <div className="bg-panel px-3 py-2">
          <div className="text-[9px] uppercase tracking-[0.08em] text-ink-3">检查字幕</div>
          <div className="mt-0.5 text-[14px] font-semibold tabular-nums text-ink">{report.checkedCueCount}</div>
        </div>
        <div className="bg-panel px-3 py-2">
          <div className="text-[9px] uppercase tracking-[0.08em] text-ink-3">错误</div>
          <div className={cn("mt-0.5 text-[14px] font-semibold tabular-nums", report.errorCount > 0 ? "text-bad" : "text-ink")}>
            {report.errorCount}
          </div>
        </div>
        <div className="bg-panel px-3 py-2">
          <div className="text-[9px] uppercase tracking-[0.08em] text-ink-3">提示</div>
          <div className={cn("mt-0.5 text-[14px] font-semibold tabular-nums", report.warningCount > 0 ? "text-warn" : "text-ink")}>
            {report.warningCount}
          </div>
        </div>
      </div>
      <div className="max-h-[176px] overflow-y-auto p-2">
        {topIssues.length === 0 ? (
          <div className="px-2 py-3 text-[10.5px] text-ink-3">没有发现时间轴或文本问题。</div>
        ) : (
          topIssues.map((issue, index) => (
            <button
              key={`${issue.cueId}-${issue.type}-${index}`}
              onClick={() => onSelectCue(issue.cueId)}
              className="flex w-full items-start gap-2 rounded-[6px] px-2 py-1.5 text-left transition-colors hover:bg-panel-2"
            >
              <TriangleAlert
                size={11}
                className={cn("mt-px shrink-0", issue.severity === "error" ? "text-bad" : "text-warn")}
              />
              <span className="min-w-0 flex-1">
                <span className="block text-[10.5px] text-ink-2">
                  #{String(issue.order).padStart(3, "0")} · {issue.message}
                </span>
              </span>
            </button>
          ))
        )}
      </div>
    </Panel>
  );
}
