import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Captions,
  Download,
  FileText,
  Languages,
  Loader2,
  Mic,
  Square,
  TriangleAlert,
} from "lucide-react";
import type { TranslationEngineStatus, TranslationProgress } from "@/domain/types";
import { buildPlainText, buildSrt, fileStem } from "@/domain/srt";
import { formatClock, formatBytes, formatDuration } from "@/lib/format";
import { saveSubtitleFile } from "@/services/exportService";
import {
  canTranslate,
  getTranslationEngineStatus,
  listenTranslationProgress,
  translateProject,
} from "@/services/translationService";
import { useAppStore } from "@/store/appStore";
import { useProjectStore } from "@/store/projectStore";
import { Panel, SectionHeading } from "@/components/ui/Panel";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Progress } from "@/components/ui/Progress";
import { ProjectStatusBadge } from "@/components/domain/StatusBadges";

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
  const srtBom = useAppStore((state) => state.settings.srtBom);
  const pushToast = useAppStore((state) => state.pushToast);
  const [busy, setBusy] = useState(false);
  const [engine, setEngine] = useState<TranslationEngineStatus | null>(null);
  const [translating, setTranslating] = useState(false);
  const [translationProgress, setTranslationProgress] = useState<TranslationProgress | null>(null);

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

  const exportBilingual = async () => {
    if (!project) return;
    try {
      const result = await saveSubtitleFile(
        `${fileStem(project.title)}.japanese_chinese.srt`,
        buildSrt(rows, "bilingual", srtBom),
      );
      if (result.mode === "cancelled") return;
      pushToast({
        tone: "good",
        title: "双语 SRT 已导出",
        description:
          result.mode === "file"
            ? `${result.path} · ${formatBytes(result.bytes)}`
            : "已通过浏览器下载。",
      });
    } catch (error) {
      pushToast({
        tone: "bad",
        title: "导出失败",
        description: error instanceof Error ? error.message : String(error),
      });
    }
  };

  const exportText = async () => {
    if (!project) return;
    try {
      const result = await saveSubtitleFile(
        `${fileStem(project.title)}.txt`,
        buildPlainText(rows),
      );
      if (result.mode === "cancelled") return;
      pushToast({
        tone: "good",
        title: "文本已导出",
        description:
          result.mode === "file"
            ? `${result.path} · ${formatBytes(result.bytes)}`
            : "已通过浏览器下载。",
      });
    } catch (error) {
      pushToast({
        tone: "bad",
        title: "导出失败",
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
              : "项目可能已不存在，或本地数据库不可用。"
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
              icon={translating ? <Loader2 size={11} className="animate-spin" /> : <Languages size={11} />}
              disabled={rows.length === 0 || translating || !engine?.available}
              title={engine?.hint ?? "用本机 llama.cpp + Qwen3-4B 自动翻译"}
              onClick={() => void startTranslation()}
            >
              {translating ? "翻译中…" : "自动翻译"}
            </Button>
            <Button
              size="xs"
              variant="secondary"
              icon={<Download size={11} />}
              disabled={rows.length === 0}
              onClick={() => void exportBilingual()}
            >
              导出双语 SRT
            </Button>
            <Button
              size="xs"
              variant="ghost"
              icon={<FileText size={11} />}
              disabled={rows.length === 0}
              onClick={() => void exportText()}
            >
              导出 TXT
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
            <div className="min-w-[720px] divide-y divide-line">
              <div className="grid grid-cols-[36px_108px_minmax(0,1fr)_minmax(0,1fr)_76px] gap-3 px-4 py-2 text-[9.5px] font-semibold uppercase tracking-[0.08em] text-ink-3">
                <span>#</span>
                <span>时间</span>
                <span>日语原文</span>
                <span>中文翻译</span>
                <span>校对</span>
              </div>
              {rows.map((cue) => (
                <div
                  key={cue.id}
                  className="grid grid-cols-[36px_108px_minmax(0,1fr)_minmax(0,1fr)_76px] gap-3 px-4 py-2.5 hover:bg-panel-2/40"
                >
                  <span className="pt-1.5 font-mono text-[10px] tabular-nums text-ink-3">{cue.order}</span>
                  <span className="pt-1.5 font-mono text-[9.5px] leading-relaxed text-ink-3">
                    {formatClock(cue.startMs)} → {formatClock(cue.endMs)}
                  </span>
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
    </div>
  );
}
