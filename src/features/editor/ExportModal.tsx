import { useMemo, useState } from "react";
import { Download, FileText, TriangleAlert } from "lucide-react";
import type { SubtitleCue } from "@/domain/types";
import { analyzeSubtitleQuality } from "@/domain/quality";
import { buildSrt, srtFileNames, srtVariantLabels, type SrtVariant } from "@/domain/srt";
import { canChooseSaveLocation, saveSubtitleFile } from "@/services/exportService";
import { formatSrtTime } from "@/lib/format";
import { useAppStore } from "@/store/appStore";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Switch } from "@/components/ui/Tabs";
import { cn } from "@/lib/cn";

const variants: SrtVariant[] = ["bilingual", "japanese", "chinese"];

export function ExportModal({
  open,
  onClose,
  cues,
  projectTitle,
}: {
  open: boolean;
  onClose: () => void;
  cues: SubtitleCue[];
  projectTitle: string;
}) {
  const settings = useAppStore((state) => state.settings);
  const updateSettings = useAppStore((state) => state.updateSettings);
  const pushToast = useAppStore((state) => state.pushToast);
  const [selected, setSelected] = useState<Record<SrtVariant, boolean>>({
    bilingual: true,
    japanese: true,
    chinese: true,
  });
  const report = useMemo(() => analyzeSubtitleQuality(cues), [cues]);
  const emptyChinese = cues.filter((cue) => !cue.chinese.trim()).length;
  const previewCue = cues.find((cue) => cue.japanese.trim() && cue.chinese.trim()) ?? cues[0];
  const selectedCount = variants.filter((variant) => selected[variant]).length;

  const toggle = (variant: SrtVariant) =>
    setSelected((current) => ({ ...current, [variant]: !current[variant] }));

  const [exporting, setExporting] = useState(false);

  const handleExport = async () => {
    if (selectedCount === 0 || exporting) return;
    setExporting(true);
    let saved = 0;
    let cancelled = false;
    try {
      for (const variant of variants) {
        if (!selected[variant]) continue;
        const content = buildSrt(cues, variant, settings.srtBom);
        const result = await saveSubtitleFile(srtFileNames[variant], content);
        if (result.mode === "cancelled") {
          cancelled = true;
          break;
        }
        saved += 1;
      }
    } catch (error) {
      pushToast({
        tone: "bad",
        title: "导出失败",
        description: error instanceof Error ? error.message : String(error),
      });
      return;
    } finally {
      setExporting(false);
    }

    if (saved === 0) {
      pushToast({
        tone: "neutral",
        title: "已取消导出",
        description: "没有文件被写入；可以重新选择保存位置。",
      });
      return;
    }
    pushToast({
      tone: report.errorCount > 0 ? "warn" : "good",
      title: canChooseSaveLocation() ? `已保存 ${saved} 个 SRT 文件` : `已下载 ${saved} 个 SRT 文件`,
      description: cancelled
        ? `其余文件已取消。${report.errorCount > 0 ? `包含 ${report.errorCount} 个质量错误，请在播放器中复核。` : ""}`
        : report.errorCount > 0
          ? `包含 ${report.errorCount} 个质量错误，请在播放器中复核。`
          : "UTF-8 编码 · 日中字幕共用同一时间轴。",
    });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="导出字幕"
      description={`${projectTitle} · ${cues.length} 条字幕`}
      width="max-w-2xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>取消</Button>
          <Button
            variant="primary"
            icon={<Download size={13} />}
            disabled={selectedCount === 0 || exporting}
            onClick={() => void handleExport()}
          >
            {exporting ? "正在写入…" : `导出 ${selectedCount} 个文件`}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {variants.map((variant) => {
            const isSelected = selected[variant];
            const lineCount = cues.filter((cue) => {
              if (variant === "japanese") return cue.japanese.trim().length > 0;
              if (variant === "chinese") return cue.chinese.trim().length > 0;
              return cue.japanese.trim().length > 0 || cue.chinese.trim().length > 0;
            }).length;
            return (
              <button
                key={variant}
                onClick={() => toggle(variant)}
                className={cn(
                  "rounded-[8px] border px-3 py-2.5 text-left transition-colors",
                  isSelected
                    ? "border-accent/35 bg-accent/[0.06]"
                    : "border-line bg-panel-2/50 hover:border-line-strong",
                )}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={cn(
                      "flex size-3.5 items-center justify-center rounded-[4px] border text-[9px]",
                      isSelected ? "border-accent bg-accent text-white" : "border-line-strong",
                    )}
                  >
                    {isSelected && "✓"}
                  </span>
                  <FileText size={12} className="text-ink-3" />
                </div>
                <div className="mt-1.5 text-[11.5px] font-medium text-ink">{srtVariantLabels[variant]}</div>
                <div className="mt-0.5 font-mono text-[9px] text-ink-3">{srtFileNames[variant]}</div>
                <div className="mt-1 text-[9px] text-ink-3">{lineCount} 条</div>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-2 rounded-[8px] border border-line bg-panel-2/40 px-3 py-2.5">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[11px] font-medium text-ink-2">UTF-8 BOM</div>
              <div className="text-[9.5px] text-ink-3">部分旧播放器需要 BOM 才能正确识别日文。</div>
            </div>
            <Switch
              checked={settings.srtBom}
              onChange={(checked) => updateSettings({ srtBom: checked })}
              label="导出时写入 UTF-8 BOM"
            />
          </div>
          <div className="flex items-center justify-between border-t border-line/60 pt-2 text-[9.5px] text-ink-3">
            <span>日语在上 · 中文在下 · 共用同一时间轴</span>
            <span>Jellyfin / Plex 兼容</span>
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between text-[10px] font-medium uppercase tracking-[0.08em] text-ink-3">
            <span>导出预览</span>
            <span className="normal-case tracking-normal">第一段有效字幕</span>
          </div>
          <pre className="max-h-[130px] overflow-auto rounded-[8px] border border-line bg-[#08080c] px-3 py-2 font-mono text-[10px] leading-relaxed text-ink-2">
{previewCue
  ? `1\n${formatSrtTime(previewCue.startMs)} --> ${formatSrtTime(previewCue.endMs)}\n${previewCue.japanese}\n${previewCue.chinese}`
  : "（没有可导出的字幕）"}
          </pre>
        </div>

        {(report.errorCount > 0 || report.warningCount > 0 || emptyChinese > 0) && (
          <div className="rounded-[8px] border border-warn/20 bg-warn/[0.045] px-3 py-2.5">
            <div className="flex items-center gap-1.5 text-[10.5px] font-medium text-warn">
              <TriangleAlert size={12} />
              质量检查发现问题
            </div>
            <ul className="mt-1.5 space-y-0.5 text-[10px] leading-relaxed text-ink-2">
              {report.errorCount > 0 && <li>· {report.errorCount} 个时间轴 / 文本错误</li>}
              {report.warningCount > 0 && <li>· {report.warningCount} 个时长或阅读速度提示</li>}
              {emptyChinese > 0 && <li>· {emptyChinese} 条字幕缺少中文翻译</li>}
            </ul>
            <p className="mt-1.5 text-[9.5px] text-ink-3">
              仍可导出，但建议先返回编辑器修复。导出的字幕不会自动修改原文。
            </p>
          </div>
        )}

        <div className="flex items-center gap-2">
          <Badge tone="good">本地导出</Badge>
          <span className="text-[9.5px] text-ink-3">
            {canChooseSaveLocation()
              ? "保存位置由系统保存对话框选择，文件不会上传到任何服务器。"
              : "浏览器预览写入下载目录；桌面应用可选择保存位置。"}
          </span>
        </div>
      </div>
    </Modal>
  );
}
