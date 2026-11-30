import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Boxes,
  CheckCircle2,
  Cpu,
  Database,
  FolderOpen,
  Info,
  Languages,
  Monitor,
  Palette,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { reportedLogicalCores } from "@/services/systemService";
import { canPickFiles, pickDirectory } from "@/services/dialogService";
import { useSystemStore } from "@/store/systemStore";
import { installedBytes } from "@/data/modelCatalog";
import { formatBytes, formatDateTime } from "@/lib/format";
import { useAppStore } from "@/store/appStore";
import { useModelStore } from "@/store/modelStore";
import { SectionHeading, Panel, PanelHeader } from "@/components/ui/Panel";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Field, Input, Select } from "@/components/ui/Field";
import { SegmentedControl, Switch } from "@/components/ui/Tabs";
import { Modal } from "@/components/ui/Modal";
import { RuntimesPanel } from "@/features/settings/RuntimesPanel";
import { cn } from "@/lib/cn";

type SectionId = "appearance" | "storage" | "runtime" | "inference" | "llm" | "privacy" | "about";

const sections: Array<{ id: SectionId; label: string; icon: typeof Palette }> = [
  { id: "appearance", label: "外观", icon: Palette },
  { id: "storage", label: "存储", icon: Database },
  { id: "runtime", label: "基础运行环境", icon: Boxes },
  { id: "inference", label: "推理与内存", icon: Cpu },
  { id: "llm", label: "本地翻译模型", icon: Languages },
  { id: "privacy", label: "隐私与输出", icon: ShieldCheck },
  { id: "about", label: "关于", icon: Info },
];

