import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Captions,
  Download,
  FileUp,
  Languages,
  Loader2,
  Mic,
  Pencil,
  Plus,
  Square,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import type { SubtitleCue, TranslationEngineStatus, TranslationProgress } from "@/domain/types";
import { readCueTiming } from "@/domain/timeline";
import { formatClock, formatDuration, formatSrtTime } from "@/lib/format";
import {
  canTranslate,
  cancelTranslation,
  getTranslationEngineStatus,
  listenTranslationProgress,
  translateProject,
} from "@/services/translationService";
import { useAppStore } from "@/store/appStore";
import { useProjectStore } from "@/store/projectStore";
import { Panel, SectionHeading } from "@/components/ui/Panel";
import { Button, IconButton } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Progress } from "@/components/ui/Progress";
import { ProjectStatusBadge } from "@/components/domain/StatusBadges";
import { ExportModal } from "@/features/export/ExportModal";
import { ImportSubtitlesModal } from "@/features/project/ImportSubtitlesModal";
import { DeleteProjectModal, RenameProjectModal } from "@/features/projects/ProjectDialogs";

/** The two editable timecodes of one cue, validated before they are written. */
function CueTimeFields({
  cue,
  onCommit,
}: {
  cue: SubtitleCue;
  onCommit: (startMs: number, endMs: number) => void;
}) {
  const pushToast = useAppStore((state) => state.pushToast);
  const [start, setStart] = useState(() => formatSrtTime(cue.startMs));
  const [end, setEnd] = useState(() => formatSrtTime(cue.endMs));

  // A cue that changed elsewhere (translation, reload) shows its real values.
  useEffect(() => {
    setStart(formatSrtTime(cue.startMs));
    setEnd(formatSrtTime(cue.endMs));
  }, [cue.startMs, cue.endMs]);

  const commit = () => {
    const timing = readCueTiming(start, end);
    if (!timing.ok) {
      setStart(formatSrtTime(cue.startMs));
      setEnd(formatSrtTime(cue.endMs));
      pushToast({ tone: "bad", title: "时间轴没有修改", description: timing.reason });
      return;
    }
    if (timing.startMs === cue.startMs && timing.endMs === cue.endMs) return;
    onCommit(timing.startMs, timing.endMs);
  };

  return (
    <div className="space-y-0.5">
      <input
        value={start}
        onChange={(event) => setStart(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          }
        }}
        aria-label={`字幕 ${cue.order} 开始时间`}
        className="w-full rounded-[5px] border border-transparent bg-transparent px-1 py-px font-mono text-[9.5px] tabular-nums text-ink-3 transition-colors hover:border-line focus:border-accent/55 focus:bg-panel-2 focus:text-ink focus:outline-none"
      />
      <input
        value={end}
        onChange={(event) => setEnd(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          }
        }}
        aria-label={`字幕 ${cue.order} 结束时间`}
        className="w-full rounded-[5px] border border-transparent bg-transparent px-1 py-px font-mono text-[9.5px] tabular-nums text-ink-3 transition-colors hover:border-line focus:border-accent/55 focus:bg-panel-2 focus:text-ink focus:outline-none"
      />
    </div>
  );
}

