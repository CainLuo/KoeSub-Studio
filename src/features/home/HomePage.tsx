import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  Captions,
  CircleAlert,
  FolderPlus,
  Loader2,
  RefreshCw,
  Square,
  TriangleAlert,
} from "lucide-react";
import type { AsrEngineStatus, Project } from "@/domain/types";
import { formatBytes, formatRelative, truncateMiddle } from "@/lib/format";
import { canTranscribe, getAsrEngineStatus } from "@/services/asrService";
import { useAppStore } from "@/store/appStore";
import { useProjectStore } from "@/store/projectStore";
import { Panel, SectionHeading } from "@/components/ui/Panel";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { Progress } from "@/components/ui/Progress";
import { ProjectStatusBadge } from "@/components/domain/StatusBadges";
import { NewProjectModal } from "@/features/projects/NewProjectModal";
import { cn } from "@/lib/cn";

function ProjectRow({ project, engineReady }: { project: Project; engineReady: boolean }) {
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
        {running ? (
          <Button
            size="xs"
            variant="ghost"
            icon={<Square size={10} />}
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

  const ready = engine?.available ?? false;

  return (
    <div className="space-y-4 animate-fade-up">
      <SectionHeading
        eyebrow="Workbench"
        title="日语人声 → 文字"
        description="导入视频，Whisper 在本机识别日语对白，Qwen3-4B 在本地翻译成中文；校对后可导出日语、中文或日中双语字幕。"
        actions={
          <Button
            variant="primary"
            icon={<FolderPlus size={13} />}
            onClick={() => setNewOpen(true)}
          >
            导入视频
          </Button>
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
          <Badge tone="neutral">{projects.length}</Badge>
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
              <ProjectRow key={project.id} project={project} engineReady={ready} />
            ))}
          </div>
        )}
      </Panel>

      <NewProjectModal
        open={newOpen}
        onClose={() => setNewOpen(false)}
      />
    </div>
  );
}
