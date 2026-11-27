import { useNavigate } from "react-router-dom";
import {
  ArrowUpRight,
  Boxes,
  Captions,
  CheckCircle2,
  Clock3,
  FlaskConical,
  ListChecks,
  Sparkles,
  TriangleAlert,
  Workflow,
} from "lucide-react";
import { hardwareProfile } from "@/services/systemService";
import { installedBytes } from "@/data/modelCatalog";
import { formatBytes, formatClock, formatRelative } from "@/lib/format";
import { pipelineStageLabels } from "@/domain/labels";
import { useProjectStore } from "@/store/projectStore";
import { useModelStore } from "@/store/modelStore";
import { SectionHeading } from "@/components/ui/Panel";
import { Panel, PanelHeader } from "@/components/ui/Panel";
import { Button } from "@/components/ui/Button";
import { Progress } from "@/components/ui/Progress";
import { EmptyState } from "@/components/ui/EmptyState";
import { ProjectStatusBadge, StageBadge, CompatibilityBadge } from "@/components/domain/StatusBadges";
import { JobCard } from "@/features/dashboard/JobCard";
import { StatCard } from "@/features/dashboard/StatCard";
import { HardwarePanel } from "@/features/dashboard/HardwarePanel";
import type { ModelCategory } from "@/domain/types";

const statusModels: Array<{ modelId: string; category: ModelCategory }> = [
  { modelId: "kotoba-whisper-v2.2", category: "asr" },
  { modelId: "qwen3-asr-1.7b", category: "asr" },
  { modelId: "silero-vad", category: "vad" },
  { modelId: "qwen3-forced-aligner-0.6b", category: "aligner" },
  { modelId: "qwen3-4b-gguf", category: "llm" },
];

