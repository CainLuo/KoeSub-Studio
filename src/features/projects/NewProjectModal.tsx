import { useEffect, useMemo, useState } from "react";
import { AudioLines, FileSearch, FolderOpen, TriangleAlert } from "lucide-react";
import { useProjectStore } from "@/store/projectStore";
import { useAppStore } from "@/store/appStore";
import { canPickFiles, pickMediaFile } from "@/services/dialogService";
import { inspectMediaPath } from "@/services/mediaService";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { Badge } from "@/components/ui/Badge";

/** Paths come from the OS dialog, so both separators must be handled. */
function inferTitleFromPath(path: string): string {
  const filename = path.split(/[\\/]/).pop() ?? path;
  return filename.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
}

export function NewProjectModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const addProject = useProjectStore((state) => state.addProject);
  const pushToast = useAppStore((state) => state.pushToast);
  const [videoPath, setVideoPath] = useState("");
  const [title, setTitle] = useState("");
  const [originalTitle, setOriginalTitle] = useState("");
  const [picking, setPicking] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [pathError, setPathError] = useState<string | null>(null);
  const desktopPicker = canPickFiles();

  useEffect(() => {
    if (!open) return;
    setVideoPath("");
    setTitle("");
    setOriginalTitle("");
    setPicking(false);
    setVerifying(false);
    setPathError(null);
  }, [open]);

  const canSubmit = useMemo(
    () => title.trim().length > 0 && videoPath.trim().length > 0,
    [title, videoPath],
  );

  const chooseFile = async () => {
    setPicking(true);
    try {
      const path = await pickMediaFile();
      if (!path) return;
      setVideoPath(path);
      setPathError(null);
    } catch (error) {
      pushToast({
        tone: "bad",
        title: "无法打开文件选择器",
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setPicking(false);
    }
  };

  /**
   * A project only stores a reference, so the pick must still point at a file
   * when it is submitted. The WebView cannot stat paths, hence the round trip.
   */
  const submit = async () => {
    if (!canSubmit || verifying) return;
    setVerifying(true);
    setPathError(null);
    try {
      const info = await inspectMediaPath(videoPath.trim());
      if (!info.exists) {
        setPathError("这个路径上没有文件，可能已被移动、重命名或删除，请重新选择。");
        return;
      }
      if (!info.isFile) {
        setPathError("选中的是目录而不是文件，请选择具体的视频或音频文件。");
        return;
      }

      addProject({
        title: title.trim(),
        originalTitle: originalTitle.trim() || title.trim(),
        videoPath: videoPath.trim(),
      });
      pushToast({
        tone: "good",
        title: "项目已创建",
        description: `${title.trim()} · 音轨检测与流水线将在 Phase 5 接入，当前项目没有音轨与字幕数据。`,
      });
      onClose();
    } catch (error) {
      setPathError(error instanceof Error ? error.message : String(error));
    } finally {
      setVerifying(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="新建字幕项目"
      description="导入视频或音频，选择用于识别的日语音轨。音频提取与 VAD 将在后续 Phase 接入。"
      width="max-w-2xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>取消</Button>
          <Button
            variant="primary"
            onClick={() => void submit()}
            disabled={!canSubmit || verifying}
          >
            {verifying ? "校验中…" : "创建项目"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field
          label="媒体文件"
          htmlFor="video-path"
          hint={
            desktopPicker
              ? "通过系统文件选择器选取，只保存路径引用，不复制视频；创建前会校验文件是否存在。FFprobe 音轨检测将在 Phase 5 实现。"
              : "浏览器预览没有系统文件选择器；请在桌面应用（npm run tauri:dev）中新建项目。"
          }
        >
          <div className="flex gap-2">
            <Input
              id="video-path"
              value={videoPath}
              readOnly
              placeholder="尚未选择文件"
              className="font-mono text-[11.5px]"
            />
            <Button
              variant="secondary"
              icon={<FolderOpen size={12} />}
              className="shrink-0"
              disabled={!desktopPicker || picking}
              onClick={() => void chooseFile()}
            >
              {picking ? "选择中…" : "选择文件"}
            </Button>
          </div>
          {pathError && (
            <p className="flex items-start gap-1 text-[10.5px] leading-relaxed text-bad">
              <TriangleAlert size={11} className="mt-px shrink-0" />
              <span>{pathError}</span>
            </p>
          )}
        </Field>

        <div className="rounded-[9px] border border-line bg-panel-2/60">
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <div className="flex items-center gap-2 text-[11px] font-medium text-ink-2">
              <AudioLines size={13} className="text-ink-3" />
              音轨检测
            </div>
            <Badge tone="neutral">NOT_IMPLEMENTED</Badge>
          </div>
          <div className="flex items-start gap-2 px-3 py-3 text-[11px] leading-relaxed text-ink-3">
            <FileSearch size={13} className="mt-px shrink-0" />
            FFprobe 音轨检测尚未实现（Phase 5）。项目创建后不会包含音轨信息，也不会复制任何示例数据。
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field
            label="项目名称"
            htmlFor="project-title"
            hint="用于工作台与项目列表显示。"
          >
            <Input
              id="project-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="例如：夜明けのオフィス · 第 4 话"
            />
          </Field>
          <Field label="原始标题（可选）" htmlFor="original-title">
            <Input
              id="original-title"
              value={originalTitle}
              onChange={(event) => setOriginalTitle(event.target.value)}
              placeholder="夜明けのオフィス 第4話"
            />
          </Field>
        </div>

        {videoPath && !title && (
          <button
            onClick={() => setTitle(inferTitleFromPath(videoPath))}
            className="text-[10.5px] text-accent hover:underline"
          >
            根据文件名自动填写项目名称
          </button>
        )}
      </div>
    </Modal>
  );
}
