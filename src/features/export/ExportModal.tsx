import { useEffect, useMemo, useState } from "react";
import { CircleAlert, Download, FolderOpen, TriangleAlert } from "lucide-react";
import type { ExportFormat } from "@/domain/types";
import type { SrtVariant } from "@/domain/srt";
import { duplicateFileNames, planExportFiles, type ExportProject } from "@/domain/exportPlan";
import { canChooseSaveLocation, exportSubtitleBatch, planSubtitleExport, saveSubtitleFile } from "@/services/exportService";
import { canPickFiles, pickDirectory } from "@/services/dialogService";
import { useAppStore } from "@/store/appStore";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Field, Input, Select } from "@/components/ui/Field";
import { SegmentedControl, Switch } from "@/components/ui/Tabs";

const formats: Array<{ value: ExportFormat; label: string }> = [
  { value: "srt", label: "SRT 字幕" },
  { value: "ass", label: "ASS 字幕" },
  { value: "txt", label: "纯文本 TXT" },
];

const variants: Array<{ value: SrtVariant; label: string }> = [
  { value: "bilingual", label: "日中双语" },
  { value: "japanese", label: "仅日语" },
  { value: "chinese", label: "仅中文" },
];

export interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  /** One project from the project page, or every selected project from the list. */
  projects: ExportProject[];
}

/**
 * The one export dialog: format, language, encoding, batch directory, overwrite
 * confirmation and the optional report. Every number it shows comes from cues
 * that are already stored; nothing is generated on the fly.
 */
