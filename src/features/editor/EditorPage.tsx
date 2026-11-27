import { useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  Combine,
  Download,
  Languages,
  Pause,
  Play,
  Plus,
  Save,
  Scissors,
  ShieldCheck,
  Sparkles,
  Trash2,
  Undo2,
} from "lucide-react";
import { formatClock, formatSrtTime } from "@/lib/format";
import { analyzeSubtitleQuality } from "@/domain/quality";
import { useProjectStore } from "@/store/projectStore";
import { useAppStore } from "@/store/appStore";
import { SectionHeading, Panel, PanelHeader } from "@/components/ui/Panel";
import { Button, IconButton } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { WaveformStrip } from "@/features/player/WaveformStrip";
import { useMockPlayer } from "@/features/player/useMockPlayer";
import { CueRow } from "@/features/editor/CueRow";
import { ExportModal } from "@/features/editor/ExportModal";
import { QualityPanel } from "@/features/editor/QualityPanel";
import { cn } from "@/lib/cn";

export function EditorPage() {
  const projects = useProjectStore((state) => state.projects);
  const activeProjectId = useProjectStore((state) => state.activeProjectId);
  const cues = useProjectStore((state) => state.cues);
  const activeCueId = useProjectStore((state) => state.activeCueId);
  const setActiveCue = useProjectStore((state) => state.setActiveCue);
  const setActiveProject = useProjectStore((state) => state.setActiveProject);
  const updateCue = useProjectStore((state) => state.updateCue);
  const setCueStatus = useProjectStore((state) => state.setCueStatus);
  const splitCue = useProjectStore((state) => state.splitCue);
  const mergeWithNext = useProjectStore((state) => state.mergeWithNext);
  const insertCueAfter = useProjectStore((state) => state.insertCueAfter);
  const deleteCue = useProjectStore((state) => state.deleteCue);
  const undo = useProjectStore((state) => state.undo);
  const redo = useProjectStore((state) => state.redo);
  const canUndo = useProjectStore((state) => state.past.length > 0);
  const canRedo = useProjectStore((state) => state.future.length > 0);
  const pushToast = useAppStore((state) => state.pushToast);

  const [exportOpen, setExportOpen] = useState(false);
  const [draftChinese, setDraftChinese] = useState("");

  const project = projects.find((item) => item.id === activeProjectId);
  const hasSampleCues = activeProjectId === "p-002";
  const activeCue = cues.find((cue) => cue.id === activeCueId) ?? cues[0];
  const activeIndex = activeCue ? cues.findIndex((cue) => cue.id === activeCue.id) : -1;
  const cueDuration = activeCue ? Math.max(1, activeCue.endMs - activeCue.startMs) : 1_000;
  const player = useMockPlayer(cueDuration);
  const absolutePlayhead = activeCue ? activeCue.startMs + player.positionMs : 0;
  const report = useMemo(() => analyzeSubtitleQuality(cues), [cues]);
  const totalDuration = cues.length > 0 ? cues[cues.length - 1]!.endMs : 0;

  useEffect(() => {
    setDraftChinese(activeCue?.chinese ?? "");
  }, [activeCue?.id, activeCue?.chinese]);

  const commitChinese = () => {
    if (!activeCue) return;
    const trimmed = draftChinese.trim();
    if (trimmed !== activeCue.chinese) updateCue(activeCue.id, { chinese: trimmed });
  };

  const save = () => {
    pushToast({
      tone: "good",
      title: "项目已保存",
      description: "Phase 1 使用内存状态；Phase 2 将写入 SQLite 并支持断点恢复。",
    });
  };

  const handleSplit = () => {
    if (!activeCue) return;
    if (absolutePlayhead <= activeCue.startMs + 200 || absolutePlayhead >= activeCue.endMs - 200) {
      pushToast({ tone: "warn", title: "无法拆分", description: "播放头需要位于当前字幕内部（距边缘 > 0.2s）。" });
      return;
    }
    splitCue(activeCue.id, absolutePlayhead);
    pushToast({ tone: "info", title: "已在播放头处拆分字幕" });
  };

  const handleMerge = () => {
    if (!activeCue) return;
    if (activeIndex >= cues.length - 1) {
      pushToast({ tone: "warn", title: "没有下一条字幕可合并" });
      return;
    }
    mergeWithNext(activeCue.id);
    pushToast({ tone: "info", title: "已与下一条合并" });
  };

  const handleInsert = () => {
    if (!activeCue) return;
    insertCueAfter(activeCue.id);
    pushToast({ tone: "info", title: "已插入空白字幕", description: "请填写日语原文与中文翻译。" });
  };

  const handleDelete = () => {
    if (!activeCue) return;
    deleteCue(activeCue.id);
    pushToast({ tone: "neutral", title: "已删除字幕", description: "可使用撤销恢复。" });
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement | null)?.tagName;
      const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      const meta = event.metaKey || event.ctrlKey;
      if (meta && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if (meta && event.key.toLowerCase() === "s") {
        event.preventDefault();
        save();
        return;
      }
      if (meta && event.key.toLowerCase() === "e") {
        event.preventDefault();
        setExportOpen(true);
        return;
      }
      if (typing) return;
      if (event.code === "Space") {
        event.preventDefault();
        player.toggle();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  if (!hasSampleCues) {
    return (
      <div className="space-y-4 animate-fade-up">
        <SectionHeading eyebrow="Subtitle Editor" title="双语字幕编辑器" description="编辑日语原文与中文翻译，管理时间轴并导出 SRT。" />
        <Panel>
          <EmptyState
            icon={<Languages size={18} />}
            title="该项目还没有生成字幕"
            description="Phase 1 的样片字幕仅包含「雨の音 · 第 1 话」。真实项目会在识别与校对完成后出现在这里。"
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
        eyebrow="Subtitle Editor"
        title={project?.title ?? "双语字幕编辑器"}
        description={project?.originalTitle ?? "编辑日中双语字幕、拆分合并与时间轴调整。"}
        actions={
          <>
            <div className="flex items-center gap-0.5 rounded-[8px] border border-line bg-panel p-0.5">
              <IconButton label="撤销 ⌘Z" onClick={undo} disabled={!canUndo}>
                <Undo2 size={13} />
              </IconButton>
              <IconButton label="重做 ⇧⌘Z" onClick={redo} disabled={!canRedo}>
                <Undo2 size={13} className="scale-x-[-1]" />
              </IconButton>
            </div>
            <Button variant="secondary" icon={<Save size={13} />} onClick={save}>
              保存
            </Button>
            <Button variant="primary" icon={<Download size={13} />} onClick={() => setExportOpen(true)}>
              导出 SRT
            </Button>
          </>
        }
      />

      <Panel className="px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone="neutral">{cues.length} 条字幕</Badge>
          <Badge tone={report.errorCount > 0 ? "bad" : "good"} dot>
            {report.errorCount > 0 ? `${report.errorCount} 个质量错误` : "质量检查通过"}
          </Badge>
          <span className="mx-1 h-4 w-px bg-line" />
          <Button size="xs" variant="ghost" icon={<Scissors size={11} />} onClick={handleSplit} disabled={!activeCue}>
            拆分
          </Button>
          <Button size="xs" variant="ghost" icon={<Combine size={11} />} onClick={handleMerge} disabled={!activeCue || activeIndex >= cues.length - 1}>
            合并下一条
          </Button>
          <Button size="xs" variant="ghost" icon={<Plus size={11} />} onClick={handleInsert} disabled={!activeCue}>
            插入
          </Button>
          <Button size="xs" variant="ghost" icon={<Trash2 size={11} />} onClick={handleDelete} disabled={!activeCue} className="hover:text-bad">
            删除
          </Button>
          <span className="mx-1 h-4 w-px bg-line" />
          <span className="font-mono text-[9.5px] text-ink-3">
            播放头 {formatClock(absolutePlayhead)} · 共 {formatClock(totalDuration)}
          </span>
          <div className="ml-auto flex items-center gap-2 text-[9.5px] text-ink-3">
            <span className="inline-flex items-center gap-1"><ShieldCheck size={10} /> 实时检查</span>
            <ChevronDown size={10} className="rotate-[-90deg]" />
            <span>修改后只重新对齐相关片段</span>
          </div>
        </div>
      </Panel>

      <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[minmax(0,1fr)_368px]">
        <Panel className="overflow-hidden">
          <PanelHeader
            icon={<Languages size={14} />}
            title="字幕列表"
            description="直接编辑日语与中文，失焦后保存；时间码支持 HH:MM:SS,mmm"
            actions={<Badge tone="accent">{cues.length} cues</Badge>}
          />
          <div className="max-h-[calc(100vh-300px)] overflow-y-auto border-t border-line">
            {cues.map((cue) => (
              <CueRow
                key={cue.id}
                cue={cue}
                active={cue.id === activeCue?.id}
                onSelect={() => setActiveCue(cue.id)}
                onUpdate={(patch) => updateCue(cue.id, patch)}
                onDelete={() => {
                  deleteCue(cue.id);
                  pushToast({ tone: "neutral", title: "已删除字幕", description: "可使用撤销恢复。" });
                }}
              />
            ))}
          </div>
          <div className="flex items-center justify-between border-t border-line px-3 py-2 text-[9.5px] text-ink-3">
            <span>{cues.filter((cue) => cue.status === "confirmed").length} / {cues.length} 已确认</span>
            <span>修改文字后建议重新执行 Forced Alignment</span>
          </div>
        </Panel>

        <div className="space-y-3 lg:sticky lg:top-4">
          <Panel className="overflow-hidden">
            <div className="relative aspect-[16/7] w-full overflow-hidden bg-[linear-gradient(140deg,#1a1630,#0b0d16_55%,#14212b)]">
              <div
                className="absolute inset-0 opacity-[0.1]"
                style={{
                  backgroundImage:
                    "repeating-linear-gradient(0deg, rgb(255 255 255 / 0.5) 0px, rgb(255 255 255 / 0.5) 1px, transparent 1px, transparent 26px)",
                }}
              />
              <div className="absolute inset-x-0 top-0 flex items-center justify-between p-2">
                <Badge tone="neutral">预览 · 占位</Badge>
                <span className="font-mono text-[9px] text-white/50">{formatSrtTime(absolutePlayhead)}</span>
              </div>
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 px-6">
                <button
                  onClick={player.toggle}
                  aria-label={player.playing ? "暂停" : "播放"}
                  className="flex size-9 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white backdrop-blur-md transition-colors hover:bg-white/20"
                >
                  {player.playing ? <Pause size={14} /> : <Play size={14} className="ml-0.5" />}
                </button>
                <p className="text-center text-[13px] font-medium leading-snug text-white/90">
                  {activeCue?.japanese || "尚未选择字幕"}
                </p>
                <p className="text-center text-[10px] text-white/50">{activeCue?.chinese}</p>
              </div>
            </div>
            <div className="p-3">
              <WaveformStrip
                progress={player.progress}
                onSeek={(ratio) => player.seek(ratio * cueDuration)}
                durationMs={cueDuration}
                height={46}
              />
              <div className="mt-2 flex items-center gap-2">
                <IconButton label={player.playing ? "暂停" : "播放当前字幕"} onClick={player.toggle} active={player.playing}>
                  {player.playing ? <Pause size={14} /> : <Play size={14} />}
                </IconButton>
                <span className="font-mono text-[9.5px] tabular-nums text-ink-3">
                  {formatClock(absolutePlayhead)} / {formatClock(activeCue?.endMs ?? 0)}
                </span>
                <span className="ml-auto rounded bg-panel-3 px-1.5 py-0.5 font-mono text-[9px] text-ink-3">
                  {activeCue ? `${((activeCue.endMs - activeCue.startMs) / 1000).toFixed(2)}s` : "—"}
                </span>
              </div>

              <div className="mt-3">
                <div className="mb-1 flex justify-between text-[9px] text-ink-3">
                  <span>时间轴</span>
                  <span>{formatClock(totalDuration)}</span>
                </div>
                <div className="relative h-7 overflow-hidden rounded-[5px] border border-line bg-panel-2">
                  {cues.map((cue) => {
                    const left = totalDuration > 0 ? (cue.startMs / totalDuration) * 100 : 0;
                    const width = totalDuration > 0 ? ((cue.endMs - cue.startMs) / totalDuration) * 100 : 0;
                    return (
                      <button
                        key={cue.id}
                        onClick={() => setActiveCue(cue.id)}
                        title={`#${cue.order} ${cue.japanese}`}
                        className={cn(
                          "absolute inset-y-1 rounded-[2px] transition-colors",
                          cue.id === activeCue?.id
                            ? "bg-accent"
                            : cue.status === "confirmed"
                              ? "bg-good/45 hover:bg-good/70"
                              : cue.status === "needs_review"
                                ? "bg-warn/45 hover:bg-warn/70"
                                : "bg-ink-3/30 hover:bg-ink-3/50",
                        )}
                        style={{ left: `${left}%`, width: `${Math.max(0.35, width)}%` }}
                      />
                    );
                  })}
                  {totalDuration > 0 && (
                    <span
                      className="absolute inset-y-0 w-px bg-ink/80"
                      style={{ left: `${(absolutePlayhead / totalDuration) * 100}%` }}
                    />
                  )}
                </div>
              </div>
            </div>
          </Panel>

          {activeCue && (
            <Panel>
              <PanelHeader
                icon={<Sparkles size={14} />}
                title={`字幕 #${String(activeCue.order).padStart(3, "0")}`}
                description={`${formatSrtTime(activeCue.startMs)} → ${formatSrtTime(activeCue.endMs)}`}
                actions={<Badge tone={activeCue.status === "confirmed" ? "good" : "warn"}>{activeCue.status === "confirmed" ? "已确认" : activeCue.status === "unintelligible" ? "无法辨认" : activeCue.status === "rejected" ? "已忽略" : "待校对"}</Badge>}
              />
              <div className="space-y-2.5 px-4 pb-4">
                <div className="rounded-[7px] border border-line bg-panel-2/40 px-2.5 py-2">
                  <div className="text-[9.5px] text-ink-3">日语原文</div>
                  <p className="mt-0.5 text-[12px] leading-relaxed text-ink">{activeCue.japanese || "—"}</p>
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between text-[10px] text-ink-3">
                    <span>中文翻译</span>
                    <span>{draftChinese.length} 字</span>
                  </div>
                  <textarea
                    value={draftChinese}
                    onChange={(event) => setDraftChinese(event.target.value)}
                    onBlur={commitChinese}
                    rows={2}
                    className="w-full resize-y rounded-[7px] border border-line bg-panel-2 px-2.5 py-2 text-[11.5px] leading-relaxed text-ink focus:border-accent/55 focus:outline-none focus:ring-[3px] focus:ring-accent/12"
                    placeholder="输入中文翻译…"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    size="xs"
                    variant="secondary"
                    icon={<Check size={10} />}
                    onClick={() => setCueStatus(activeCue.id, "confirmed")}
                  >
                    确认
                  </Button>
                  <Button size="xs" variant="ghost" onClick={() => setCueStatus(activeCue.id, "needs_review")}>
                    标记待校对
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() =>
                      pushToast({
                        tone: "info",
                        title: "本地翻译引擎未接入",
                        description: "Phase 9 将使用本机 Qwen3-4B 生成译文，不连接远程 API。",
                      })
                    }
                  >
                    LLM 建议
                  </Button>
                </div>
                <div className="flex items-center justify-between rounded-[7px] border border-line bg-panel-2/40 px-2.5 py-1.5 text-[9.5px] text-ink-3">
                  <span>说话人：{activeCue.speaker ?? "未标注"}</span>
                  <span>{((activeCue.endMs - activeCue.startMs) / 1000).toFixed(2)}s</span>
                </div>
              </div>
            </Panel>
          )}

          <QualityPanel cues={cues} onSelectCue={(cueId) => setActiveCue(cueId)} />
        </div>
      </div>

      <ExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        cues={cues}
        projectTitle={project?.title ?? "未命名项目"}
      />
    </div>
  );
}
