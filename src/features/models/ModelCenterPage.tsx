import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  CheckCircle2,
  Database,
  FolderOpen,
  HardDriveDownload,
  PackageSearch,
  Puzzle,
  Trash2,
} from "lucide-react";
import type { ModelCategory, ModelRecord, RuntimeBackend } from "@/domain/types";
import { installedBytes, modelById } from "@/data/modelCatalog";
import { downloadSourceNotes } from "@/domain/downloadSource";
import { formatBytes, truncateMiddle } from "@/lib/format";
import {
  modelCategoryLabels,
  modelCategoryOrder,
  modelCategoryShortLabels,
  runtimeLabels,
} from "@/domain/labels";
import { platformRuntimeAvailability } from "@/features/lab/labConfig";
import { useModelStore } from "@/store/modelStore";
import { useAppStore } from "@/store/appStore";
import { SectionHeading } from "@/components/ui/Panel";
import { Panel } from "@/components/ui/Panel";
import { Button } from "@/components/ui/Button";
import { SearchInput } from "@/components/ui/Field";
import { Badge } from "@/components/ui/Badge";
import { Modal } from "@/components/ui/Modal";
import { SegmentedControl, Switch, Tabs } from "@/components/ui/Tabs";
import { EmptyState } from "@/components/ui/EmptyState";
import { ModelCard } from "@/features/models/ModelCard";
import { ModelDetailModal } from "@/features/models/ModelDetailModal";
import { cn } from "@/lib/cn";

type CategoryFilter = "all" | ModelCategory;

// Only backends that are actually usable on this machine; the rest stay hidden
// until `get_hardware_profile` (Phase 2) verifies them.
const availableRuntimes = (Object.keys(platformRuntimeAvailability) as RuntimeBackend[]).filter(
  (backend) => platformRuntimeAvailability[backend].available,
);