export function ExportModal({ open, onClose, projects }: ExportModalProps) {
  const settings = useAppStore((state) => state.settings);
  const pushToast = useAppStore((state) => state.pushToast);

  const [format, setFormat] = useState<ExportFormat>("srt");
  const [variant, setVariant] = useState<SrtVariant>("bilingual");
  const [lineEnding, setLineEnding] = useState(settings.exportLineEnding);
  const [bom, setBom] = useState(settings.srtBom);
  const [prefix, setPrefix] = useState(settings.exportFileNamePrefix);
  const [includeReport, setIncludeReport] = useState(false);
  const [mode, setMode] = useState<"single" | "directory">("single");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<string[] | null>(null);

  // The dialog opens from a project that may have different settings than the
  // last time it was opened, so it starts from the stored defaults again.
  useEffect(() => {
    if (!open) return;
    setLineEnding(settings.exportLineEnding);
    setBom(settings.srtBom);
    setPrefix(settings.exportFileNamePrefix);
    setError(null);
    setConflicts(null);
    setBusy(false);
    setMode("single");
  }, [open, settings.exportLineEnding, settings.srtBom, settings.exportFileNamePrefix]);

  const files = useMemo(
    () =>
      planExportFiles(projects, {
        format,
        variant,
        bom,
        lineEnding,
        prefix,
        includeReport,
      }),
    [projects, format, variant, bom, lineEnding, prefix, includeReport],
  );

  const duplicates = useMemo(() => duplicateFileNames(files), [files]);
  const cueCount = projects.reduce((total, project) => total + project.cues.length, 0);
  const isEmpty = projects.length === 0 || cueCount === 0;

  const exportEach = async () => {
    let written = 0;
    for (const [index, file] of files.entries()) {
      const result = await saveSubtitleFile(file.fileName, file.contents);
      if (result.mode === "cancelled") {
        pushToast({
          tone: "warn",
          title: "已取消导出",
          description: `已写入 ${written} 个文件，剩下 ${files.length - index} 个没有导出。`,
        });
        return;
      }
      written += 1;
    }
    pushToast({
      tone: "good",
      title: canChooseSaveLocation() ? "导出完成" : "已开始下载",
      description:
        files.length === 1
          ? files[0].fileName
          : `${files.length} 个文件${canChooseSaveLocation() ? "已保存" : "已下载"}。`,
    });
  };

  const exportIntoDirectory = async (overwrite: boolean) => {
    const directory = await pickDirectory("选择导出目录");
    if (!directory) {
      pushToast({ tone: "warn", title: "已取消导出", description: "没有选择目录。" });
      return;
    }
    const existing = await planSubtitleExport(directory, files);
    if (existing.length > 0 && !overwrite) {
      setConflicts(existing);
      return;
    }
    const result = await exportSubtitleBatch(directory, files, overwrite);
    setConflicts(null);
    if (result.mode === "download") {
      pushToast({
        tone: "good",
        title: "已开始下载",
        description: `浏览器预览没有目录选择，${files.length} 个文件已逐个下载。`,
      });
      return;
    }
    pushToast({
      tone: "good",
      title: "导出完成",
      description: `${result.written.length} 个文件已写入 ${result.directory}。`,
    });
  };

  const submit = async () => {
    setError(null);
    if (files.length === 0) {
      setError("没有可导出的字幕。");
      return;
    }
    if (duplicates.length > 0) {
      setError(`文件名重复：${duplicates.join("、")}。请修改前缀或先导出其中一个项目。`);
      return;
    }
    setBusy(true);
    try {
      if (mode === "directory" && canPickFiles()) {
        await exportIntoDirectory(conflicts !== null);
      } else {
        await exportEach();
      }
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
      title="导出字幕"
      description={
        projects.length > 1
          ? `${projects.length} 个项目 · ${cueCount} 条字幕`
          : projects[0]?.title
      }
      width="max-w-xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            取消
          </Button>
          <Button
            variant="primary"
            icon={mode === "directory" && canPickFiles() ? <FolderOpen size={12} /> : <Download size={12} />}
            loading={busy}
            disabled={isEmpty}
            onClick={() => void submit()}
          >
            {conflicts ? "覆盖并导出" : mode === "directory" && canPickFiles() ? "选择目录并导出" : "导出"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="格式" htmlFor="export-format">
            <Select
              id="export-format"
              value={format}
              onChange={(event) => setFormat(event.target.value as ExportFormat)}
              options={formats}
            />
          </Field>
          <Field
            label="语言"
            htmlFor="export-variant"
            hint={format === "txt" ? "纯文本固定导出日语原文。" : undefined}
          >
            <Select
              id="export-variant"
              value={variant}
              onChange={(event) => setVariant(event.target.value as SrtVariant)}
              disabled={format === "txt"}
              options={variants}
            />
          </Field>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="换行">
            <SegmentedControl
              value={lineEnding}
              onChange={setLineEnding}
              options={[
                { value: "lf", label: "LF" },
                { value: "crlf", label: "CRLF" },
              ]}
            />
          </Field>
          <div className="flex items-end justify-between gap-3">
            <div>
              <div className="text-[11.5px] font-medium text-ink-2">UTF-8 BOM</div>
              <div className="text-[9.5px] text-ink-3">旧播放器可能需要</div>
            </div>
            <Switch checked={bom} onChange={setBom} label="UTF-8 BOM" />
          </div>
        </div>

        <Field label="保存方式">
          <SegmentedControl
            value={mode}
            onChange={setMode}
            options={[
              { value: "single", label: "逐个另存" },
              { value: "directory", label: "同一目录" },
            ]}
          />
        </Field>

        {mode === "directory" && (
          <Field
            label="文件名前缀"
            htmlFor="export-prefix"
            hint={
              canChooseSaveLocation()
                ? "留空则用默认名；多个项目会各自带上项目名，避免互相覆盖。"
                : "浏览器预览没有目录选择，会逐个下载这些文件名。"
            }
          >
            <Input
              id="export-prefix"
              value={prefix}
              onChange={(event) => setPrefix(event.target.value)}
              placeholder="例如 EP01"
            />
          </Field>
        )}

        <div className="flex items-center justify-between rounded-[8px] border border-line bg-panel-2/50 px-3 py-2">
          <div>
            <div className="text-[11.5px] font-medium text-ink-2">附带导出报告</div>
            <div className="text-[9.5px] text-ink-3">条数、缺译文与时间轴问题，存为 report.txt</div>
          </div>
          <Switch checked={includeReport} onChange={setIncludeReport} label="导出报告" />
        </div>

        <div className="rounded-[8px] border border-line bg-panel-2/40 px-3 py-2">
          <div className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-ink-3">
            将写入 {files.length} 个文件
          </div>
          <ul className="mt-1.5 max-h-32 space-y-0.5 overflow-y-auto font-mono text-[10.5px] text-ink-2">
            {files.map((file) => (
              <li key={`${file.projectId}-${file.fileName}`} className="truncate">
                {file.fileName}
              </li>
            ))}
          </ul>
        </div>

        {conflicts && (
          <div className="flex items-start gap-1.5 rounded-[8px] border border-warn/25 bg-warn/[0.05] px-3 py-2 text-[10.5px] leading-relaxed text-warn">
            <TriangleAlert size={12} className="mt-px shrink-0" />
            <span>这些文件已存在，确认后才会覆盖：{conflicts.join("、")}</span>
          </div>
        )}
        {error && (
          <div className="flex items-start gap-1.5 rounded-[8px] border border-bad/25 bg-bad/[0.05] px-3 py-2 text-[10.5px] leading-relaxed text-bad">
            <CircleAlert size={12} className="mt-px shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {isEmpty && !error && (
          <p className="text-[10.5px] text-warn">这个项目还没有字幕，先识别再导出。</p>
        )}
      </div>
    </Modal>
  );
}
