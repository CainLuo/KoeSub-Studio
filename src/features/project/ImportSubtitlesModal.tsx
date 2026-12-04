import { useEffect, useMemo, useState } from "react";
import { CircleAlert, FileUp, FolderOpen, TriangleAlert } from "lucide-react";
import {
  importSubtitleFile,
  type SubtitleImportLanguage,
} from "@/domain/importSubtitles";
import { formatSrtTime } from "@/lib/format";
import { canPickFiles, pickSubtitleFile } from "@/services/dialogService";
import { readSubtitleFile } from "@/services/projectService";
import { useAppStore } from "@/store/appStore";
import { useProjectStore } from "@/store/projectStore";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Field, Input, Select } from "@/components/ui/Field";

const languages: Array<{ value: SubtitleImportLanguage; label: string }> = [
  { value: "japanese", label: "仅日语原文" },
  { value: "bilingual", label: "日中双语（第一行日文，其余中文）" },
  { value: "chinese", label: "仅中文译文" },
];

/**
 * Brings an already existing subtitle file back into a project: a file exported
 * before the project was deleted, or one produced elsewhere. Timings and text
 * come from the file; the language split is the user's explicit choice because
 * an SRT line carries no marker saying which side it is.
 */
export function ImportSubtitlesModal({
  open,
  onClose,
  projectId,
  existingCount,
}: {
  open: boolean;
  onClose: () => void;
  projectId: string;
  existingCount: number;
}) {
  const importSubtitleCues = useProjectStore((state) => state.importSubtitleCues);
  const pushToast = useAppStore((state) => state.pushToast);
  const [path, setPath] = useState("");
  const [contents, setContents] = useState("");
  const [language, setLanguage] = useState<SubtitleImportLanguage>("bilingual");
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const desktopPicker = canPickFiles();

  useEffect(() => {
    if (!open) return;
    setPath("");
    setContents("");
    setLanguage("bilingual");
    setPicking(false);
    setBusy(false);
    setError(null);
  }, [open]);

  // The picker returns a full path; the parser only needs its extension.
  const parsed = useMemo(
    () => (contents ? importSubtitleFile(path, contents, language) : null),
    [path, contents, language],
  );

  const warnings = useMemo(() => {
    if (!parsed?.ok) return [];
    const messages: string[] = [];
    if (parsed.skipped > 0) {
      messages.push(`有 ${parsed.skipped} 个块的时间码或文本读不出来，已跳过。`);
    }
    if (parsed.chineseMissing > 0) {
      messages.push(`有 ${parsed.chineseMissing} 条双语字幕只有一行，中文留空。`);
    }
    return messages;
  }, [parsed]);

  const chooseFile = async () => {
    setPicking(true);
    setError(null);
    try {
      const picked = await pickSubtitleFile();
      if (!picked) return;
      const file = await readSubtitleFile(picked);
      setPath(file.path);
      setContents(file.contents);
    } catch (reason) {
      // A file that could not be read must not leave a stale preview behind.
      setPath("");
      setContents("");
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setPicking(false);
    }
  };

  const submit = async () => {
    if (!parsed?.ok || busy) return;
    setBusy(true);
    setError(null);
    try {
      const count = await importSubtitleCues(projectId, parsed.cues);
      pushToast({
        tone: "good",
        title: "字幕已导入",
        description: `${count} 条字幕已写入数据库并标为待校对。`,
      });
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
      title="导入字幕"
      description="从已有的 SRT / ASS 文件恢复字幕；时间轴与文本原样读入，不做补齐。"
      width="max-w-xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            取消
          </Button>
          <Button
            variant="primary"
            icon={<FileUp size={12} />}
            loading={busy}
            disabled={!parsed?.ok}
            onClick={() => void submit()}
          >
            {parsed?.ok ? `导入 ${parsed.cues.length} 条` : "导入"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field
          label="字幕文件"
          htmlFor="import-subtitle-path"
          hint={
            desktopPicker
              ? "支持 UTF-8 的 .srt、.ass、.ssa；UTF-16 与 GBK 需要先另存为 UTF-8。"
              : "浏览器预览没有系统文件选择器；请在桌面应用中导入字幕。"
          }
        >
          <div className="flex gap-2">
            <Input
              id="import-subtitle-path"
              value={path}
              readOnly
              placeholder="尚未选择字幕文件"
              className="font-mono text-[11.5px]"
            />
            <Button
              variant="secondary"
              icon={<FolderOpen size={12} />}
              className="shrink-0"
              disabled={!desktopPicker || picking}
              onClick={() => void chooseFile()}
            >
              {picking ? "读取中…" : "选择文件"}
            </Button>
          </div>
        </Field>

        <Field
          label="字幕内容"
          htmlFor="import-subtitle-language"
          hint="本应用导出的双语字幕是「第一行日文，第二行中文」，选双语即可直接对回两边。"
        >
          <Select
            id="import-subtitle-language"
            value={language}
            onChange={(event) => setLanguage(event.target.value as SubtitleImportLanguage)}
            options={languages}
          />
        </Field>

        {parsed && !parsed.ok && (
          <div className="flex items-start gap-1.5 rounded-[8px] border border-bad/25 bg-bad/[0.05] px-3 py-2 text-[10.5px] leading-relaxed text-bad">
            <CircleAlert size={12} className="mt-px shrink-0" />
            <span>{parsed.reason}</span>
          </div>
        )}

        {parsed?.ok && (
          <>
            <div className="rounded-[8px] border border-line bg-panel-2/40 px-3 py-2">
              <div className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-ink-3">
                {parsed.format === "srt" ? "SRT" : "ASS"} · 已读入 {parsed.cues.length} 条字幕
              </div>
              <ul className="mt-1.5 max-h-32 space-y-1 overflow-y-auto text-[10.5px] leading-relaxed text-ink-2">
                {parsed.cues.slice(0, 4).map((cue, index) => (
                  <li key={`${cue.startMs}-${index}`} className="truncate">
                    <span className="font-mono text-[9.5px] text-ink-3">
                      {formatSrtTime(cue.startMs)} → {formatSrtTime(cue.endMs)}
                    </span>{" "}
                    {cue.japanese || cue.chinese}
                    {cue.japanese && cue.chinese ? ` / ${cue.chinese}` : ""}
                  </li>
                ))}
              </ul>
              {parsed.cues.length > 4 && (
                <p className="mt-1 text-[9.5px] text-ink-3">还有 {parsed.cues.length - 4} 条没有列出。</p>
              )}
            </div>

            {warnings.length > 0 && (
              <div className="flex items-start gap-1.5 rounded-[8px] border border-warn/25 bg-warn/[0.05] px-3 py-2 text-[10.5px] leading-relaxed text-warn">
                <TriangleAlert size={12} className="mt-px shrink-0" />
                <span>{warnings.join(" ")}</span>
              </div>
            )}
          </>
        )}

        {existingCount > 0 && (
          <div className="flex items-start gap-1.5 rounded-[8px] border border-warn/25 bg-warn/[0.05] px-3 py-2 text-[10.5px] leading-relaxed text-warn">
            <TriangleAlert size={12} className="mt-px shrink-0" />
            <span>
              导入会替换这个项目现有的 {existingCount} 条字幕（含译文与校对状态）。需要保留时先导出。
            </span>
          </div>
        )}

        <p className="text-[10px] leading-relaxed text-ink-3">
          导入的字幕一律标为「待校对」：字幕文件不携带原来的确认状态，应用不会替你判断。
        </p>

        {error && (
          <div className="flex items-start gap-1.5 rounded-[8px] border border-bad/25 bg-bad/[0.05] px-3 py-2 text-[10.5px] leading-relaxed text-bad">
            <CircleAlert size={12} className="mt-px shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>
    </Modal>
  );
}
