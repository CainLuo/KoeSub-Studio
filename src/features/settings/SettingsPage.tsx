import { useCallback, useEffect, useState } from "react";
import {
  Cpu,
  Database,
  FolderOpen,
  Info,
  Mic,
  Palette,
  RefreshCw,
  Settings2,
  TriangleAlert,
} from "lucide-react";
import type { AsrEngineStatus } from "@/domain/types";
import { canTranscribe, getAsrEngineStatus } from "@/services/asrService";
import { canPickFiles, pickDirectory } from "@/services/dialogService";
import { useAppStore } from "@/store/appStore";
import { useModelStore } from "@/store/modelStore";
import { installedBytes } from "@/data/modelCatalog";
import { formatBytes } from "@/lib/format";
import { Panel, PanelHeader, SectionHeading } from "@/components/ui/Panel";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Field, Input, Select } from "@/components/ui/Field";
import { SegmentedControl, Switch } from "@/components/ui/Tabs";
import { RuntimesPanel } from "@/features/settings/RuntimesPanel";
import { cn } from "@/lib/cn";

function AsrStatusPanel() {
  const [engine, setEngine] = useState<AsrEngineStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const refresh = useCallback(async () => {
    if (!canTranscribe()) {
      setError("浏览器预览无法检测本机识别环境；请在桌面应用中查看。");
      return;
    }
    setChecking(true);
    setError(null);
    try {
      setEngine(await getAsrEngineStatus());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <Panel>
      <PanelHeader
        icon={<Mic size={14} />}
        title="识别环境"
        description="whisper-cli、FFmpeg 与 Whisper 模型缺一不可"
        actions={
          <Button
            size="xs"
            variant="ghost"
            icon={<RefreshCw size={11} className={cn(checking && "animate-spin")} />}
            disabled={checking || !canTranscribe()}
            onClick={() => void refresh()}
          >
            重新检测
          </Button>
        }
      />
      <div className="space-y-2 px-4 pb-4">
        {error && <p className="text-[10.5px] leading-relaxed text-bad">{error}</p>}
        {engine && (
          <>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="rounded-[7px] border border-line bg-panel-2/50 px-3 py-2">
                <div className="text-[9.5px] text-ink-3">whisper-cli</div>
                <div className="mt-0.5 truncate font-mono text-[10.5px] text-ink" title={engine.binaryPath ?? ""}>
                  {engine.binaryPath ?? "未找到"}
                </div>
                <div className="mt-0.5 text-[9px] text-ink-3">{engine.version ?? "版本未知"}</div>
              </div>
              <div className="rounded-[7px] border border-line bg-panel-2/50 px-3 py-2">
                <div className="text-[9.5px] text-ink-3">Whisper 模型</div>
                <div className="mt-0.5 truncate font-mono text-[10.5px] text-ink" title={engine.model?.fileName ?? ""}>
                  {engine.model?.fileName ?? "未安装"}
                </div>
                <div className="mt-0.5 text-[9px] text-ink-3">
                  {engine.model ? formatBytes(engine.model.sizeBytes) : "到模型页下载"}
                </div>
              </div>
            </div>
            {engine.hint && (
              <p className="flex items-start gap-1.5 text-[10px] leading-relaxed text-warn">
                <TriangleAlert size={11} className="mt-px shrink-0" />
                <span>{engine.hint}</span>
              </p>
            )}
            {!engine.hint && (
              <p className="text-[10px] leading-relaxed text-good">识别链路就绪。</p>
            )}
          </>
        )}
      </div>
    </Panel>
  );
}

export function SettingsPage() {
  const settings = useAppStore((state) => state.settings);
  const updateSettings = useAppStore((state) => state.updateSettings);
  const pushToast = useAppStore((state) => state.pushToast);
  const settingsError = useAppStore((state) => state.settingsError);
  const models = useModelStore((state) => state.models);
  const usedBytes = installedBytes(models);
  const separationInstalled =
    models
      .find((model) => model.category === "separation")
      ?.variants.some((variant) => variant.installed) ?? false;
  // Only variants with a verified `model_files` row can be chosen: a model the
  // app has not downloaded cannot be named as the one to recognize with.
  const installedAsr = models.flatMap((model) =>
    model.category === "asr"
      ? model.variants
          .filter((variant) => variant.installed)
          .map((variant) => ({
            modelId: model.id,
            variantId: variant.id,
            fileName: variant.fileName,
          }))
      : [],
  );
  const chosenAsrMissing =
    settings.asrModelId !== null &&
    !installedAsr.some((model) => model.modelId === settings.asrModelId);

  const chooseModelDirectory = async () => {
    try {
      const directory = await pickDirectory("选择模型目录");
      if (directory) updateSettings({ modelDirectory: directory });
    } catch (error) {
      pushToast({
        tone: "bad",
        title: "无法打开目录选择器",
        description: error instanceof Error ? error.message : String(error),
      });
    }
  };

  return (
    <div className="space-y-4 animate-fade-up">
      <SectionHeading
        eyebrow="Settings"
        title="设置"
        description="只保留识别需要的选项：基础运行环境、模型目录、线程数与输出格式。"
        actions={<Badge tone="neutral">本地 · 无账号</Badge>}
      />

      {settingsError && (
        <div className="flex items-start gap-2.5 rounded-[10px] border border-warn/25 bg-warn/[0.05] px-3.5 py-2.5">
          <Database size={13} className="mt-0.5 shrink-0 text-warn" />
          <p className="text-[11px] leading-relaxed text-ink-2">{settingsError}</p>
        </div>
      )}

      <AsrStatusPanel />
      <RuntimesPanel />

      <Panel>
        <PanelHeader
          icon={<Database size={14} />}
          title="存储"
          description="模型权重与临时音频分开存放"
          actions={<Badge tone="neutral">{formatBytes(usedBytes)} 已用</Badge>}
        />
        <div className="space-y-3 px-4 pb-4">
          <Field label="模型目录" hint="下载的 GGML 权重保存在这里；识别时从这里读取。">
            <div className="flex gap-2">
              <Input
                value={settings.modelDirectory}
                onChange={(event) => updateSettings({ modelDirectory: event.target.value })}
                className="font-mono text-[11px]"
              />
              <Button
                variant="secondary"
                icon={<FolderOpen size={12} />}
                className="shrink-0"
                disabled={!canPickFiles()}
                onClick={() => void chooseModelDirectory()}
              >
                浏览
              </Button>
            </div>
          </Field>
          <p className="text-[9.5px] leading-relaxed text-ink-3">
            识别时抽取的 16 kHz 单声道音频写入系统临时目录，任务结束即删除；不复制原视频。
          </p>
        </div>
      </Panel>

      <Panel>
        <PanelHeader icon={<Cpu size={14} />} title="识别" description="线程数与识别前的人声处理" />
        <div className="space-y-3 px-4 pb-4">
          <Field
            label="识别模型"
            hint={
              chosenAsrMissing
                ? "设置里选的模型已经不在安装记录中，识别会回退到已安装的模型。"
                : "只列出已下载并校验过 SHA-256 的 Whisper 模型；默认用第一个已安装的。"
            }
          >
            <Select
              value={settings.asrModelId ?? ""}
              onChange={(event) =>
                updateSettings({ asrModelId: event.target.value || null })
              }
              options={[
                { value: "", label: "自动（已安装的第一个模型）" },
                ...installedAsr.map((model) => ({
                  value: model.modelId,
                  label: model.fileName,
                })),
              ]}
            />
          </Field>
          <Field
            label={`CPU 线程数 · ${settings.cpuThreads}`}
            hint="有 GPU 后端时识别、翻译与 AI 分离都在 GPU 上跑；这里限制回退到 CPU 时的线程数。"
          >
            <input
              type="range"
              min={1}
              max={16}
              value={settings.cpuThreads}
              onChange={(event) => updateSettings({ cpuThreads: Number(event.target.value) })}
              className="w-full accent-[var(--accent-color)]"
            />
          </Field>
          <div className="flex items-center justify-between border-t border-line pt-3">
            <div>
              <div className="text-[11.5px] font-medium text-ink-2">人声加强</div>
              <div className="text-[10px] leading-relaxed text-ink-3">
                提取对白、压制背景音乐与环境噪音；单声道视频只做降噪。默认开启，下次识别生效。
              </div>
            </div>
            <Switch
              checked={settings.vocalEnhancement}
              onChange={(vocalEnhancement) => updateSettings({ vocalEnhancement })}
              label="人声加强"
            />
          </div>
          <div className="flex items-center justify-between border-t border-line pt-3">
            <div className="min-w-0 pr-3">
              <div className="text-[11.5px] font-medium text-ink-2">AI 人声分离</div>
              <div className="text-[10px] leading-relaxed text-ink-3">
                用 Demucs 把背景音乐和乐器分离出去，只把 vocals 交给 whisper.cpp。需要 HTDemucs 模型（约 210 MB），比标准人声加强慢很多。
              </div>
              {settings.mlSeparation && !separationInstalled && (
                <div className="mt-1 flex items-start gap-1 text-[9.5px] leading-relaxed text-warn">
                  <TriangleAlert size={10} className="mt-px shrink-0" />
                  <span>尚未下载 HTDemucs，识别会失败；请先到模型页下载。</span>
                </div>
              )}
            </div>
            <Switch
              checked={settings.mlSeparation}
              onChange={(mlSeparation) => updateSettings({ mlSeparation })}
              label="AI 人声分离"
            />
          </div>
          <Field label="下载源" hint="镜像只改变传输路径，仍按同一 SHA-256 校验。">
            <Select
              value={settings.downloadSource}
              onChange={(event) =>
                updateSettings({ downloadSource: event.target.value as typeof settings.downloadSource })
              }
              options={[
                { value: "official", label: "官方源（GitHub / Hugging Face）" },
                { value: "mirror", label: "国内镜像" },
              ]}
            />
          </Field>
        </div>
      </Panel>

      <Panel>
        <PanelHeader icon={<Palette size={14} />} title="外观与输出" description="只影响界面与导出" />
        <div className="space-y-3 px-4 pb-4">
          <Field label="主题">
            <SegmentedControl
              value={settings.theme}
              onChange={(theme) => updateSettings({ theme })}
              options={[
                { value: "dark", label: "深色" },
                { value: "light", label: "浅色" },
              ]}
            />
          </Field>
          <Field label="界面密度">
            <SegmentedControl
              value={settings.density}
              onChange={(density) => updateSettings({ density })}
              options={[
                { value: "comfortable", label: "舒适" },
                { value: "compact", label: "紧凑" },
              ]}
            />
          </Field>
          <div className="flex items-center justify-between border-t border-line pt-3">
            <div>
              <div className="text-[11.5px] font-medium text-ink-2">SRT 使用 UTF-8 BOM</div>
              <div className="text-[10px] text-ink-3">默认关闭；旧播放器可能需要开启。</div>
            </div>
            <Switch checked={settings.srtBom} onChange={(srtBom) => updateSettings({ srtBom })} label="SRT BOM" />
          </div>
          <Field label="换行" hint="CRLF 用于少数会吃掉 LF 的老播放器；SRT、ASS 与 TXT 都按这里写。">
            <Select
              value={settings.exportLineEnding}
              onChange={(event) =>
                updateSettings({
                  exportLineEnding: event.target.value === "crlf" ? "crlf" : "lf",
                })
              }
              options={[
                { value: "lf", label: "LF（默认）" },
                { value: "crlf", label: "CRLF（Windows）" },
              ]}
            />
          </Field>
          <Field
            label="导出文件名前缀"
            hint="留空保留默认名；填写后拼成 EP01.japanese.srt，多个项目会再带上项目名。"
          >
            <Input
              value={settings.exportFileNamePrefix}
              onChange={(event) =>
                updateSettings({ exportFileNamePrefix: event.target.value })
              }
              placeholder="例如 EP01"
              className="font-mono text-[11px]"
            />
          </Field>
          <div className="flex items-center justify-between border-t border-line pt-3">
            <div>
              <div className="text-[11.5px] font-medium text-ink-2">减少动画</div>
              <div className="text-[10px] text-ink-3">关闭页面切换与进度条动画。</div>
            </div>
            <Switch
              checked={settings.reduceMotion}
              onChange={(reduceMotion) => updateSettings({ reduceMotion })}
              label="减少动画"
            />
          </div>
        </div>
      </Panel>

      <Panel>
        <PanelHeader icon={<Info size={14} />} title="关于" description="KoeSub Studio" />
        <div className="space-y-2 px-4 pb-4">
          <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[10.5px]">
            <span className="text-ink-3">版本</span>
            <span className="text-right text-ink-2">{__APP_VERSION__}</span>
            <span className="text-ink-3">识别</span>
            <span className="text-right text-ink-2">whisper.cpp · 日语</span>
            <span className="text-ink-3">翻译</span>
            <span className="text-right text-ink-2">llama.cpp · Qwen3-4B · 本地</span>
            <span className="text-ink-3">输出</span>
            <span className="text-right text-ink-2">SRT / ASS / TXT</span>
            <span className="text-ink-3">网络</span>
            <span className="text-right text-ink-2">仅下载模型与运行环境</span>
          </div>
          <p className="flex items-start gap-1.5 border-t border-line pt-2.5 text-[9.5px] leading-relaxed text-ink-3">
            <Settings2 size={11} className="mt-px shrink-0" />
            视频、音频与识别结果只保存在本机；应用不包含账号、翻译或云端上传。
          </p>
        </div>
      </Panel>
    </div>
  );
}