export function SettingsPage() {
  const settings = useAppStore((state) => state.settings);
  const updateSettings = useAppStore((state) => state.updateSettings);
  const resetSettings = useAppStore((state) => state.resetSettings);
  const pushToast = useAppStore((state) => state.pushToast);
  const settingsError = useAppStore((state) => state.settingsError);
  const models = useModelStore((state) => state.models);
  const testRuns = useModelStore((state) => state.testRuns);
  const hardware = useSystemStore((state) => state.profile);
  const hardwareStatus = useSystemStore((state) => state.status);
  const detectHardware = useSystemStore((state) => state.detect);

  const [activeSection, setActiveSection] = useState<SectionId>("appearance");
  const [resetOpen, setResetOpen] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  const usedBytes = installedBytes(models);
  const translationModels = models.filter((model) => model.category === "llm");
  const selectedTranslationModel = translationModels.find(
    (model) => model.id === settings.translationModelId,
  );
  const selectedTranslationVariant = selectedTranslationModel?.variants.find(
    (variant) => variant.id === selectedTranslationModel.defaultVariantId,
  );
  const translationInstalled = selectedTranslationVariant?.installed ?? false;

  const goTo = (id: SectionId) => {
    setActiveSection(id);
    const element = document.getElementById(`settings-${id}`);
    element?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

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
        description="外观、存储、推理资源与本地翻译模型。低频参数集中在高级设置中，不干扰日常字幕工作流。"
        actions={<Badge tone="warn">本地优先</Badge>}
      />

      {settingsError && (
        <div className="flex items-start gap-2.5 rounded-[10px] border border-warn/25 bg-warn/[0.05] px-3.5 py-2.5">
          <Database size={13} className="mt-0.5 shrink-0 text-warn" />
          <p className="text-[11px] leading-relaxed text-ink-2">{settingsError}</p>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[210px_minmax(0,1fr)]">
        <Panel className="p-1.5 lg:sticky lg:top-4">
          {sections.map((section) => (
            <button
              key={section.id}
              onClick={() => goTo(section.id)}
              className={cn(
                "flex w-full items-center gap-2.5 rounded-[7px] px-2.5 py-2 text-left text-[11.5px] font-medium transition-colors",
                activeSection === section.id ? "bg-panel-3 text-ink" : "text-ink-2 hover:bg-panel-2 hover:text-ink",
              )}
            >
              <section.icon size={13} className={activeSection === section.id ? "text-accent" : "text-ink-3"} />
              {section.label}
            </button>
          ))}
          <div className="mt-1 border-t border-line px-2.5 pb-1.5 pt-2.5">
            <button
              onClick={() => setResetOpen(true)}
              className="flex items-center gap-1.5 text-[10px] text-ink-3 transition-colors hover:text-bad"
            >
              <RotateCcw size={11} />
              恢复默认设置
            </button>
          </div>
        </Panel>

        <div ref={contentRef} className="space-y-3">
          <Panel id="settings-appearance">
            <PanelHeader icon={<Palette size={14} />} title="外观" description="深色优先，适合长时间字幕校对" />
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
              <Field label="界面密度" hint="紧凑模式会减少列表与表格的行高。">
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

          <Panel id="settings-storage">
            <PanelHeader
              icon={<Database size={14} />}
              title="存储"
              description="模型与推理运行时分开管理"
              actions={<Badge tone="neutral">{formatBytes(usedBytes)} 已用</Badge>}
            />
            <div className="space-y-3 px-4 pb-4">
              <Field label="模型目录" hint="删除模型不会删除共享推理引擎。">
                <div className="flex gap-2">
                  <Input value={settings.modelDirectory} onChange={(event) => updateSettings({ modelDirectory: event.target.value })} className="font-mono text-[11px]" />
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
              <Field label="缓存目录">
                <Input value={settings.cacheDirectory} onChange={(event) => updateSettings({ cacheDirectory: event.target.value })} className="font-mono text-[11px]" />
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-[7px] border border-line bg-panel-2/50 px-2.5 py-2">
                  <div className="text-[9.5px] text-ink-3">模型占用</div>
                  <div className="mt-0.5 text-[13px] font-semibold tabular-nums text-ink">{formatBytes(usedBytes)}</div>
                </div>
                <div className="rounded-[7px] border border-line bg-panel-2/50 px-2.5 py-2">
                  <div className="text-[9.5px] text-ink-3">测试记录</div>
                  <div className="mt-0.5 text-[13px] font-semibold tabular-nums text-ink">{testRuns.length} 条</div>
                </div>
              </div>
              <div className="flex justify-end">
                <Button
                  size="xs"
                  variant="ghost"
                  icon={<Trash2 size={11} />}
                  onClick={() => pushToast({ tone: "neutral", title: "缓存清理将在 Phase 2 接入", description: "不会删除模型与项目数据。" })}
                >
                  清理临时缓存
                </Button>
              </div>
            </div>
          </Panel>

          <RuntimesPanel />

          <Panel id="settings-inference">
            <PanelHeader
              icon={<Cpu size={14} />}
              title="推理与内存"
              description="默认不同时加载多个大型模型"
            />
            <div className="grid grid-cols-1 gap-3 px-4 pb-4 sm:grid-cols-2">
              <Field
                label={`CPU 线程数 · ${settings.cpuThreads}`}
                hint={
                  hardware
                    ? `本机检测到 ${hardware.cpuCores} 个逻辑核心（get_hardware_profile）`
                    : `WebView 报告 ${reportedLogicalCores} 个逻辑核心；硬件尚未检测`
                }
              >
                <input
                  type="range"
                  min={1}
                  max={Math.max(hardware?.cpuCores ?? reportedLogicalCores, settings.cpuThreads)}
                  value={settings.cpuThreads}
                  onChange={(event) => updateSettings({ cpuThreads: Number(event.target.value) })}
                  className="w-full accent-[var(--accent-color)]"
                />
              </Field>
              <Field label="内存策略" hint="低内存模式会优先卸载暂时不用的模型。">
                <Select
                  value={settings.memoryPolicy}
                  onChange={(event) => updateSettings({ memoryPolicy: event.target.value as typeof settings.memoryPolicy })}
                  options={[
                    { value: "balanced", label: "平衡（推荐）" },
                    { value: "low", label: "低内存" },
                    { value: "aggressive", label: "高性能" },
                  ]}
                />
              </Field>
              <Field label="并发任务数">
                <Select
                  value={String(settings.concurrentJobs)}
                  onChange={(event) => updateSettings({ concurrentJobs: Number(event.target.value) })}
                  options={[
                    { value: "1", label: "1（推荐）" },
                    { value: "2", label: "2" },
                  ]}
                />
              </Field>
              <Field label="同时加载模型上限">
                <Select
                  value={String(settings.maxLoadedModels)}
                  onChange={(event) => updateSettings({ maxLoadedModels: Number(event.target.value) })}
                  options={[
                    { value: "1", label: "1 个模型" },
                    { value: "2", label: "2 个小型模型" },
                  ]}
                />
              </Field>
              <div className="sm:col-span-2 rounded-[7px] border border-line bg-panel-2/40 px-3 py-2 text-[10px] leading-relaxed text-ink-3">
                {hardware
                  ? `本机 ${hardware.memoryGb} GB 内存 · 平台加速能力：${
                      hardware.acceleration.length > 0 ? hardware.acceleration.join(" / ") : "平台未报告"
                    }。推理运行时尚未接入；建议识别与 4B 翻译模型分时加载。`
                  : hardwareStatus === "unavailable"
                    ? "浏览器预览无法读取系统信息；在桌面应用中会通过 get_hardware_profile 检测。建议识别与 4B 翻译模型分时加载。"
                    : "本机硬件尚未检测；可在工作台「当前设备」中重新检测。建议识别与 4B 翻译模型分时加载。"}
              </div>
            </div>
          </Panel>

          <Panel id="settings-llm">
            <PanelHeader
              icon={<Languages size={14} />}
              title="本地翻译模型"
              description="llama.cpp · GGUF · 模型与推理全部在本机"
              actions={
                <Badge tone="good" dot>
                  本机 llama.cpp · CPU
                </Badge>
              }
            />
            <div className="space-y-3 px-4 pb-4">
              <Field
                label="模型"
                htmlFor="translation-model"
                hint="应用负责下载与校验模型文件，不连接任何外部 LLM 服务。"
              >
                <Select
                  id="translation-model"
                  value={settings.translationModelId}
                  onChange={(event) => updateSettings({ translationModelId: event.target.value })}
                  options={
                    translationModels.length > 0
                      ? translationModels.map((model) => ({
                          value: model.id,
                          label: `${model.name} · ${model.version}`,
                        }))
                      : [{ value: "", label: "无可用模型" }]
                  }
                />
              </Field>
              {selectedTranslationModel ? (
                <div className="flex items-start justify-between gap-3 rounded-[7px] border border-line bg-panel-2/40 px-3 py-2.5">
                  <div className="min-w-0">
                    <div className="truncate text-[11px] font-medium text-ink-2">
                      {selectedTranslationModel.name} · {selectedTranslationModel.license}
                    </div>
                    <div className="mt-0.5 text-[10px] text-ink-3">
                      {translationInstalled
                        ? `已安装 · ${formatBytes(selectedTranslationVariant?.sizeBytes ?? 0)}`
                        : `未安装 · 需要下载 ${formatBytes(selectedTranslationVariant?.sizeBytes ?? 0)}`}
                    </div>
                  </div>
                  {!translationInstalled && (
                    <Link
                      to="/models"
                      className="shrink-0 text-[10px] font-medium text-accent transition-colors hover:text-accent-2"
                    >
                      前往模型中心下载
                    </Link>
                  )}
                </div>
              ) : null}
              <div className="grid grid-cols-2 gap-2">
                <Field label="上下文长度">
                  <Input
                    type="number"
                    min={1024}
                    step={1024}
                    value={settings.llmContextLength}
                    onChange={(event) => updateSettings({ llmContextLength: Number(event.target.value) || 1024 })}
                  />
                </Field>
                <Field label="超时（秒）">
                  <Input
                    type="number"
                    min={10}
                    value={settings.llmTimeoutSeconds}
                    onChange={(event) => updateSettings({ llmTimeoutSeconds: Number(event.target.value) || 10 })}
                  />
                </Field>
                <Field label={`温度 ${settings.llmTemperature.toFixed(1)}`} className="col-span-2">
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.1}
                    value={settings.llmTemperature}
                    onChange={(event) => updateSettings({ llmTemperature: Number(event.target.value) })}
                    className="w-full accent-[var(--accent-color)]"
                  />
                </Field>
              </div>
              <div className="rounded-[7px] border border-warn/20 bg-warn/[0.045] px-3 py-2 text-[10px] leading-relaxed text-ink-2">
                Phase 1 只保存参数。真实翻译需要应用内置的 llama.cpp 运行时；当前版本不会发起翻译请求，也不会把字幕发送到任何服务器。
              </div>
            </div>
          </Panel>

          <Panel id="settings-privacy">
            <PanelHeader
              icon={<ShieldCheck size={14} />}
              title="隐私与输出"
              description="音频、字幕与模型全部留在本机，不提供远程上传通道"
            />
            <div className="space-y-3 px-4 pb-4">
              <div className="rounded-[7px] border border-good/15 bg-good/[0.04] px-3 py-2.5 text-[10.5px] leading-relaxed text-ink-2">
                本应用不包含外部 LLM 连接、API Key 或云端上传功能。模型权重由应用下载到本地目录，识别、对齐与翻译均计划在本机执行。
              </div>
              <div className="flex items-center justify-between border-t border-line pt-3">
                <div>
                  <div className="text-[11.5px] font-medium text-ink-2">SRT 使用 UTF-8 BOM</div>
                  <div className="text-[10px] text-ink-3">默认关闭；旧播放器可能需要开启。</div>
                </div>
                <Switch checked={settings.srtBom} onChange={(srtBom) => updateSettings({ srtBom })} label="SRT BOM" />
              </div>
            </div>
          </Panel>

          <Panel id="settings-about">
            <PanelHeader icon={<Info size={14} />} title="关于" description="KoeSub Studio · UI Preview" />
            <div className="space-y-2 px-4 pb-4">
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[10.5px]">
                <span className="text-ink-3">版本</span><span className="text-right text-ink-2">0.1.0 (Phase 1)</span>
                <span className="text-ink-3">平台</span>
                <span className="text-right text-ink-2">
                  {hardware
                    ? `${[hardware.osName, hardware.osVersion].filter(Boolean).join(" ") || "未检测"} · ${hardware.cpuArchitecture}`
                    : "未检测"}
                </span>
                <span className="text-ink-3">硬件</span>
                <span className="text-right text-ink-2">
                  {hardware ? `${hardware.cpuModel ?? "CPU 未检测"} · ${hardware.memoryGb} GB` : "未检测"}
                </span>
                <span className="text-ink-3">检测时间</span>
                <span className="text-right text-ink-2">
                  {hardware ? formatDateTime(hardware.detectedAt) : "—"}
                </span>
                <span className="text-ink-3">推理状态</span>
                <span className="text-right text-good">Qwen3-4B · llama.cpp（CPU）</span>
              </div>
              <div className="flex items-center justify-between border-t border-line pt-2.5">
                <span className="text-[10px] text-ink-3">目标：macOS ARM64 · Windows x64 · Windows ARM64</span>
                <div className="flex items-center gap-2">
                  <Button
                    size="xs"
                    variant="ghost"
                    icon={<RefreshCw size={11} className={cn(hardwareStatus === "detecting" && "animate-spin")} />}
                    disabled={hardwareStatus === "detecting"}
                    onClick={() => void detectHardware()}
                  >
                    重新检测硬件
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    icon={<Monitor size={11} />}
                    onClick={() => pushToast({ tone: "info", title: "自动更新将在 Phase 11 接入" })}
                  >
                    检查更新
                  </Button>
                </div>
              </div>
            </div>
          </Panel>
        </div>
      </div>

      <Modal
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        title="恢复默认设置？"
        description="这会重置外观、存储路径、推理参数与本地翻译模型选择。"
        footer={
          <>
            <Button variant="ghost" onClick={() => setResetOpen(false)}>取消</Button>
            <Button
              variant="danger"
              icon={<RotateCcw size={12} />}
              onClick={() => {
                resetSettings();
                setResetOpen(false);
                pushToast({ tone: "neutral", title: "设置已恢复默认", description: "模型文件与项目数据不受影响。" });
              }}
            >
              恢复默认
            </Button>
          </>
        }
      >
        <div className="flex items-start gap-2 rounded-[8px] border border-line bg-panel-2/50 px-3 py-2.5 text-[10.5px] leading-relaxed text-ink-2">
          <CheckCircle2 size={13} className="mt-px shrink-0 text-ink-3" />
          模型文件、测试记录和字幕项目不会被删除。
        </div>
      </Modal>
    </div>
  );
}
