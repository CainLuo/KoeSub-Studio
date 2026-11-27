import { useEffect, useState } from "react";
import { AlertTriangle, Trash2 } from "lucide-react";
import type { SubtitleCue } from "@/domain/types";
import { formatSrtTime, parseTimecode } from "@/lib/format";
import { issueLabels } from "@/domain/labels";
import { CueStatusBadge } from "@/components/domain/StatusBadges";
import { IconButton } from "@/components/ui/Button";
import { cn } from "@/lib/cn";

export function CueRow({
  cue,
  active,
  onSelect,
  onUpdate,
  onDelete,
}: {
  cue: SubtitleCue;
  active: boolean;
  onSelect: () => void;
  onUpdate: (patch: Partial<SubtitleCue>) => void;
  onDelete: () => void;
}) {
  const [japanese, setJapanese] = useState(cue.japanese);
  const [chinese, setChinese] = useState(cue.chinese);
  const [startText, setStartText] = useState(formatSrtTime(cue.startMs));
  const [endText, setEndText] = useState(formatSrtTime(cue.endMs));

  useEffect(() => {
    setJapanese(cue.japanese);
    setChinese(cue.chinese);
    setStartText(formatSrtTime(cue.startMs));
    setEndText(formatSrtTime(cue.endMs));
  }, [cue.japanese, cue.chinese, cue.startMs, cue.endMs]);

  const commitJapanese = () => {
    const trimmed = japanese.trim();
    if (trimmed !== cue.japanese) onUpdate({ japanese: trimmed });
  };

  const commitChinese = () => {
    const trimmed = chinese.trim();
    if (trimmed !== cue.chinese) onUpdate({ chinese: trimmed });
  };

  const commitTiming = () => {
    const start = parseTimecode(startText);
    const end = parseTimecode(endText);
    if (start === null || end === null || end <= start) {
      setStartText(formatSrtTime(cue.startMs));
      setEndText(formatSrtTime(cue.endMs));
      return;
    }
    if (start !== cue.startMs || end !== cue.endMs) {
      onUpdate({ startMs: start, endMs: end });
    }
  };

  return (
    <div
      onClick={onSelect}
      className={cn(
        "group relative cursor-pointer border-b border-line/60 px-3 py-2.5 transition-colors last:border-0",
        active ? "bg-accent/[0.055]" : "hover:bg-panel-2/60",
      )}
    >
      {active && <span className="absolute inset-y-2 left-0 w-[2px] rounded-full bg-accent" />}
      <div className="flex gap-2.5">
        <div className="w-[104px] shrink-0">
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-[9.5px] text-ink-3">#{String(cue.order).padStart(3, "0")}</span>
            <span className="font-mono text-[9px] text-ink-3/70">
              {((cue.endMs - cue.startMs) / 1000).toFixed(1)}s
            </span>
          </div>
          <input
            value={startText}
            onClick={(event) => event.stopPropagation()}
            onChange={(event) => setStartText(event.target.value)}
            onBlur={commitTiming}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
            spellCheck={false}
            aria-label={`字幕 ${cue.order} 开始时间`}
            className="mt-1 w-full rounded border border-transparent bg-transparent px-1 py-px font-mono text-[9px] tabular-nums text-ink-2 transition-colors hover:border-line focus:border-accent/50 focus:bg-panel-2 focus:outline-none"
          />
          <input
            value={endText}
            onClick={(event) => event.stopPropagation()}
            onChange={(event) => setEndText(event.target.value)}
            onBlur={commitTiming}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
            spellCheck={false}
            aria-label={`字幕 ${cue.order} 结束时间`}
            className="w-full rounded border border-transparent bg-transparent px-1 py-px font-mono text-[9px] tabular-nums text-ink-3 transition-colors hover:border-line focus:border-accent/50 focus:bg-panel-2 focus:outline-none"
          />
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <textarea
            value={japanese}
            onClick={(event) => event.stopPropagation()}
            onFocus={onSelect}
            onChange={(event) => setJapanese(event.target.value)}
            onBlur={commitJapanese}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === "Enter") event.currentTarget.blur();
            }}
            rows={1}
            spellCheck={false}
            aria-label={`字幕 ${cue.order} 日语原文`}
            className="w-full resize-none rounded border border-transparent bg-transparent px-1 py-0.5 text-[12.5px] leading-relaxed text-ink transition-colors hover:border-line/70 focus:border-accent/50 focus:bg-panel-2 focus:outline-none"
            placeholder="日语原文…"
          />
          <textarea
            value={chinese}
            onClick={(event) => event.stopPropagation()}
            onFocus={onSelect}
            onChange={(event) => setChinese(event.target.value)}
            onBlur={commitChinese}
            rows={1}
            spellCheck={false}
            aria-label={`字幕 ${cue.order} 中文翻译`}
            className="w-full resize-none rounded border border-transparent bg-transparent px-1 py-0.5 text-[11.5px] leading-relaxed text-ink-2 transition-colors hover:border-line/70 focus:border-accent/50 focus:bg-panel-2 focus:outline-none"
            placeholder="中文翻译…"
          />
          <div className="flex items-center gap-1.5 px-1">
            <CueStatusBadge status={cue.status} />
            {cue.issues.slice(0, 2).map((issue) => (
              <span key={issue} className="inline-flex items-center gap-0.5 text-[8.5px] text-warn">
                <AlertTriangle size={8} />
                {issueLabels[issue] ?? issue}
              </span>
            ))}
            {cue.startMs > cue.endMs && <span className="text-[8.5px] text-bad">时间异常</span>}
          </div>
        </div>

        <div className="flex w-5 shrink-0 flex-col items-center gap-1 pt-0.5">
          <IconButton
            label={`删除字幕 ${cue.order}`}
            className="size-5 opacity-0 transition-opacity group-hover:opacity-100"
            onClick={(event) => {
              event.stopPropagation();
              onDelete();
            }}
          >
            <Trash2 size={10} />
          </IconButton>
        </div>
      </div>
    </div>
  );
}
