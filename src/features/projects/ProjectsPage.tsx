import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowUpRight,
  AudioLines,
  Captions,
  LayoutGrid,
  List,
  Plus,
  SearchX,
  TriangleAlert,
} from "lucide-react";
import type { Project, ProjectStatus } from "@/domain/types";
import { pipelineStageLabels } from "@/domain/labels";
import { formatClock, formatRelative } from "@/lib/format";
import { useProjectStore, type PersistenceStatus } from "@/store/projectStore";
import { SectionHeading } from "@/components/ui/Panel";
import { Panel } from "@/components/ui/Panel";
import { Button } from "@/components/ui/Button";
import { SearchInput, Select } from "@/components/ui/Field";
import { Progress } from "@/components/ui/Progress";
import { EmptyState } from "@/components/ui/EmptyState";
import { SegmentedControl, Tabs } from "@/components/ui/Tabs";
import { ProjectStatusBadge, StageBadge } from "@/components/domain/StatusBadges";
import { NewProjectModal } from "@/features/projects/NewProjectModal";
import { cn } from "@/lib/cn";

type StatusFilter = "all" | ProjectStatus;
type SortKey = "updated" | "name" | "progress";
type ViewMode = "grid" | "list";

const filterOrder: StatusFilter[] = ["all", "in_progress", "needs_review", "completed", "paused", "failed"];
const persistenceLabels: Record<PersistenceStatus, string> = {
  loading: "正在读取本地数据库…",
  ready: "本地数据库已连接",
  unavailable: "本地数据库未连接",
  error: "本地数据库写入失败",
};

const filterLabels: Record<StatusFilter, string> = {
  all: "全部",
  in_progress: "处理中",
  needs_review: "待校对",
  completed: "已完成",
  paused: "已暂停",
  failed: "失败",
};

function ProjectThumbnail({ project }: { project: Project }) {
  const hue = project.thumbnailHue;
  return (
    <div
      className="relative h-[104px] overflow-hidden rounded-t-[12px]"
      style={{
        backgroundImage: `linear-gradient(145deg, hsl(${hue} 52% 30%), hsl(${hue + 34} 44% 13%))`,
      }}
    >
      <div
        className="absolute inset-0 opacity-[0.16]"
        style={{
          backgroundImage:
            "repeating-linear-gradient(115deg, rgb(255 255 255 / 0.55) 0px, rgb(255 255 255 / 0.55) 1px, transparent 1px, transparent 14px)",
        }}
      />
      <Captions
        size={54}
        strokeWidth={1}
        className="absolute -bottom-3 right-4 text-white/15"
      />
      <div className="absolute inset-x-0 top-0 flex items-start justify-between p-2.5">
        <ProjectStatusBadge status={project.status} />
        <span className="rounded-[5px] bg-black/35 px-1.5 py-0.5 text-[9.5px] font-medium tabular-nums text-white/90 backdrop-blur-sm">
          {formatClock(project.durationMs)}
        </span>
      </div>
      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 p-2.5">
        <div className="flex flex-wrap gap-1">
          {project.asrModels.slice(0, 2).map((model) => (
            <span
              key={model}
              className="rounded-[4px] bg-black/30 px-1.5 py-0.5 text-[9px] text-white/85 backdrop-blur-sm"
            >
              {model}
            </span>
          ))}
          {project.asrModels.length === 0 && (
            <span className="rounded-[4px] bg-black/30 px-1.5 py-0.5 text-[9px] text-white/70">
              尚未选择识别模型
            </span>
          )}
        </div>
        <span className="flex items-center gap-1 rounded-[4px] bg-black/30 px-1.5 py-0.5 text-[9px] text-white/80">
          <AudioLines size={9} /> {project.audioTracks.length}
        </span>
      </div>
    </div>
  );
}

