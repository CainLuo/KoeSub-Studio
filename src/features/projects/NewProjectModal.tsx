import { useEffect, useMemo, useState } from "react";
import { AudioLines, FileSearch, FolderOpen, Loader2 } from "lucide-react";
import type { AudioTrackInfo } from "@/domain/types";
import { mockProjects } from "@/data/mockData";
import { useProjectStore } from "@/store/projectStore";
import { useAppStore } from "@/store/appStore";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { Badge } from "@/components/ui/Badge";
import { cn } from "@/lib/cn";

function inferTitleFromPath(path: string): string {
  const filename = path.split("/").pop() ?? path;
  return filename.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
}

export function NewProjectModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const addProject = useProjectStore((state) => state.addProject);
  const pushToast = useAppStore((state) => state.pushToast);
  const [videoPath, setVideoPath] = useState("");
  const [title, setTitle] = useState("");
  const [originalTitle, setOriginalTitle] = useState("");
  const [detecting, setDetecting] = useState(false);
  const [tracks, setTracks] = useState<AudioTrackInfo[]>([]);
  const [selectedTrack, setSelectedTrack] = useState(0);

  useEffect(() => {
    if (!open) return;
    setVideoPath("");
    setTitle("");
    setOriginalTitle("");
    setTracks([]);
    setDetecting(false);
    setSelectedTrack(0);
  }, [open]);

  useEffect(() => {
    if (!videoPath.trim()) {
      setTracks([]);
      setDetecting(false);
      return;
    }
    setDetecting(true);
    const timer = setTimeout(() => {
      // Audio-track probing will be performed by FFprobe in Phase 5.
      const sample = mockProjects[0]?.audioTracks ?? [];
      setTracks(sample);
      setSelectedTrack(0);
      setDetecting(false);
    }, 850);
    return () => clearTimeout(timer);
  }, [videoPath]);

  const canSubmit = useMemo(
    () => title.trim().length > 0 && videoPath.trim().length > 0 && !detecting,
    [title, videoPath, detecting],
  );

  const submit = () => {
    if (!canSubmit) return;
    addProject({
      title: title.trim(),
      originalTitle: originalTitle.trim() || title.trim(),
      videoPath: videoPath.trim(),
    });
    pushToast({
      tone: "good",
      title: "项目已创建",
      description: `${title.trim()} · 音轨 ${selectedTrack + 1} · 流水线将在 Phase 5 接入真实处理。`,
    });
    onClose();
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
          <Button variant="primary" onClick={submit} disabled={!canSubmit}>
            创建项目
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field
          label="媒体文件"
          htmlFor="video-path"
          hint="Phase 1 不会读取真实文件；FFprobe 音轨检测将在 Phase 5 实现。"
        >
          <div className="flex gap-2">
            <Input
              id="video-path"
              value={videoPath}
              onChange={(event) => setVideoPath(event.target.value)}
              placeholder="/Users/…/video.mkv"
              className="font-mono text-[11.5px]"
            />
            <Button
              variant="secondary"
              icon={<FolderOpen size={12} />}
              className="shrink-0"
              onClick={() =>
                setVideoPath("/Users/cainluo/Movies/yoake_ep04.mkv")
              }
            >
              选择文件
            </Button>
          </div>
        </Field>

        <div className="rounded-[9px] border border-line bg-panel-2/60">
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <div className="flex items-center gap-2 text-[11px] font-medium text-ink-2">
              <AudioLines size={13} className="text-ink-3" />
              音轨检测
            </div>
            {detecting ? (
              <Badge tone="info"><Loader2 size={10} className="animate-spin" /> 检测中</Badge>
            ) : tracks.length > 0 ? (
              <Badge tone="warn">模拟结果</Badge>
            ) : (
              <span className="text-[10px] text-ink-3">等待媒体文件</span>
            )}
          </div>
          <div className="p-2">
            {detecting && (
              <div className="flex items-center gap-2 px-2 py-3 text-[11px] text-ink-3">
                <FileSearch size={13} />
                正在读取容器信息并检测音轨…
              </div>
            )}
            {!detecting && tracks.length === 0 && (
              <div className="px-2 py-3 text-[11px] text-ink-3">
                选择媒体文件后，这里会列出可用音轨。不会默认使用第一条音轨。
              </div>
            )}
            {!detecting && tracks.map((track) => (
              <button
                key={track.index}
                onClick={() => setSelectedTrack(track.index)}
                className={cn(
                  "flex w-full items-center gap-3 rounded-[7px] border px-2.5 py-2 text-left transition-colors",
                  selectedTrack === track.index
                    ? "border-accent/30 bg-accent/[0.06]"
                    : "border-transparent hover:bg-panel-3",
                )}
              >
                <span
                  className={cn(
                    "flex size-3.5 shrink-0 items-center justify-center rounded-full border",
                    selectedTrack === track.index ? "border-accent" : "border-line-strong",
                  )}
                >
                  {selectedTrack === track.index && <span className="size-1.5 rounded-full bg-accent" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-[11.5px] font-medium text-ink">
                    音轨 {track.index + 1}
                    <Badge tone={track.language.startsWith("日语") ? "accent" : "neutral"}>
                      {track.language}
                    </Badge>
                  </span>
                  <span className="mt-0.5 block text-[10px] text-ink-3">
                    {track.codec} · {track.channels} · {(track.sampleRate / 1000).toFixed(1)} kHz · 偏移 {track.offsetMs} ms
                  </span>
                </span>
              </button>
            ))}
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
            onClick={() => {
              const inferred = inferTitleFromPath(videoPath);
              setTitle(inferred);
            }}
            className="text-[10.5px] text-accent hover:underline"
          >
            根据文件名自动填写项目名称
          </button>
        )}
      </div>
    </Modal>
  );
}
