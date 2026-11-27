import { useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  CircleSlash,
  Clock3,
  Eye,
  History,
  Pause,
  Play,
  Redo2,
  RotateCcw,
  SearchX,
  ShieldCheck,
  Sparkles,
  Undo2,
  Volume2,
  Wand2,
} from "lucide-react";
import type { CueStatus } from "@/domain/types";
import { formatClock, formatSrtTime, formatRelative } from "@/lib/format";
import { issueLabels } from "@/domain/labels";
import { selectReviewSummary, useProjectStore } from "@/store/projectStore";
import { useAppStore } from "@/store/appStore";
import { SectionHeading, Panel, PanelHeader } from "@/components/ui/Panel";
import { Button, IconButton } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Progress } from "@/components/ui/Progress";
import { EmptyState, KeyHint } from "@/components/ui/EmptyState";
import { Modal } from "@/components/ui/Modal";
import { SearchInput } from "@/components/ui/Field";
import { CueStatusBadge } from "@/components/domain/StatusBadges";
import { AsrCompare } from "@/features/review/AsrCompare";
import { WaveformStrip } from "@/features/player/WaveformStrip";
import { useMockPlayer } from "@/features/player/useMockPlayer";
import { cn } from "@/lib/cn";

type QueueFilter = "all" | CueStatus;

const queueFilters: Array<{ id: QueueFilter; label: string }> = [
  { id: "needs_review", label: "待校对" },
  { id: "unintelligible", label: "无法辨认" },
  { id: "confirmed", label: "已确认" },
  { id: "rejected", label: "已忽略" },
  { id: "all", label: "全部" },
];

