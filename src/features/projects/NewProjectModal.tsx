import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { FolderOpen, TriangleAlert } from "lucide-react";
import { useProjectStore } from "@/store/projectStore";
import { useAppStore } from "@/store/appStore";
import { canPickFiles, pickMediaFile } from "@/services/dialogService";
import { inspectMediaPath } from "@/services/mediaService";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";

/** Paths come from the OS dialog, so both separators must be handled. */
function inferTitleFromPath(path: string): string {
  const filename = path.split(/[\\/]/).pop() ?? path;
  return filename.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
}

export function NewProjectModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const importProject = useProjectStore((state) => state.importProject);
  const pushToast = useAppStore((state) => state.pushToast);
  const [videoPath, setVideoPath] = useState("");
  const [title, setTitle] = useState("");
  const [picking, setPicking] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [pathError, setPathError] = useState<string | null>(null);
  const desktopPicker = canPickFiles();

  useEffect(() => {
    if (!open) return;
    setVideoPath("");
    setTitle("");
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
      if (!title) setTitle(inferTitleFromPath(path));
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

  /** A project stores a reference, so the path must still resolve when submitted. */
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

      const project = await importProject({
        title: title.trim(),
        originalTitle: title.trim(),
        videoPath: videoPath.trim(),
      });
      pushToast({
        tone: "good",
        title: "视频已导入",
        description: "下一步点击「开始识别」，提取日语人声并生成字幕。",
      });
      onClose();
      navigate(`/project/${project.id}`);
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
      title="导入视频"
      description="只保存文件路径，不复制视频；视频不会离开这台电脑。"
      width="max-w-xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>取消</Button>
          <Button variant="primary" onClick={() => void submit()} disabled={!canSubmit || verifying}>
            {verifying ? "校验中…" : "导入"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field
          label="视频或音频文件"
          htmlFor="video-path"
          hint={
            desktopPicker
              ? "支持 FFmpeg 能解码的常见容器；识别时会提取为 16 kHz 单声道音频。"
              : "浏览器预览没有系统文件选择器；请在桌面应用中导入。"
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

        <Field label="项目名称" htmlFor="project-title" hint="用于项目列表与导出文件名。">
          <Input
            id="project-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="例如：夜明けのオフィス 第4話"
          />
        </Field>
      </div>
    </Modal>
  );
}
