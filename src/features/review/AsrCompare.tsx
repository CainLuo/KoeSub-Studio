import type { ReactNode } from "react";
import { AlertTriangle, AudioLines, Check } from "lucide-react";
import type { AsrCandidate } from "@/domain/types";
import { Badge } from "@/components/ui/Badge";
import { cn } from "@/lib/cn";

function renderDiff(base: string, other: string): ReactNode {
  if (!base) {
    return <span className="italic text-bad/80">（空识别）</span>;
  }
  if (base === other) return base;

  let prefix = 0;
  while (prefix < base.length && prefix < other.length && base[prefix] === other[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < base.length - prefix &&
    suffix < other.length - prefix &&
    base[base.length - 1 - suffix] === other[other.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  const middle = base.slice(prefix, base.length - suffix);
  return (
    <>
      {base.slice(0, prefix)}
      {middle && (
        <mark className="rounded-[3px] bg-warn/25 px-0.5 text-warn">{middle}</mark>
      )}
      {base.slice(base.length - suffix)}
    </>
  );
}

export function AsrCompare({ candidates }: { candidates: AsrCandidate[] }) {
  const referenceCandidates = candidates.length > 0 ? candidates : [];

  if (referenceCandidates.length === 0) {
    return (
      <div className="rounded-[8px] border border-dashed border-line px-3 py-4 text-center text-[10.5px] text-ink-3">
        该字幕没有保存 ASR 原始结果
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {referenceCandidates.map((candidate, index) => {
        const others = referenceCandidates[index === 0 ? 1 : 0]?.text ?? "";
        const hasDiff = candidate.text !== others;
        const isEmpty = candidate.text.trim().length === 0;
        return (
          <div
            key={`${candidate.modelId}-${index}`}
            className={cn(
              "rounded-[8px] border px-3 py-2.5",
              hasDiff ? "border-warn/25 bg-warn/[0.035]" : "border-line bg-panel-2/50",
            )}
          >
            <div className="flex items-center gap-2">
              <AudioLines size={11} className="text-ink-3" />
              <span className="text-[10.5px] font-medium text-ink-2">{candidate.modelName}</span>
              <span className="text-[9px] text-ink-3">ASR {String.fromCharCode(65 + index)}</span>
              <div className="ml-auto flex items-center gap-1.5">
                {candidate.confidence == null ? (
                  <span className="text-[9px] text-ink-3">未提供置信度</span>
                ) : (
                  <span className="text-[9px] tabular-nums text-ink-3">
                    置信度 {(candidate.confidence * 100).toFixed(0)}%
                  </span>
                )}
                {isEmpty ? (
                  <Badge tone="bad">空识别</Badge>
                ) : hasDiff ? (
                  <Badge tone="warn"><AlertTriangle size={9} /> 差异</Badge>
                ) : (
                  <Badge tone="good"><Check size={9} /> 一致</Badge>
                )}
              </div>
            </div>
            <p className="mt-1.5 whitespace-pre-wrap text-[12.5px] leading-relaxed text-ink">
              {renderDiff(candidate.text, others)}
            </p>
          </div>
        );
      })}
    </div>
  );
}