export function ReviewPage() {
  const projects = useProjectStore((state) => state.projects);
  const activeProjectId = useProjectStore((state) => state.activeProjectId);
  const cues = useProjectStore((state) => state.cues);
  const activeCueId = useProjectStore((state) => state.activeCueId);
  const cueEditLog = useProjectStore((state) => state.cueEditLog);
  const setActiveCue = useProjectStore((state) => state.setActiveCue);
  const setActiveProject = useProjectStore((state) => state.setActiveProject);
  const updateCue = useProjectStore((state) => state.updateCue);
  const setCueStatus = useProjectStore((state) => state.setCueStatus);
  const confirmPendingCues = useProjectStore((state) => state.confirmPendingCues);
  const undo = useProjectStore((state) => state.undo);
  const redo = useProjectStore((state) => state.redo);
  const canUndo = useProjectStore((state) => state.past.length > 0);
  const canRedo = useProjectStore((state) => state.future.length > 0);
  const pushToast = useAppStore((state) => state.pushToast);

  const [filter, setFilter] = useState<QueueFilter>("needs_review");
  const [query, setQuery] = useState("");
  const [paddingMs, setPaddingMs] = useState(0);
  const [draftJapanese, setDraftJapanese] = useState("");
  const [batchOpen, setBatchOpen] = useState(false);

  const project = projects.find((item) => item.id === activeProjectId);
  const hasSampleCues = activeProjectId === "p-002";
  const activeCue = cues.find((cue) => cue.id === activeCueId) ?? cues[0];
  const summary = selectReviewSummary(cues);
  const pendingCount = summary.pending;

  const rangeDuration = activeCue
    ? activeCue.endMs - activeCue.startMs + paddingMs * 2
    : 1_000;
  const player = useMockPlayer(rangeDuration);
  const absolutePlayhead = activeCue
    ? activeCue.startMs - paddingMs + player.positionMs
    : 0;

  useEffect(() => {
    setDraftJapanese(activeCue?.japanese ?? "");
  }, [activeCue?.id, activeCue?.japanese]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement | null)?.tagName;
      const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      if (typing) return;

      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        confirmActiveCue();
        return;
      }
      if (event.code === "Space") {
        event.preventDefault();
        player.toggle();
        return;
      }
      if (event.key.toLowerCase() === "j") {
        event.preventDefault();
        moveCue(-1);
      }
      if (event.key.toLowerCase() === "k") {
        event.preventDefault();
        moveCue(1);
      }
      if (event.key.toLowerCase() === "u" && activeCue) {
        setCueStatus(activeCue.id, "unintelligible");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const filteredQueue = useMemo(() => {
    const term = query.trim().toLowerCase();
    return cues.filter((cue) => {
      const matchesStatus = filter === "all" || cue.status === filter;
      const matchesTerm =
        term.length === 0 ||
        cue.japanese.toLowerCase().includes(term) ||
        cue.chinese.toLowerCase().includes(term) ||
        cue.asrCandidates.some((candidate) => candidate.text.toLowerCase().includes(term));
      return matchesStatus && matchesTerm;
    });
  }, [cues, filter, query]);

  const selectCue = (cueId: string) => {
    setActiveCue(cueId);
    player.seek(0);
  };

  const moveCue = (delta: number) => {
    if (!activeCue) return;
    const index = cues.findIndex((cue) => cue.id === activeCue.id);
    const next = cues[index + delta];
    if (next) selectCue(next.id);
  };

  const confirmActiveCue = () => {
    if (!activeCue) return;
    const trimmed = draftJapanese.trim();
    if (trimmed !== activeCue.japanese) {
      updateCue(activeCue.id, { japanese: trimmed });
    }
    setCueStatus(activeCue.id, "confirmed");
    const nextPending = cues.find(
      (cue) => cue.id !== activeCue.id && cue.status === "needs_review",
    );
    if (nextPending) selectCue(nextPending.id);
  };

  const editHistory = activeCue
    ? cueEditLog.filter((entry) => entry.cueId === activeCue.id).slice(-4).reverse()
    : [];

  if (!hasSampleCues) {
    return (
      <div className="space-y-4 animate-fade-up">
        <SectionHeading
          eyebrow="Review Center"
          title="原文校对中心"
          description="对照多个 ASR 结果，确认最终日语原文。"
        />
        <Panel>
          <EmptyState
            icon={<Sparkles size={18} />}
            title="该项目还没有可校对的字幕"
            description="Phase 1 的样片字幕仅包含「雨の音 · 第 1 话」。真实项目会在多模型识别完成后进入校对队列。"
            action={
              <Button
                variant="primary"
                onClick={() => {
                  setActiveProject("p-002");
                  pushToast({ tone: "info", title: "已切换到样片项目", description: "雨の音 · 第 1 话" });
                }}
              >
                打开样片项目
              </Button>
            }
          />
        </Panel>
      </div>
    );
  }

  return (
    <div className="space-y-4 animate-fade-up">
      <SectionHeading
        eyebrow="Review Center"
        title="原文校对中心"
        description={`${project?.title ?? "样片"} · 多模型差异先校对，再对齐、再翻译。LLM 只提供建议，不能覆盖原文。`}
        actions={
          <>
            <div className="flex items-center gap-2 rounded-[8px] border border-line bg-panel px-3 py-1.5">
              <span className="text-[10.5px] text-ink-3">待校对</span>
              <span className="text-[12px] font-semibold tabular-nums text-warn">{summary.pending}</span>
              <span className="text-[10px] text-ink-3">/ {summary.total}</span>
            </div>
            <Button
              variant="secondary"
              icon={<ShieldCheck size={13} />}
              disabled={pendingCount === 0}
              onClick={() => setBatchOpen(true)}
            >
              批量确认
            </Button>
          </>
        }
      />

      <Panel className="px-3 py-2.5">
        <div className="flex items-center gap-3">
          <div className="flex w-[150px] shrink-0 items-center gap-2">
            <span className="text-[10px] text-ink-3">校对进度</span>
            <span className="text-[10.5px] font-medium tabular-nums text-ink">
              {Math.round(summary.resolvedRatio * 100)}%
            </span>
          </div>
          <Progress value={summary.resolvedRatio * 100} tone="good" className="h-1.5" />
          <div className="flex shrink-0 items-center gap-2.5 text-[9.5px] text-ink-3">
            <span className="text-good">{summary.confirmed} 已确认</span>
            <span className="text-warn">{summary.pending} 待确认</span>
            <span className="text-bad">{summary.unintelligible} 无法辨认</span>
          </div>
        </div>
      </Panel>

      <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[324px_minmax(0,1fr)]">
        <Panel className="flex max-h-[calc(100vh-230px)] flex-col overflow-hidden lg:sticky lg:top-4">
          <div className="border-b border-line p-3">
            <SearchInput value={query} onChange={setQuery} placeholder="搜索原文或识别结果…" />
            <div className="mt-2 flex flex-wrap gap-1">
              {queueFilters.map((item) => {
                const count =
                  item.id === "all"
                    ? cues.length
                    : cues.filter((cue) => cue.status === item.id).length;
                return (
                  <button
                    key={item.id}
                    onClick={() => setFilter(item.id)}
                    className={cn(
                      "rounded-full border px-2 py-[3px] text-[9.5px] font-medium transition-colors",
                      filter === item.id
                        ? "border-accent/30 bg-accent/12 text-accent"
                        : "border-line bg-panel-2 text-ink-3 hover:text-ink-2",
                    )}
                  >
                    {item.label} <span className="tabular-nums opacity-70">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
            {filteredQueue.length === 0 ? (
              <EmptyState
                icon={<Check size={17} />}
                title="这个队列已清空"
                description="切换筛选条件，或继续确认其他字幕。"
                className="py-10"
              />
            ) : (
              filteredQueue.map((cue) => (
                <button
                  key={cue.id}
                  onClick={() => selectCue(cue.id)}
                  className={cn(
                    "mb-1 w-full rounded-[8px] border px-2.5 py-2 text-left transition-colors",
                    cue.id === activeCue?.id
                      ? "border-accent/35 bg-accent/[0.06]"
                      : "border-transparent hover:border-line hover:bg-panel-2",
                  )}
                >
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[9px] text-ink-3">#{String(cue.order).padStart(3, "0")}</span>
                    <span className="font-mono text-[9px] tabular-nums text-ink-3">{formatClock(cue.startMs)}</span>
                    <span className="ml-auto"><CueStatusBadge status={cue.status} /></span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-[11.5px] leading-snug text-ink">{cue.japanese}</p>
                  {cue.issues.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {cue.issues.map((issue) => (
                        <span key={issue} className="rounded bg-warn/10 px-1 py-px text-[8.5px] text-warn">
                          {issueLabels[issue] ?? issue}
                        </span>
                      ))}
                    </div>
                  )}
                </button>
              ))
            )}
          </div>
          <div className="flex items-center justify-between border-t border-line px-3 py-2 text-[9.5px] text-ink-3">
            <span>{filteredQueue.length} 条</span>
            <span className="inline-flex items-center gap-1"><KeyHint>J</KeyHint><KeyHint>K</KeyHint> 切换</span>
          </div>
        </Panel>

        {activeCue && (
          <div className="space-y-3">
            <Panel className="overflow-hidden">
              <div className="relative aspect-[21/8] w-full overflow-hidden bg-[linear-gradient(135deg,#161a2e,#0b0c14_55%,#1d1330)]">
                <div
                  className="absolute inset-0 opacity-[0.12]"
                  style={{
                    backgroundImage:
                      "repeating-linear-gradient(90deg, rgb(255 255 255 / 0.4) 0px, rgb(255 255 255 / 0.4) 1px, transparent 1px, transparent 32px), repeating-linear-gradient(0deg, rgb(255 255 255 / 0.25) 0px, rgb(255 255 255 / 0.25) 1px, transparent 1px, transparent 32px)",
                  }}
                />
                <div className="absolute inset-x-0 top-0 flex items-center justify-between p-2.5">
                  <Badge tone="neutral">视频预览 · 占位画面</Badge>
                  <span className="rounded bg-black/40 px-1.5 py-0.5 text-[9px] text-white/70">
                    播放器将在 Phase 5 接入
                  </span>
                </div>
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2">
                  <button
                    onClick={player.toggle}
                    aria-label={player.playing ? "暂停" : "播放"}
                    className="flex size-11 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white backdrop-blur-md transition-colors hover:bg-white/20"
                  >
                    {player.playing ? <Pause size={17} /> : <Play size={17} className="ml-0.5" />}
                  </button>
                  <p className="max-w-[70%] text-center text-[15px] font-medium leading-relaxed text-white/90">
                    {activeCue.japanese}
                  </p>
                  <p className="text-[10.5px] text-white/45">
                    {formatSrtTime(activeCue.startMs)} → {formatSrtTime(activeCue.endMs)}
                  </p>
                </div>
              </div>

              <div className="p-3">
                <WaveformStrip
                  progress={player.progress}
                  onSeek={(ratio) => player.seek(ratio * rangeDuration)}
                  durationMs={rangeDuration}
                  height={58}
                  markers={
                    paddingMs > 0
                      ? [
                          {
                            from: paddingMs / rangeDuration,
                            to: 1 - paddingMs / rangeDuration,
                            tone: "accent",
                          },
                        ]
                      : []
                  }
                />
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-0.5">
                    <IconButton label="上一条字幕" onClick={() => moveCue(-1)}>
                      <ChevronLeft size={14} />
                    </IconButton>
                    <IconButton label={player.playing ? "暂停" : "播放当前字幕"} onClick={player.toggle} active={player.playing}>
                      {player.playing ? <Pause size={14} /> : <Play size={14} />}
                    </IconButton>
                    <IconButton label="下一条字幕" onClick={() => moveCue(1)}>
                      <ChevronRight size={14} />
                    </IconButton>
                    <IconButton label="回到片段开头" onClick={() => player.seek(0)}>
                      <RotateCcw size={13} />
                    </IconButton>
                  </div>
                  <div className="flex items-center gap-1 rounded-[6px] border border-line bg-panel-2 px-1.5 py-1">
                    <Volume2 size={11} className="text-ink-3" />
                    <span className="font-mono text-[9.5px] tabular-nums text-ink-2">
                      {formatClock(absolutePlayhead)} / {formatClock(activeCue.endMs + paddingMs)}
                    </span>
                  </div>
                  <div className="ml-auto flex items-center gap-1">
                    <span className="text-[9.5px] text-ink-3">扩展播放区间 ±{(paddingMs / 1000).toFixed(1)}s</span>
                    <IconButton
                      label="缩小播放区间"
                      onClick={() => setPaddingMs((value) => Math.max(0, value - 500))}
                      disabled={paddingMs === 0}
                    >
                      <ChevronLeft size={12} />
                    </IconButton>
                    <IconButton
                      label="扩大播放区间"
                      onClick={() => setPaddingMs((value) => Math.min(3_000, value + 500))}
                    >
                      <ChevronRight size={12} />
                    </IconButton>
                  </div>
                </div>
              </div>
            </Panel>

            <Panel>
              <PanelHeader
                icon={<Wand2 size={14} />}
                title="多模型差异"
                description="保留每个模型的原始输出，不按字幕序号强行对齐"
                actions={
                  <div className="flex items-center gap-1">
                    <Badge tone="warn">ASR A/B</Badge>
                    <Badge tone="neutral">置信度不伪造</Badge>
                  </div>
                }
              />
              <div className="px-4 pb-4">
                <AsrCompare candidates={activeCue.asrCandidates} />
                {activeCue.note && (
                  <div className="mt-2 rounded-[7px] border border-line bg-panel-2/50 px-3 py-2 text-[10.5px] leading-relaxed text-ink-2">
                    <span className="font-medium text-ink-3">疑点说明：</span>
                    {activeCue.note}
                  </div>
                )}
              </div>
            </Panel>

            <Panel>
              <PanelHeader
                icon={<Sparkles size={14} />}
                title="最终日语原文"
                description={`字幕 #${activeCue.order} · 校对完成后再进行 Forced Alignment`}
                actions={
                  <div className="flex items-center gap-1.5">
                    {activeCue.status === "unintelligible" && <Badge tone="bad">无法辨认</Badge>}
                    {draftJapanese !== activeCue.japanese && <Badge tone="warn">未保存修改</Badge>}
                    <CueStatusBadge status={activeCue.status} />
                  </div>
                }
              />
              <div className="space-y-3 px-4 pb-4">
                <div className="flex flex-wrap gap-1.5">
                  {activeCue.issues.map((issue) => (
                    <span key={issue} className="rounded-full border border-warn/25 bg-warn/10 px-2 py-[3px] text-[9.5px] text-warn">
                      {issueLabels[issue] ?? issue}
                    </span>
                  ))}
                  <span className="rounded-full border border-line bg-panel-2 px-2 py-[3px] text-[9.5px] text-ink-3">
                    说话人：{activeCue.speaker ?? "未标注"}
                  </span>
                  <span className="rounded-full border border-line bg-panel-2 px-2 py-[3px] text-[9.5px] text-ink-3">
                    时长 {((activeCue.endMs - activeCue.startMs) / 1000).toFixed(2)}s
                  </span>
                </div>

                <textarea
                  value={draftJapanese}
                  onChange={(event) => setDraftJapanese(event.target.value)}
                  rows={3}
                  className="w-full resize-y rounded-[8px] border border-line bg-panel-2 px-3 py-2.5 text-[14px] leading-relaxed text-ink transition-colors placeholder:text-ink-3 focus:border-accent/55 focus:outline-none focus:ring-[3px] focus:ring-accent/12"
                  placeholder="输入最终确认的日语原文…"
                />

                <div className="rounded-[7px] border border-line bg-panel-2/40 px-3 py-2">
                  <div className="flex items-center gap-2 text-[9.5px] text-ink-3">
                    <Eye size={10} /> 中文翻译（仅供对照）
                  </div>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-ink-2">{activeCue.chinese}</p>
                  <p className="mt-1 text-[9px] text-ink-3">二次翻译会在原文全部确认后重新生成。</p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="primary" icon={<Check size={13} />} onClick={confirmActiveCue}>
                    确认原文
                  </Button>
                  <Button
                    variant="secondary"
                    icon={<CircleSlash size={12} />}
                    onClick={() => setCueStatus(activeCue.id, "unintelligible")}
                  >
                    无法辨认
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => setCueStatus(activeCue.id, "rejected")}
                  >
                    忽略此条
                  </Button>
                  <div className="ml-auto flex items-center gap-0.5">
                    <IconButton label="撤销" onClick={undo} disabled={!canUndo}>
                      <Undo2 size={13} />
                    </IconButton>
                    <IconButton label="重做" onClick={redo} disabled={!canRedo}>
                      <Redo2 size={13} />
                    </IconButton>
                    <span className="ml-1.5 inline-flex items-center gap-1 text-[9px] text-ink-3">
                      <KeyHint>⌘</KeyHint><KeyHint>↵</KeyHint>
                    </span>
                  </div>
                </div>

                {editHistory.length > 0 && (
                  <div className="border-t border-line pt-2.5">
                    <div className="mb-1.5 flex items-center gap-1.5 text-[9.5px] text-ink-3">
                      <History size={10} /> 修改历史
                    </div>
                    <div className="space-y-1">
                      {editHistory.map((entry) => (
                        <div key={entry.id} className="flex items-start gap-2 text-[9.5px]">
                          <span className="shrink-0 tabular-nums text-ink-3">{formatRelative(entry.at)}</span>
                          <span className="shrink-0 rounded bg-panel-3 px-1 text-ink-3">
                            {entry.field === "japanese" ? "原文" : entry.field === "chinese" ? "翻译" : "状态"}
                          </span>
                          <span className="min-w-0 truncate text-ink-2">
                            {entry.previous || "（空）"} → {entry.next || "（空）"}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </Panel>

            <div className="flex items-center justify-between px-1 text-[9.5px] text-ink-3">
              <span className="inline-flex items-center gap-1.5">
                <Clock3 size={10} /> {formatSrtTime(activeCue.startMs)} → {formatSrtTime(activeCue.endMs)}
              </span>
              <span className="inline-flex items-center gap-2">
                <span><KeyHint>Space</KeyHint> 播放</span>
                <span><KeyHint>U</KeyHint> 无法辨认</span>
                <span><KeyHint>⌘↵</KeyHint> 确认并下一条</span>
              </span>
            </div>
          </div>
        )}
      </div>

      <Modal
        open={batchOpen}
        onClose={() => setBatchOpen(false)}
        title="批量确认待校对这些字幕？"
        description="仅确认当前状态为「待校对」的字幕。无法辨认与已忽略的条目不会被更改。"
        footer={
          <>
            <Button variant="ghost" onClick={() => setBatchOpen(false)}>取消</Button>
            <Button
              variant="primary"
              onClick={() => {
                confirmPendingCues();
                setBatchOpen(false);
                pushToast({
                  tone: "good",
                  title: `已确认 ${pendingCount} 条字幕`,
                  description: "可通过撤销恢复本次批量操作。",
                });
              }}
            >
              确认 {pendingCount} 条
            </Button>
          </>
        }
      >
        <div className="flex items-start gap-2.5 rounded-[8px] border border-warn/20 bg-warn/[0.05] px-3 py-2.5 text-[10.5px] leading-relaxed text-ink-2">
          <SearchX size={13} className="mt-px shrink-0 text-warn" />
          批量确认不会跳过差异检查。建议先逐条确认带「模型文本不一致」「疑似漏句」标记的字幕。
        </div>
      </Modal>
    </div>
  );
}