export function ProjectsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const projects = useProjectStore((state) => state.projects);
  const setActiveProject = useProjectStore((state) => state.setActiveProject);
  const persistence = useProjectStore((state) => state.persistence);
  const persistenceError = useProjectStore((state) => state.persistenceError);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [sortKey, setSortKey] = useState<SortKey>("updated");
  const [view, setView] = useState<ViewMode>("grid");

  const modalOpen = searchParams.get("new") === "1";
  const closeModal = () => {
    searchParams.delete("new");
    setSearchParams(searchParams, { replace: true });
  };

  const counts = useMemo(() => {
    const result: Record<StatusFilter, number> = {
      all: projects.length,
      in_progress: 0,
      needs_review: 0,
      completed: 0,
      paused: 0,
      failed: 0,
    };
    for (const project of projects) result[project.status] += 1;
    return result;
  }, [projects]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    const result = projects.filter((project) => {
      const matchesStatus = statusFilter === "all" || project.status === statusFilter;
      const matchesTerm =
        term.length === 0 ||
        project.title.toLowerCase().includes(term) ||
        project.originalTitle.toLowerCase().includes(term) ||
        project.videoPath.toLowerCase().includes(term);
      return matchesStatus && matchesTerm;
    });
    return result.sort((a, b) => {
      if (sortKey === "name") return a.title.localeCompare(b.title, "ja");
      if (sortKey === "progress") return b.progress - a.progress;
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  }, [projects, query, statusFilter, sortKey]);

  const openProject = (project: Project) => {
    setActiveProject(project.id);
    navigate(project.status === "needs_review" ? "/review" : "/editor");
  };

  return (
    <div className="space-y-4 animate-fade-up">
      <SectionHeading
        eyebrow="Projects"
        title="项目"
        description="每个项目引用原始视频、音轨、ASR 结果、校对记录与翻译，不会复制大型视频文件。"
        actions={
          <Button variant="primary" icon={<Plus size={13} />} onClick={() => setSearchParams({ new: "1" })}>
            新建项目
          </Button>
        }
      />

      {persistence !== "ready" && (
        <Panel className="flex items-start gap-2.5 px-3 py-2.5">
          <TriangleAlert
            size={13}
            className={cn("mt-px shrink-0", persistence === "loading" ? "text-ink-3" : "text-warn")}
          />
          <div className="text-[11px] leading-relaxed">
            <span className="font-medium text-ink">{persistenceLabels[persistence]}</span>
            {persistenceError && <p className="mt-0.5 text-ink-3">{persistenceError}</p>}
          </div>
        </Panel>
      )}

      <Panel className="flex flex-col gap-3 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="搜索项目名称、原始标题或文件路径…"
            className="w-[300px]"
          />
          <div className="ml-auto flex items-center gap-2">
            <Select
              value={sortKey}
              onChange={(event) => setSortKey(event.target.value as SortKey)}
              options={[
                { value: "updated", label: "最近更新" },
                { value: "name", label: "名称排序" },
                { value: "progress", label: "进度排序" },
              ]}
              wrapperClassName="w-[116px]"
              aria-label="排序方式"
            />
            <SegmentedControl<ViewMode>
              value={view}
              onChange={setView}
              options={[
                { value: "grid", label: <LayoutGrid size={12} /> },
                { value: "list", label: <List size={12} /> },
              ]}
              className="h-8"
            />
          </div>
        </div>
        <Tabs
          items={filterOrder.map((id) => ({
            id,
            label: filterLabels[id],
            count: counts[id],
          }))}
          value={statusFilter}
          onChange={(id) => setStatusFilter(id as StatusFilter)}
          className="-mx-1"
        />
      </Panel>

      {filtered.length === 0 ? (
        <Panel>
          {projects.length === 0 ? (
            <EmptyState
              icon={<Captions size={18} />}
              title="还没有项目"
              description="导入视频并新建项目后，识别、对齐与翻译结果会出现在这里。"
              action={
                <Button variant="primary" icon={<Plus size={13} />} onClick={() => setSearchParams({ new: "1" })}>
                  新建项目
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={<SearchX size={18} />}
              title="没有符合条件的项目"
              description="尝试清空搜索关键词，或切换到其他状态筛选。"
              action={
                <Button
                  variant="secondary"
                  onClick={() => {
                    setQuery("");
                    setStatusFilter("all");
                  }}
                >
                  重置筛选
                </Button>
              }
            />
          )}
        </Panel>
      ) : view === "grid" ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((project) => (
            <Panel
              key={project.id}
              className="group overflow-hidden transition-colors duration-200 hover:border-line-strong"
            >
              <button className="block w-full text-left" onClick={() => openProject(project)}>
                <ProjectThumbnail project={project} />
                <div className="p-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="truncate text-[13px] font-semibold tracking-[-0.01em] text-ink group-hover:text-accent">
                        {project.title}
                      </h3>
                      <p className="mt-0.5 truncate text-[10px] text-ink-3">{project.originalTitle}</p>
                    </div>
                    <span className="shrink-0 text-[11px] font-medium tabular-nums text-ink-2">
                      {project.progress}%
                    </span>
                  </div>

                  <div className="mt-2.5 flex items-center gap-2">
                    <StageBadge stage={project.stage} />
                    <span className="text-[10px] text-ink-3">{formatRelative(project.updatedAt)}更新</span>
                  </div>

                  <Progress
                    value={project.progress}
                    tone={project.status === "failed" ? "bad" : project.status === "completed" ? "good" : "accent"}
                    className="mt-2.5"
                  />

                  <div className="mt-3 flex items-center gap-3 border-t border-line pt-2.5 text-[10px] text-ink-3">
                    <span>{project.cueCount} 条字幕</span>
                    {project.reviewCount > 0 ? (
                      <span className="inline-flex items-center gap-1 text-warn">
                        <TriangleAlert size={9} />
                        {project.reviewCount} 待校对
                      </span>
                    ) : (
                      <span className="text-ink-3/80">无待校对</span>
                    )}
                    <span className="ml-auto inline-flex items-center gap-1 text-accent opacity-0 transition-opacity group-hover:opacity-100">
                      {project.status === "needs_review" ? "进入校对" : "打开"}
                      <ArrowUpRight size={10} />
                    </span>
                  </div>
                </div>
              </button>
            </Panel>
          ))}
        </div>
      ) : (
        <Panel className="overflow-hidden">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-line bg-panel-2/50 text-[10px] uppercase tracking-[0.08em] text-ink-3">
                <th className="px-4 py-2.5 font-medium">项目</th>
                <th className="px-3 py-2.5 font-medium">状态</th>
                <th className="px-3 py-2.5 font-medium">阶段</th>
                <th className="px-3 py-2.5 font-medium">音轨</th>
                <th className="px-3 py-2.5 font-medium">字幕 / 待校对</th>
                <th className="px-3 py-2.5 font-medium">进度</th>
                <th className="px-3 py-2.5 font-medium">更新</th>
                <th className="px-4 py-2.5 text-right font-medium">操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((project) => (
                <tr key={project.id} className="border-b border-line/60 text-[11.5px] last:border-0 hover:bg-panel-2">
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <div
                        className="flex size-8 shrink-0 items-center justify-center rounded-[7px] text-white/80"
                        style={{
                          backgroundImage: `linear-gradient(140deg, hsl(${project.thumbnailHue} 50% 32%), hsl(${project.thumbnailHue + 30} 45% 18%))`,
                        }}
                      >
                        <Captions size={13} />
                      </div>
                      <div className="min-w-0">
                        <div className="truncate font-medium text-ink">{project.title}</div>
                        <div className="max-w-[280px] truncate font-mono text-[9.5px] text-ink-3">
                          {project.videoPath}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2.5"><ProjectStatusBadge status={project.status} /></td>
                  <td className="px-3 py-2.5"><StageBadge stage={project.stage} /></td>
                  <td className="px-3 py-2.5 text-ink-2">{project.audioTracks.length}</td>
                  <td className="px-3 py-2.5">
                    <span className="tabular-nums text-ink-2">{project.cueCount}</span>
                    {project.reviewCount > 0 && (
                      <span className="ml-1.5 text-[10px] text-warn">/ {project.reviewCount}</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <Progress value={project.progress} className={cn("w-16", project.status === "failed" && "bg-bad/20")} tone={project.status === "failed" ? "bad" : "accent"} />
                      <span className="w-7 text-[10px] tabular-nums text-ink-3">{project.progress}%</span>
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-[10.5px] text-ink-3">{formatRelative(project.updatedAt)}</td>
                  <td className="px-4 py-2.5 text-right">
                    <Button size="xs" variant="secondary" onClick={() => openProject(project)}>
                      {project.status === "needs_review" ? "校对" : "打开"}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}

      <div className="flex items-center justify-between px-1 text-[10px] text-ink-3">
        <span>共 {filtered.length} 个项目 · 当前阶段：{pipelineStageLabels.review}</span>
        <span>提示：修改文字后只需重新对齐相关片段，不会重跑 ASR。</span>
      </div>

      <NewProjectModal open={modalOpen} onClose={closeModal} />
    </div>
  );
}
