import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  Captions,
  CheckSquare,
  CircleAlert,
  Download,
  FolderPlus,
  Loader2,
  Pencil,
  RefreshCw,
  Square as StopSquare,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import type { AsrEngineStatus, Project, SubtitleCue } from "@/domain/types";
import { formatBytes, formatRelative, truncateMiddle } from "@/lib/format";
import { canTranscribe, getAsrEngineStatus } from "@/services/asrService";
import { loadProjectCues } from "@/services/projectService";
import { useAppStore } from "@/store/appStore";
import { useProjectStore } from "@/store/projectStore";
import { Panel, SectionHeading } from "@/components/ui/Panel";
import { Button, IconButton } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { Progress } from "@/components/ui/Progress";
import { ProjectStatusBadge } from "@/components/domain/StatusBadges";
import { NewProjectModal } from "@/features/projects/NewProjectModal";
import {
  DeleteProjectModal,
  RenameProjectModal,
  TrashModal,
} from "@/features/projects/ProjectDialogs";
import { ExportModal } from "@/features/export/ExportModal";
import { cn } from "@/lib/cn";

function ProjectRow({
  project,
  engineReady,
  selected,
  onSelect,
  onRename,
  onDelete,
}: {
  project: Project;
  engineReady: boolean;
  selected: boolean;
  onSelect: (selected: boolean) => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  const transcribe = useProjectStore((state) => state.transcribe);
  const cancel = useProjectStore((state) => state.cancel);
  const progress = useProjectStore((state) => state.progress[project.id]);
  const pushToast = useAppStore((state) => state.pushToast);
  const [busy, setBusy] = useState(false);

  const start = async () => {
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

  const running = project.status === "running";
  const percent = Math.round((progress?.progress ?? project.progress) * 100);

  return (
    <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center">
      <button
        type="button"
        role="checkbox"
        aria-checked={selected}
        aria-label={`选择 ${project.title}`}
        onClick={() => onSelect(!selected)}
        className={cn(
          "inline-flex size-5 shrink-0 items-center justify-center rounded-[5px] border transition-colors",
          selected
            ? "border-accent/40 bg-accent/15 text-accent"
            : "border-line-strong text-transparent hover:border-line-strong hover:bg-panel-3",
        )}
      >
        <CheckSquare size={11} />
      </button>
      <div
        className="hidden size-10 shrink-0 rounded-[8px] sm:block"
        style={{
          backgroundImage: `linear-gradient(145deg, hsl(${project.thumbnailHue} 52% 32%), hsl(${project.thumbnailHue + 34} 44% 15%))`,
        }}
        aria-hidden
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate text-[12.5px] font-medium text-ink">{project.title}</span>
          <ProjectStatusBadge status={project.status} />
          {project.cueCount > 0 && (
            <Badge tone="neutral">{project.cueCount} 条字幕</Badge>
          )}
        </div>
        <div className="mt-0.5 truncate font-mono text-[10px] text-ink-3" title={project.videoPath}>
          {truncateMiddle(project.videoPath, 64)}
        </div>
        <div className="mt-1 text-[10px] text-ink-3">
          更新于 {formatRelative(project.updatedAt)}
          {project.durationMs > 0 ? ` · 时长 ${Math.round(project.durationMs / 1000)} 秒` : ""}
          {project.asrModels.length > 0 ? ` · ${project.asrModels.join("、")}` : ""}
        </div>
        {running && (
          <div className="mt-2 max-w-sm">
            <Progress value={percent} tone="accent" />
            <div className="mt-1 text-[9.5px] text-ink-3">
              {progress?.message ?? "正在识别…"} {progress?.progress !== null && progress?.progress !== undefined ? `· ${percent}%` : ""}
            </div>
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <IconButton label="重命名项目" disabled={running} onClick={onRename}>
          <Pencil size={11} />
        </IconButton>
        <IconButton label="删除项目" disabled={running} onClick={onDelete}>
          <Trash2 size={11} />
        </IconButton>
        {running ? (
          <Button
            size="xs"
            variant="ghost"
            icon={<StopSquare size={10} />}
            onClick={() => void cancel(project.id)}
          >
            停止
          </Button>
        ) : (
          <Button
            size="xs"
            variant={project.status === "ready" ? "secondary" : "primary"}
            icon={busy ? <Loader2 size={11} className="animate-spin" /> : <Captions size={11} />}
            disabled={!engineReady || busy}
            title={engineReady ? "提取音频并识别日语人声" : "识别环境未就绪，先安装模型与 whisper-cli"}
            onClick={() => void start()}
          >
            {project.status === "ready" ? "重新识别" : "开始识别"}
          </Button>
        )}
        {project.status === "ready" && (
          <Link
            to={`/project/${project.id}`}
            className="inline-flex h-7 items-center gap-1.5 rounded-[7px] px-2 text-[11.5px] font-medium text-ink-2 transition-colors hover:bg-panel-3 hover:text-ink"
          >
            查看字幕 <ArrowRight size={11} />
          </Link>
        )}
      </div>
    </div>
  );
}

export function HomePage() {
  const [searchParams] = useSearchParams();
  const [newOpen, setNewOpen] = useState(searchParams.get("new") === "1");
  const projects = useProjectStore((state) => state.projects);
  const persistence = useProjectStore((state) => state.persistence);
  const persistenceError = useProjectStore((state) => state.persistenceError);
  const [engine, setEngine] = useState<AsrEngineStatus | null>(null);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [renaming, setRenaming] = useState<Project | null>(null);
  const [deleting, setDeleting] = useState<Project | null>(null);
  const [trashOpen, setTrashOpen] = useState(false);
  const trash = useProjectStore((state) => state.trash);
  const loadTrash = useProjectStore((state) => state.loadTrash);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportProjects, setExportProjects] = useState<
    Array<{ projectId: string; title: string; cues: SubtitleCue[] }>
  >([]);
  const [loadingExport, setLoadingExport] = useState(false);
  const pushToast = useAppStore((state) => state.pushToast);

  const refreshEngine = useCallback(async () => {
    setChecking(true);
    setEngineError(null);
    try {
      setEngine(await getAsrEngineStatus());
    } catch (error) {
      setEngineError(error instanceof Error ? error.message : String(error));
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void refreshEngine();
  }, [refreshEngine]);

  // The trash lives in the database too; reading it on open means a project
  // deleted in an earlier launch can still be restored here.
  useEffect(() => {
    if (canTranscribe()) void loadTrash();
  }, [loadTrash]);

  const ready = engine?.available ?? false;
  const selectedProjects = projects.filter((project) => selected.includes(project.id));

  /**
   * A batch export needs each selected project's cues. They are read through
   * the same command the project page uses; a read failure names the project
   * and exports nothing.
   */
  const openBatchExport = async () => {
    setLoadingExport(true);
    try {
      const loaded = [];
      for (const project of selectedProjects) {
        try {
          const cues = await loadProjectCues(project.id);
          loaded.push({ projectId: project.id, title: project.title, cues });
        } catch (error) {
          throw new Error(
            `读取「${project.title}」的字幕失败：${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
      setExportProjects(loaded);
      setExportOpen(true);
    } catch (error) {
      pushToast({
        tone: "bad",
        title: "无法批量导出",
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setLoadingExport(false);
    }
  };

  return (
    <div className="space-y-4 animate-fade-up">
      <SectionHeading
        eyebrow="Workbench"
        title="日语人声 → 文字"
        description="导入视频，Whisper 在本机识别日语对白，Qwen3-4B 在本地翻译成中文；校对后可导出日语、中文或日中双语字幕。"
        actions={
          <div className="flex items-center gap-1.5">
            {selected.length > 0 && (
              <Button
                variant="secondary"
                icon={loadingExport ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />}
                disabled={loadingExport}
                onClick={() => void openBatchExport()}
              >
                批量导出 {selected.length}
              </Button>
            )}
            <Button
              variant="primary"
              icon={<FolderPlus size={13} />}
              onClick={() => setNewOpen(true)}
            >
              导入视频
            </Button>
          </div>
        }
      />

      <Panel>
        <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-3.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[12.5px] font-medium text-ink">识别环境</span>
              {checking ? (
                <Badge tone="neutral">检测中</Badge>
              ) : engineError ? (
                <Badge tone="bad">无法检测</Badge>
              ) : ready ? (
                <Badge tone="good" dot>就绪</Badge>
              ) : (
                <Badge tone="warn" dot>未就绪</Badge>
              )}
            </div>
            {engineError ? (
              <p className="mt-1.5 text-[10.5px] leading-relaxed text-bad">{engineError}</p>
            ) : engine ? (
              <div className="mt-1.5 space-y-1 text-[10.5px] leading-relaxed text-ink-2">
                <p>
                  whisper-cli：
                  {engine.binaryPath ? (
                    <span className="font-mono text-[10px] text-ink-2">
                      {engine.binaryPath}
                      {engine.version ? ` · ${engine.version}` : ""}
                    </span>
                  ) : (
                    <span className="text-warn">未找到</span>
                  )}
                </p>
                <p>
                  模型：
                  {engine.model ? (
                    <span className="text-ink-2">
                      {engine.model.fileName} · {formatBytes(engine.model.sizeBytes)}
                    </span>
                  ) : (
                    <Link to="/models" className="text-accent hover:underline">
                      尚未下载 Whisper 模型
                    </Link>
                  )}
                </p>
                {engine.hint && (
                  <p className="flex items-start gap-1.5 text-warn">
                    <TriangleAlert size={11} className="mt-px shrink-0" />
                    <span>{engine.hint}</span>
                  </p>
                )}
              </div>
            ) : null}
          </div>
          <Button
            size="xs"
            variant="ghost"
            icon={<RefreshCw size={11} className={cn(checking && "animate-spin")} />}
            disabled={checking || !canTranscribe()}
            onClick={() => void refreshEngine()}
          >
            重新检测
          </Button>
        </div>
        {!ready && engine?.binaryPath === null && (
          <div className="mx-4 mb-4 rounded-[8px] border border-line bg-panel-2/50 px-3 py-2.5">
            <p className="text-[10.5px] leading-relaxed text-ink-2">
              应用不内置 whisper.cpp。macOS 可在终端运行下面的命令，然后点「重新检测」：
            </p>
            <code className="mt-1.5 block select-all rounded-[6px] bg-app px-2 py-1 font-mono text-[11px] text-ink">
              brew install whisper.cpp
            </code>
            <p className="mt-1.5 text-[9.5px] leading-relaxed text-ink-3">
              Windows / Linux 需要自行构建 whisper.cpp，并把 whisper-cli 放进 PATH。
            </p>
          </div>
        )}
      </Panel>

      {(persistence === "unavailable" || persistence === "error") && persistenceError && (
        <div className="flex items-start gap-2.5 rounded-[10px] border border-warn/25 bg-warn/[0.05] px-3.5 py-2.5">
          <CircleAlert size={13} className="mt-0.5 shrink-0 text-warn" />
          <p className="text-[11px] leading-relaxed text-ink-2">{persistenceError}</p>
        </div>
      )}

      <Panel>
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <div>
            <h3 className="text-[13px] font-semibold text-ink">视频项目</h3>
            <p className="mt-0.5 text-[10.5px] text-ink-3">识别结果保存在本地 SQLite，不上传。</p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="xs"
              variant="ghost"
              icon={<Trash2 size={11} />}
              onClick={() => setTrashOpen(true)}
            >
              回收站{trash.length > 0 ? ` ${trash.length}` : ""}
            </Button>
            {projects.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  setSelected(
                    selected.length === projects.length ? [] : projects.map((project) => project.id),
                  )
                }
                className="text-[10.5px] text-ink-3 transition-colors hover:text-ink-2"
              >
                {selected.length === projects.length ? "取消全选" : "全选"}
              </button>
            )}
            <Badge tone="neutral">{projects.length}</Badge>
          </div>
        </div>
        {projects.length === 0 ? (
          <EmptyState
            icon={<Captions size={16} />}
            title={persistence === "loading" ? "正在读取项目…" : "还没有视频"}
            description="导入一个视频或音频文件，第一次识别会在本机完成。"
            action={
              <Button variant="primary" size="sm" onClick={() => setNewOpen(true)}>
                导入视频
              </Button>
            }
          />
        ) : (
          <div className="divide-y divide-line">
            {projects.map((project) => (
              <ProjectRow
                key={project.id}
                project={project}
                engineReady={ready}
                selected={selected.includes(project.id)}
                onSelect={(checked) =>
                  setSelected((current) =>
                    checked
                      ? [...new Set([...current, project.id])]
                      : current.filter((id) => id !== project.id),
                  )
                }
                onRename={() => setRenaming(project)}
                onDelete={() => setDeleting(project)}
              />
            ))}
          </div>
        )}
      </Panel>

      <NewProjectModal open={newOpen} onClose={() => setNewOpen(false)} />
      <RenameProjectModal open={renaming !== null} project={renaming} onClose={() => setRenaming(null)} />
      <DeleteProjectModal
        open={deleting !== null}
        project={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={(projectId) =>
          setSelected((current) => current.filter((id) => id !== projectId))
        }
      />
      <ExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        projects={exportProjects}
      />
      <TrashModal open={trashOpen} onClose={() => setTrashOpen(false)} />
    </div>
  );
}