export function DashboardPage() {
  const navigate = useNavigate();
  const projects = useProjectStore((state) => state.projects);
  const jobs = useProjectStore((state) => state.jobs);
  const cues = useProjectStore((state) => state.cues);
  const models = useModelStore((state) => state.models);

  const runningJobs = jobs.filter((job) => job.status === "running");
  const queuedJobs = jobs.filter((job) => job.status === "queued" || job.status === "paused");
  const pendingReviews = projects.reduce((sum, project) => sum + project.reviewCount, 0);
  const installedVariants = models.flatMap((model) =>
    model.variants.filter((variant) => variant.installed).map((variant) => ({ model, variant })),
  );
  const completedProjects = projects.filter((project) => project.status === "completed");
  const sampleConfirmed = cues.filter((cue) => cue.status === "confirmed").length;
  const dateLabel = new Intl.DateTimeFormat("zh-CN", {
    month: "long",
    day: "numeric",
    weekday: "long",
  }).format(new Date());

  return (
    <div className="space-y-4 animate-fade-up">
      <SectionHeading
        eyebrow="Dashboard"
        title="欢迎回来"
        description={`${dateLabel} · 本地优先的日语字幕工作站。所有处理只在本机完成，不连接远程 LLM。`}
        actions={
          <>
            <Button variant="secondary" icon={<FlaskConical size={13} />} onClick={() => navigate("/lab")}>
              模型实验室
            </Button>
            <Button variant="primary" icon={<span className="text-[15px] leading-none">＋</span>} onClick={() => navigate("/projects?new=1")}>
              新建项目
            </Button>
          </>
        }
      />

      <div className="flex items-start gap-2.5 rounded-[10px] border border-warn/20 bg-warn/[0.045] px-3.5 py-2.5">
        <FlaskConical size={14} className="mt-px shrink-0 text-warn" />
        <p className="flex-1 text-[11px] leading-relaxed text-ink-2">
          <span className="font-medium text-warn">引擎未接入。</span>{" "}
          项目、任务与测试记录从真实空状态开始；设备检测、模型下载与实验室推理尚未实现，界面会标明 NOT_IMPLEMENTED。
        </p>
        <button
          onClick={() => navigate("/lab")}
          className="shrink-0 text-[11px] font-medium text-warn hover:underline"
        >
          查看实验室
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard
          label="进行中任务"
          value={String(runningJobs.length)}
          unit={`+ ${queuedJobs.length} 等待`}
          hint={runningJobs.map((job) => job.detail).join(" · ") || "当前没有运行中的任务"}
          icon={<Workflow size={14} />}
          tone="accent"
        />
        <StatCard
          label="待校对字幕"
          value={String(pendingReviews)}
          unit="条"
          hint="来自当前项目记录"
          icon={<ListChecks size={14} />}
          tone="warn"
        />
        <StatCard
          label="已安装模型"
          value={String(installedVariants.length)}
          unit="个变体"
          hint={`${formatBytes(installedBytes(models))} 本地占用`}
          icon={<Boxes size={14} />}
          tone="good"
        />
        <StatCard
          label="已交付字幕"
          value={String(completedProjects.length)}
          unit="个项目"
          hint={`${sampleConfirmed} 条字幕已确认`}
          icon={<Captions size={14} />}
          tone="info"
        />
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
        <Panel className="xl:col-span-2">
          <PanelHeader
            icon={<Workflow size={14} />}
            title="任务队列"
            description="后台异步调度，界面始终保持响应"
            actions={
              <Button size="xs" variant="ghost" trailingIcon={<ArrowUpRight size={11} />} onClick={() => navigate("/projects")}>
                全部项目
              </Button>
            }
          />
          <div className="space-y-2 px-4 pb-4">
            {jobs.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 size={18} />}
                title="队列已清空"
                description="导入素材后，识别、对齐与翻译任务会显示在这里。"
              />
            ) : (
              jobs.map((job) => <JobCard key={job.id} job={job} />)
            )}
          </div>
        </Panel>
        <HardwarePanel hardware={hardwareProfile} />
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
        <Panel className="xl:col-span-2">
          <PanelHeader
            icon={<Clock3 size={14} />}
            title="最近项目"
            description="点击项目进入对应的校对或编辑页面"
            actions={
              <Button size="xs" variant="ghost" onClick={() => navigate("/projects")}>
                管理项目
              </Button>
            }
          />
          <div className="overflow-x-auto">
            {projects.length === 0 ? (
              <div className="px-4 pb-4">
                <EmptyState
                  icon={<Captions size={18} />}
                  title="还没有项目"
                  description="导入视频并新建项目后，最近的项目会显示在这里。"
                />
              </div>
            ) : (
              <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-y border-line text-[10px] uppercase tracking-[0.08em] text-ink-3">
                  <th className="px-4 py-2 font-medium">项目</th>
                  <th className="px-3 py-2 font-medium">阶段</th>
                  <th className="px-3 py-2 font-medium">字幕</th>
                  <th className="px-3 py-2 font-medium">进度</th>
                  <th className="px-3 py-2 font-medium">更新</th>
                  <th className="px-4 py-2 text-right font-medium">状态</th>
                </tr>
              </thead>
              <tbody>
                {projects.slice(0, 5).map((project) => (
                  <tr
                    key={project.id}
                    onClick={() =>
                      navigate(project.status === "needs_review" ? "/review" : "/editor")
                    }
                    className="cursor-pointer border-b border-line/60 text-[11.5px] transition-colors last:border-0 hover:bg-panel-2"
                  >
                    <td className="max-w-[240px] px-4 py-2.5">
                      <div className="truncate font-medium text-ink">{project.title}</div>
                      <div className="mt-0.5 text-[10px] text-ink-3">
                        {formatClock(project.durationMs)} · {project.audioTracks.length} 条音轨
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <StageBadge stage={project.stage} />
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="tabular-nums text-ink-2">{project.cueCount}</span>
                      {project.reviewCount > 0 && (
                        <span className="ml-1.5 inline-flex items-center gap-0.5 text-[10px] text-warn">
                          <TriangleAlert size={9} />
                          {project.reviewCount}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <Progress value={project.progress} tone={project.status === "failed" ? "bad" : "accent"} className="w-16" />
                        <span className="w-7 text-[10px] tabular-nums text-ink-3">{project.progress}%</span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-[10.5px] text-ink-3">
                      {formatRelative(project.updatedAt)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <ProjectStatusBadge status={project.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
              </table>
            )}
          </div>
        </Panel>

        <Panel>
          <PanelHeader
            icon={<Boxes size={14} />}
            title="模型状态"
            description="当前设备上的可用性"
            actions={
              <Button size="xs" variant="ghost" onClick={() => navigate("/models")}>
                模型中心
              </Button>
            }
          />
          <div className="space-y-1 px-3 pb-3">
            {statusModels.map(({ modelId, category }) => {
              const model = models.find((item) => item.id === modelId);
              if (!model) return null;
              const variant = model.variants.find((item) => item.id === model.defaultVariantId) ?? model.variants[0];
              return (
                <button
                  key={model.id}
                  onClick={() => navigate("/models")}
                  className="flex w-full items-center gap-2.5 rounded-[7px] px-2 py-2 text-left transition-colors hover:bg-panel-2"
                >
                  <span className="w-10 shrink-0 text-[9px] font-semibold uppercase tracking-[0.08em] text-ink-3">
                    {category === "aligner" ? "ALIGN" : category.toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[11.5px] font-medium text-ink">{model.name}</span>
                    <span className="block truncate text-[10px] text-ink-3">
                      {variant?.installed ? "已安装" : "未安装"} · {variant?.quantization.toUpperCase()}
                    </span>
                  </span>
                  <CompatibilityBadge status={variant?.compatibility ?? "not_tested"} />
                </button>
              );
            })}
          </div>
        </Panel>
      </div>

      <Panel>
        <PanelHeader icon={<Sparkles size={14} />} title="最近处理记录" description="任务调度器尚未实现，没有可显示的事件" />
        <div className="px-4 pb-4 pt-3">
          <EmptyState
            icon={<Sparkles size={18} />}
            title="暂无处理记录"
            description="真实任务事件接入后会显示在这里。"
          />
        </div>
      </Panel>

      <div className="flex items-center justify-between px-1 pb-2 text-[10px] text-ink-3">
        <span>KoeSub Studio · 本地优先 · 数据不会离开你的设备</span>
        <span>
          下一步：{pipelineStageLabels.review} → {pipelineStageLabels.alignment} → {pipelineStageLabels.translation}
        </span>
      </div>
    </div>
  );
}