export function ModelCenterPage() {
  const navigate = useNavigate();
  const models = useModelStore((state) => state.models);
  const uninstallVariant = useModelStore((state) => state.uninstallVariant);
  const storage = useModelStore((state) => state.storage);
  const storageError = useModelStore((state) => state.storageError);
  const settings = useAppStore((state) => state.settings);
  const updateSettings = useAppStore((state) => state.updateSettings);
  const pushToast = useAppStore((state) => state.pushToast);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [onlyInstalled, setOnlyInstalled] = useState(false);
  const [detailModelId, setDetailModelId] = useState<string | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  const counts = useMemo(() => {
    const result: Record<CategoryFilter, number> = {
      all: models.length,
      asr: 0,
      aligner: 0,
      vad: 0,
      llm: 0,
      translation: 0,
    };
    for (const model of models) result[model.category] += 1;
    return result;
  }, [models]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return models.filter((model) => {
      const matchesCategory = category === "all" || model.category === category;
      const isInstalled = model.variants.some((variant) => variant.installed);
      const matchesInstalled = !onlyInstalled || isInstalled;
      const matchesTerm =
        term.length === 0 ||
        model.name.toLowerCase().includes(term) ||
        model.family.toLowerCase().includes(term) ||
        model.description.toLowerCase().includes(term) ||
        model.languages.some((language) => language.toLowerCase().includes(term));
      return matchesCategory && matchesInstalled && matchesTerm;
    });
  }, [models, query, category, onlyInstalled]);

  const installedVariantCount = models.reduce(
    (sum, model) => sum + model.variants.filter((variant) => variant.installed).length,
    0,
  );
  const installedModelCount = models.filter((model) => model.variants.some((variant) => variant.installed)).length;
  const verifiedCount = models.reduce(
    (sum, model) =>
      sum +
      model.variants.filter(
        (variant) => variant.installed && variant.compatibility.startsWith("supported"),
      ).length,
    0,
  );
  const detailModel = detailModelId ? (modelById(detailModelId) ?? null) : null;
  const deleteTarget: ModelRecord | null = deleteTargetId
    ? models.find((model) => model.id === deleteTargetId) ?? null
    : null;

  const confirmDeleteAll = async () => {
    if (!deleteTarget) return;
    const installed = deleteTarget.variants.filter((variant) => variant.installed);
    setDeleteTargetId(null);
    try {
      for (const variant of installed) {
        await uninstallVariant(deleteTarget.id, variant.id, settings.modelDirectory);
      }
      pushToast({
        tone: "good",
        title: "模型文件已删除",
        description: `${deleteTarget.name} · 本地空间已释放。`,
      });
    } catch (error) {
      pushToast({
        tone: "bad",
        title: "删除失败",
        description: error instanceof Error ? error.message : String(error),
      });
    }
  };

  return (
    <div className="space-y-4 animate-fade-up">
      <SectionHeading
        eyebrow="Model Center"
        title="模型中心"
        description="模型权重独立于应用安装包，按需下载。兼容性只以当前设备的实际测试结果为准。"
        actions={
          <>
            <Button
              variant="secondary"
              icon={<FolderOpen size={13} />}
              onClick={() =>
                pushToast({
                  tone: "info",
                  title: "模型目录",
                  description: settings.modelDirectory,
                })
              }
            >
              模型目录
            </Button>
            <Button variant="primary" onClick={() => navigate("/lab")}>
              打开实验室
            </Button>
          </>
        }
      />

      <div
        className={cn(
          "flex items-center gap-2.5 rounded-[10px] border px-3.5 py-2.5",
          storage === "ready" ? "border-line bg-panel-2/50" : "border-warn/20 bg-warn/[0.045]",
        )}
      >
        {storage === "ready" ? (
          <CheckCircle2 size={14} className="shrink-0 text-good" />
        ) : (
          <Puzzle size={14} className="shrink-0 text-warn" />
        )}
        <p className="flex-1 text-[11px] leading-relaxed text-ink-2">
          {storage === "ready" ? (
            <>
              <span className="font-medium text-good">下载器已接入：</span>
              权重下载到 {settings.modelDirectory}，完成后按目录中的 SHA-256 校验再原子落盘；来源未核对的变体仍禁用下载。
            </>
          ) : (
            <>
              <span className="font-medium text-warn">
                {storage === "loading"
                  ? "正在读取模型文件…"
                  : storage === "unavailable"
                    ? "浏览器预览无法管理模型："
                    : "模型文件读取失败："}
              </span>
              {storageError ?? "模型安装状态来自本地数据库。"}
            </>
          )}
        </p>
        <div className="hidden items-center gap-2 text-[10px] text-ink-3 sm:flex">
          <Database size={11} />
          {truncateMiddle(settings.modelDirectory, 28)}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-line bg-panel-2/40 px-3.5 py-2">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-medium text-ink-2">下载源</span>
          <span className="text-[10px] text-ink-3">{downloadSourceNotes[settings.downloadSource]}</span>
        </div>
        <SegmentedControl
          options={[
            { value: "official", label: "官方源" },
            { value: "mirror", label: "国内镜像" },
          ]}
          value={settings.downloadSource}
          onChange={(next) => updateSettings({ downloadSource: next })}
        />
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Panel className="p-3.5">
          <div className="flex items-center gap-2 text-[10.5px] text-ink-3">
            <HardDriveDownload size={12} /> 已安装变体
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-[21px] font-semibold tabular-nums text-ink">{installedVariantCount}</span>
            <span className="text-[10px] text-ink-3">/ {models.reduce((sum, model) => sum + model.variants.length, 0)}</span>
          </div>
          <div className="mt-1 text-[10px] text-ink-3">覆盖 {installedModelCount} 个模型</div>
        </Panel>
        <Panel className="p-3.5">
          <div className="flex items-center gap-2 text-[10.5px] text-ink-3">
            <Database size={12} /> 本地模型占用
          </div>
          <div className="mt-1.5 text-[21px] font-semibold tabular-nums text-ink">
            {formatBytes(installedBytes(models))}
          </div>
          <div className="mt-1 text-[10px] text-ink-3">不包含推理运行时</div>
        </Panel>
        <Panel className="p-3.5">
          <div className="flex items-center gap-2 text-[10.5px] text-ink-3">
            <Puzzle size={12} /> 可用运行时
          </div>
          <div className="mt-1.5 flex flex-wrap gap-1">
            {availableRuntimes.map((backend) => (
              <Badge key={backend} tone="accent">{runtimeLabels[backend]}</Badge>
            ))}
          </div>
          <div className="mt-1 text-[10px] text-ink-3">仅列出已确认可用后端；设备检测尚未接入</div>
        </Panel>
        <Panel className="p-3.5">
          <div className="flex items-center gap-2 text-[10.5px] text-ink-3">
            <CheckCircle2 size={12} /> 已验证变体
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-[21px] font-semibold tabular-nums text-ink">{verifiedCount}</span>
            <span className="text-[10px] text-ink-3">个</span>
          </div>
          <div className="mt-1 text-[10px] text-ink-3">其余为未测试或实验状态</div>
        </Panel>
      </div>

      <Panel className="p-3">
        <div className="flex flex-wrap items-center gap-2 pb-3">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="搜索模型名称、家族、语言…"
            className="w-[320px]"
          />
          <label className="ml-auto flex cursor-pointer items-center gap-2 text-[11px] text-ink-2">
            <Switch checked={onlyInstalled} onChange={setOnlyInstalled} label="仅显示已安装" />
            仅显示已安装
          </label>
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              pushToast({
                tone: "info",
                title: "在线模型目录尚未实现",
                description: "当前目录来自应用内置的元数据；远程同步需要可核对的签名清单。",
              })
            }
          >
            检查更新
          </Button>
        </div>
        <Tabs
          items={[
            { id: "all", label: "全部", count: counts.all },
            ...modelCategoryOrder.map((id) => ({
              id,
              label: modelCategoryShortLabels[id],
              count: counts[id],
            })),
          ]}
          value={category}
          onChange={(id) => setCategory(id as CategoryFilter)}
        />
      </Panel>

      {filtered.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<PackageSearch size={18} />}
            title="没有符合条件的模型"
            description={
              category === "translation"
                ? "翻译模型分类暂时为空。本地 GGUF 模型会显示在 LLM 分类中。"
                : "尝试调整搜索关键词或关闭「仅显示已安装」。"
            }
            action={
              <Button
                variant="secondary"
                onClick={() => {
                  setQuery("");
                  setCategory("all");
                  setOnlyInstalled(false);
                }}
              >
                重置筛选
              </Button>
            }
          />
        </Panel>
      ) : (
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          {filtered.map((model) => (
            <ModelCard
              key={model.id}
              model={model}
              onOpenDetail={() => setDetailModelId(model.id)}
              onRequestDelete={() => setDeleteTargetId(model.id)}
            />
          ))}
        </div>
      )}

      <div className="flex items-center justify-between px-1 text-[10px] text-ink-3">
        <span>
          模型分类：{modelCategoryOrder.map((id) => modelCategoryLabels[id]).join(" · ")}
        </span>
        <span>删除模型不会删除其他模型共享的推理引擎。</span>
      </div>

      <ModelDetailModal
        model={detailModel}
        open={detailModelId !== null}
        onClose={() => setDetailModelId(null)}
      />

      <Modal
        open={deleteTargetId !== null}
        onClose={() => setDeleteTargetId(null)}
        title="删除模型文件"
        description="此操作只删除本地模型权重，不会删除共享推理引擎。"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteTargetId(null)}>取消</Button>
            <Button variant="danger" icon={<Trash2 size={12} />} onClick={() => void confirmDeleteAll()}>
              删除已安装文件
            </Button>
          </>
        }
      >
        <div className="rounded-[8px] border border-line bg-panel-2/60 p-3">
          <div className="text-[12px] font-medium text-ink">{deleteTarget?.name}</div>
          <div className="mt-1 text-[10.5px] text-ink-3">
            {deleteTarget?.variants.filter((variant) => variant.installed).map((variant) => variant.quantization.toUpperCase()).join(" · ") || "没有已安装的变体"}
          </div>
        </div>
        <p className="mt-3 text-[10.5px] leading-relaxed text-ink-3">
          已安装模型占用的空间会在删除后释放。正在引用该模型的项目不会被删除，但相关任务需要重新选择模型。
        </p>
      </Modal>
    </div>
  );
}
