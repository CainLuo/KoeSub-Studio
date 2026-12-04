import { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import type { Project } from "@/domain/types";
import { summarizeCues } from "@/domain/exportReport";
import { truncateMiddle } from "@/lib/format";
import { useAppStore } from "@/store/appStore";
import { useProjectStore } from "@/store/projectStore";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";

/**
 * Renames a project. The database keeps the title and the original title
 * separate, so renaming never loses what the file was called.
 */
export function RenameProjectModal({
  open,
  project,
  onClose,
}: {
  open: boolean;
  project: Project | null;
  onClose: () => void;
}) {
  const renameProject = useProjectStore((state) => state.renameProject);
  const pushToast = useAppStore((state) => state.pushToast);
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle(project?.title ?? "");
    setError(null);
    setBusy(false);
  }, [open, project]);

  const submit = async () => {
    if (!project) return;
    const trimmed = title.trim();
    if (!trimmed) {
      setError("项目名称不能为空。");
      return;
    }
    if (trimmed === project.title) {
      onClose();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await renameProject(project.id, trimmed);
      pushToast({ tone: "good", title: "已重命名", description: trimmed });
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="重命名项目"
      description="只改项目名称，视频路径、字幕与原始标题都不变。"
      width="max-w-md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            取消
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void submit()}>
            保存名称
          </Button>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
        className="space-y-2"
      >
        <Field label="项目名称" htmlFor="project-rename-title">
          <Input
            id="project-rename-title"
            autoFocus
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="例如 夜明けのオフィス 第4话"
          />
        </Field>
        {error && <p className="text-[10.5px] leading-relaxed text-bad">{error}</p>}
      </form>
    </Modal>
  );
}

/**
 * Deletes a project into the trash. The dialog names exactly what changes (the
 * project leaves the list) and what does not (the cues, their translations and
 * the video file on disk), because a restore must be predictable.
 */
export function DeleteProjectModal({
  open,
  project,
  onClose,
  onDeleted,
}: {
  open: boolean;
  project: Project | null;
  onClose: () => void;
  onDeleted?: (projectId: string) => void;
}) {
  const removeProject = useProjectStore((state) => state.removeProject);
  const cues = useProjectStore((state) => state.cues);
  const activeProjectId = useProjectStore((state) => state.activeProjectId);
  const pushToast = useAppStore((state) => state.pushToast);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setBusy(false);
  }, [open, project]);

  const cueCount =
    project && activeProjectId === project.id ? cues.length : (project?.cueCount ?? 0);
  const summary = project ? summarizeCues(activeProjectId === project.id ? cues : []) : null;

  const submit = async () => {
    if (!project) return;
    setBusy(true);
    setError(null);
    try {
      await removeProject(project.id);
      pushToast({ tone: "good", title: "已删除项目", description: project.title });
      onDeleted?.(project.id);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="删除项目"
      description="项目会移到回收站，之后可以恢复。"
      width="max-w-md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            取消
          </Button>
          <Button variant="danger" loading={busy} onClick={() => void submit()}>
            删除项目
          </Button>
        </>
      }
    >
      <div className="space-y-2 text-[11px] leading-relaxed text-ink-2">
        <p>
          将从项目列表移除「{project?.title ?? ""}」以及它的 {cueCount} 条字幕
          {summary && summary.withChinese > 0 ? `（其中 ${summary.withChinese} 条有中文翻译）` : ""}；
          这些字幕与译文会留在回收站，随时可以恢复。
        </p>
        <p className="text-ink-3">
          视频文件本身不会被删除或移动：{project?.videoPath ?? ""}
        </p>
        {error && <p className="text-[10.5px] text-bad">{error}</p>}
      </div>
    </Modal>
  );
}

/**
 * The trash. It lists exactly what the backend still holds (the project row and
 * its cues); restoring asks the backend again, so a list that went stale cannot
 * make the UI look like something was recovered when it was not.
 */
export function TrashModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const trash = useProjectStore((state) => state.trash);
  const trashError = useProjectStore((state) => state.trashError);
  const restoreProject = useProjectStore((state) => state.restoreProject);
  const pushToast = useAppStore((state) => state.pushToast);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setBusyId(null);
    setError(null);
  }, [open]);

  const restore = async (project: Project) => {
    setBusyId(project.id);
    setError(null);
    try {
      await restoreProject(project.id);
      pushToast({
        tone: "good",
        title: "已恢复项目",
        description: `${project.title} 与它的 ${project.cueCount} 条字幕已回到列表。`,
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="回收站"
      description="删除的项目在这里；恢复后字幕、译文与校对状态原样回来。"
      width="max-w-lg"
      footer={
        <Button variant="ghost" onClick={onClose}>
          关闭
        </Button>
      }
    >
      {trashError ? (
        // A read that failed must not look like an empty trash.
        <p className="text-[11px] leading-relaxed text-bad">
          读取回收站失败：{trashError}
        </p>
      ) : trash.length === 0 ? (
        <p className="text-[11px] leading-relaxed text-ink-3">
          回收站是空的。删除项目后会先放进这里，视频文件始终不动。
        </p>
      ) : (
        <ul className="max-h-80 divide-y divide-line overflow-y-auto">
          {trash.map((project) => (
            <li key={project.id} className="flex items-center gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12px] font-medium text-ink">{project.title}</div>
                <div className="truncate font-mono text-[10px] text-ink-3" title={project.videoPath}>
                  {truncateMiddle(project.videoPath, 48)}
                </div>
                <div className="mt-0.5 text-[9.5px] text-ink-3">{project.cueCount} 条字幕</div>
              </div>
              <Button
                size="xs"
                variant="secondary"
                icon={<RotateCcw size={11} />}
                loading={busyId === project.id}
                disabled={busyId !== null}
                onClick={() => void restore(project)}
              >
                恢复
              </Button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="mt-2 text-[10.5px] leading-relaxed text-bad">{error}</p>}
    </Modal>
  );
}