export function ProjectPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const project = useProjectStore((state) => state.projects.find((item) => item.id === id));
  const cues = useProjectStore((state) => state.cues);
  const cuesLoading = useProjectStore((state) => state.cuesLoading);
  const activeProjectId = useProjectStore((state) => state.activeProjectId);
  const loadProject = useProjectStore((state) => state.loadProject);
  const transcribe = useProjectStore((state) => state.transcribe);
  const cancel = useProjectStore((state) => state.cancel);
  const updateCue = useProjectStore((state) => state.updateCue);
  const saveError = useProjectStore((state) => state.saveError);
  const hydration = useProjectStore((state) => state.persistence);
  const progress = useProjectStore((state) => state.progress[id]);
  const pushToast = useAppStore((state) => state.pushToast);
  const [busy, setBusy] = useState(false);
  const [engine, setEngine] = useState<TranslationEngineStatus | null>(null);
  const [translating, setTranslating] = useState(false);
  const [translationProgress, setTranslationProgress] = useState<TranslationProgress | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const refreshEngine = useCallback(async () => {
    if (!canTranslate()) return;
    try {
      setEngine(await getTranslationEngineStatus());
    } catch {
      setEngine(null);
    }
  }, []);

  useEffect(() => {
    if (id) void loadProject(id);
  }, [id, loadProject]);

  useEffect(() => {
    void refreshEngine();
  }, [refreshEngine]);

  useEffect(() => {
    if (!canTranslate()) return;
    let stop: (() => void) | null = null;
    void listenTranslationProgress(setTranslationProgress)
      .then((unlisten) => {
        stop = unlisten;
      })
      .catch(() => {});
    return () => stop?.();
  }, []);

  const rows = activeProjectId === id ? cues : [];

  const start = async () => {
    if (!project) return;
    setBusy(true);
    try {
      await transcribe(project.id);
      pushToast({ tone: "good", title: "识别完成", description: `${project.title} 的字幕已保存。` });
    } catch (error) {
      pushToast({
        tone: "bad",
        title: "识别失败",
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setBusy(false);
    }
  };

  const startTranslation = async () => {
    if (!project) return;
    setTranslating(true);
    setTranslationProgress(null);
    try {
      const outcome = await translateProject(project.id);
      await loadProject(project.id);
      pushToast({
        tone: "good",
        title: "翻译完成",
        description: `已生成 ${outcome.translated} 条中文翻译。`,
      });
    } catch (error) {
      pushToast({
        tone: "bad",
        title: "翻译失败",
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setTranslating(false);
      setTranslationProgress(null);
      void refreshEngine();
    }
  };

  /**
   * Stops translation after the batch that is already running. Translations
   * already written are kept: the helper reports how many finished.
   */
  const stopTranslation = async () => {
    if (!project) return;
    try {
      const cancelled = await cancelTranslation(project.id);
      pushToast({
        tone: cancelled ? "warn" : "bad",
        title: cancelled ? "已请求停止翻译" : "没有正在运行的翻译",
        description: cancelled
          ? "当前这批返回后停止，已经写入的翻译会保留。"
          : "这个项目此刻没有翻译任务。",
      });
    } catch (error) {
      pushToast({
        tone: "bad",
        title: "无法停止翻译",
        description: error instanceof Error ? error.message : String(error),
      });
    }
  };

  if (!project) {
    return (
      <Panel>
        <EmptyState
          icon={<TriangleAlert size={16} />}
          title={hydration === "loading" ? "正在读取项目…" : "找不到这个项目"}
          description={
            hydration === "loading"
              ? "项目列表还在从本地数据库读取。"
              : "项目可能已被删除，或本地数据库不可用。"
          }
          action={
            <Button variant="secondary" size="sm" onClick={() => navigate("/")}>
              返回工作台
            </Button>
          }
        />
      </Panel>
    );
  }

  const running = project.status === "running";
  const percent = Math.round((progress?.progress ?? project.progress) * 100);

  return (
    <div className="space-y-4 animate-fade-up">
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 text-[11px] text-ink-3 transition-colors hover:text-ink-2"
      >
        <ArrowLeft size={12} /> 工作台
      </Link>

      <SectionHeading
        eyebrow="Transcript"
        title={project.title}
        description={project.videoPath}
        actions={
          <div className="flex items-center gap-1.5">
            <ProjectStatusBadge status={project.status} />
            <IconButton label="重命名项目" disabled={running} onClick={() => setRenameOpen(true)}>
              <Pencil size={12} />
            </IconButton>
            <IconButton label="删除项目" disabled={running} onClick={() => setDeleteOpen(true)}>
              <Trash2 size={12} />
            </IconButton>
            {running ? (
              <Button size="sm" variant="ghost" icon={<Square size={11} />} onClick={() => void cancel(project.id)}>
                停止识别
              </Button>
            ) : (
              <Button
                size="sm"
                variant="primary"
                icon={busy ? <Loader2 size={12} className="animate-spin" /> : <Mic size={12} />}
                disabled={busy}
                onClick={() => void start()}
              >
                {project.status === "ready" ? "重新识别" : "开始识别"}
              </Button>
            )}
          </div>
        }
      />

      <Panel className="px-4 py-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[10.5px] text-ink-3">
          <span>
            时长 <span className="text-ink-2">{project.durationMs > 0 ? formatDuration(project.durationMs) : "未知"}</span>
          </span>
          <span>
            字幕 <span className="text-ink-2">{rows.length} 条</span>
          </span>
          <span>
            模型 <span className="text-ink-2">{project.asrModels[0] ?? "尚未识别"}</span>
          </span>
        </div>
        {running && (
          <div className="mt-3">
            <Progress value={percent} tone="accent" />
            <div className="mt-1 text-[9.5px] text-ink-3">
              {progress?.message ?? "正在识别…"} {progress?.progress !== null && progress?.progress !== undefined ? `· ${percent}%` : ""}
            </div>
          </div>
        )}
        {translating && (
          <div className="mt-3">
            <Progress
              value={
                translationProgress && translationProgress.total > 0
                  ? (translationProgress.done / translationProgress.total) * 100
                  : 0
              }
              tone="accent"
            />
            <div className="mt-1 text-[9.5px] text-ink-3">
              {translationProgress?.message ?? "正在加载翻译模型…"}
            </div>
          </div>
        )}
        {project.status === "failed" && (
          <p className="mt-2 flex items-start gap-1.5 text-[10.5px] leading-relaxed text-bad">
            <TriangleAlert size={11} className="mt-px shrink-0" />
            <span>上一次识别失败。重新识别会从提取音轨开始，失败原因见上方提示。</span>
          </p>
        )}
        {saveError && (
          <p className="mt-2 flex items-start gap-1.5 text-[10.5px] leading-relaxed text-bad">
            <TriangleAlert size={11} className="mt-px shrink-0" />
            <span>{saveError}</span>
          </p>
        )}
        {engine && !engine.available && rows.length > 0 && (
          <p className="mt-2 flex items-start gap-1.5 text-[10.5px] leading-relaxed text-warn">
            <TriangleAlert size={11} className="mt-px shrink-0" />
            <span>自动翻译不可用：{engine.hint}</span>
          </p>
        )}
      </Panel>

      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h3 className="text-[13px] font-semibold text-ink">日中双语字幕</h3>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="xs"
              variant="secondary"
              icon={<FileUp size={11} />}
              disabled={running}
              title="从已有的 SRT / ASS 文件恢复字幕"
              onClick={() => setImportOpen(true)}
            >
              导入字幕
            </Button>
            {translating ? (
              <Button
                size="xs"
                variant="secondary"
                icon={<Square size={11} />}
                onClick={() => void stopTranslation()}
              >
                取消翻译
              </Button>
            ) : (
              <Button
                size="xs"
                variant="secondary"
                icon={<Languages size={11} />}
                disabled={rows.length === 0 || !engine?.available}
                title={engine?.hint ?? "用本机 llama.cpp + Qwen3-4B 自动翻译"}
                onClick={() => void startTranslation()}
              >
                自动翻译
              </Button>
            )}
            <Button
              size="xs"
              variant="primary"
              icon={<Download size={11} />}
              disabled={rows.length === 0}
              onClick={() => setExportOpen(true)}
            >
              导出…
            </Button>
          </div>
        </div>

        {cuesLoading && activeProjectId === id ? (
          <div className="px-4 py-10 text-center text-[11px] text-ink-3">正在读取字幕…</div>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<Captions size={16} />}
            title={running ? "正在识别…" : "还没有字幕"}
            description={
              running
                ? "whisper.cpp 完成后，字幕会出现在这里。"
                : "点击「开始识别」提取日语人声，然后翻译、校对并导出双语字幕。"
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <div className="min-w-[820px] divide-y divide-line">
              <div className="grid grid-cols-[36px_168px_minmax(0,1fr)_minmax(0,1fr)_76px] gap-3 px-4 py-2 text-[9.5px] font-semibold uppercase tracking-[0.08em] text-ink-3">
                <span>#</span>
                <span>时间</span>
                <span>日语原文</span>
                <span>中文翻译</span>
                <span>校对</span>
              </div>
              {rows.map((cue) => (
                <div
                  key={cue.id}
                  className="grid grid-cols-[36px_168px_minmax(0,1fr)_minmax(0,1fr)_76px] gap-3 px-4 py-2.5 hover:bg-panel-2/40"
                >
                  <span className="pt-1.5 font-mono text-[10px] tabular-nums text-ink-3">{cue.order}</span>
                  <CueTimeFields cue={cue} onCommit={(startMs, endMs) => updateCue(cue.id, { startMs, endMs })} />
                  <textarea
                    value={cue.japanese}
                    rows={2}
                    onChange={(event) => updateCue(cue.id, { japanese: event.target.value })}
                    className="w-full resize-y rounded-[6px] border border-transparent bg-transparent px-1.5 py-1 text-[12px] leading-relaxed text-ink transition-colors hover:border-line focus:border-accent/55 focus:bg-panel-2 focus:outline-none"
                    aria-label={`字幕 ${cue.order} 日语原文`}
                  />
                  <textarea
                    value={cue.chinese}
                    rows={2}
                    onChange={(event) => updateCue(cue.id, { chinese: event.target.value })}
                    placeholder="填写或修改中文翻译…"
                    className="w-full resize-y rounded-[6px] border border-transparent bg-transparent px-1.5 py-1 text-[12px] leading-relaxed text-ink transition-colors placeholder:text-ink-3 hover:border-line focus:border-accent/55 focus:bg-panel-2 focus:outline-none"
                    aria-label={`字幕 ${cue.order} 中文翻译`}
                  />
                  <div className="pt-1">
                    {cue.status === "confirmed" ? (
                      <span className="text-[9.5px] text-good">已确认</span>
                    ) : (
                      <button
                        onClick={() => updateCue(cue.id, { status: "confirmed" })}
                        className="text-[9.5px] text-accent hover:underline"
                      >
                        确认原文
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </Panel>

      <Panel className="px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-ink-3">
          <span>
            第 1 条 {formatClock(rows[0]?.startMs ?? 0)} → 第 {rows.length} 条{" "}
            {formatClock(rows[rows.length - 1]?.endMs ?? 0)}
          </span>
          <span className="inline-flex items-center gap-1">
            <Plus size={11} /> 时间可直接在该行输入，回车或离开输入框即保存
          </span>
        </div>
      </Panel>

      <ExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        projects={[{ projectId: project.id, title: project.title, cues: rows }]}
      />
      <ImportSubtitlesModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        projectId={project.id}
        existingCount={rows.length}
      />
      <RenameProjectModal open={renameOpen} project={project} onClose={() => setRenameOpen(false)} />
      <DeleteProjectModal
        open={deleteOpen}
        project={project}
        onClose={() => setDeleteOpen(false)}
        onDeleted={() => navigate("/")}
      />
    </div>
  );
}
