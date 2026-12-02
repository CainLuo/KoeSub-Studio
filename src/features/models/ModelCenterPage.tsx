import { Download, Loader2, Trash2, TriangleAlert } from "lucide-react";
import type { ModelRecord, ModelVariant } from "@/domain/types";
import { formatBytes } from "@/lib/format";
import { canManageModelFiles } from "@/services/modelService";
import { useAppStore } from "@/store/appStore";
import { downloadKey, useModelStore } from "@/store/modelStore";
import { Panel, SectionHeading } from "@/components/ui/Panel";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Progress } from "@/components/ui/Progress";
import { MirrorRetryButton } from "@/components/domain/MirrorRetryButton";

function VariantRow({ model, variant }: { model: ModelRecord; variant: ModelVariant }) {
  const modelDirectory = useAppStore((state) => state.settings.modelDirectory);
  const downloadSource = useAppStore((state) => state.settings.downloadSource);
  const pushToast = useAppStore((state) => state.pushToast);
  const downloads = useModelStore((state) => state.downloads);
  const downloadVariant = useModelStore((state) => state.downloadVariant);
  const retryWithMirror = useModelStore((state) => state.downloadVariantViaMirror);
  const cancelDownload = useModelStore((state) => state.cancelVariantDownload);
  const uninstall = useModelStore((state) => state.uninstallVariant);

  const desktop = canManageModelFiles();
  const download = downloads[downloadKey(model.id, variant.id)];
  const busy = download?.state === "downloading" || download?.state === "verifying";
  const percent =
    download && download.total > 0
      ? Math.min(100, Math.round((download.downloaded / download.total) * 100))
      : 0;

  const notify = (title: string, error: unknown) =>
    pushToast({
      tone: "bad",
      title,
      description: error instanceof Error ? error.message : String(error),
    });

  return (
    <div className="rounded-[8px] border border-line bg-panel-2/40 px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-[11px] text-ink">{variant.fileName}</span>
        <Badge tone="neutral">{variant.quantization.toUpperCase()}</Badge>
        <span className="text-[10px] text-ink-3">{formatBytes(variant.sizeBytes)}</span>
        {variant.installed ? <Badge tone="good" dot>已安装</Badge> : <Badge tone="neutral">未安装</Badge>}
      </div>
      <p className="mt-1 text-[10px] text-ink-3">{variant.note}</p>
      {variant.sha256 === null && (
        <p className="mt-1 text-[9.5px] leading-relaxed text-warn">
          SHA-256 尚未实测，下载暂不可用；实测完成后会写入目录再开放。
        </p>
      )}

      {busy && download && (
        <div className="mt-2">
          <Progress value={percent} tone="accent" />
          <p className="mt-1 text-[9.5px] text-ink-3">
            {download.state === "verifying"
              ? "正在校验 SHA-256…"
              : `${percent}% · ${formatBytes(download.downloaded)} / ${formatBytes(download.total)}`}
          </p>
        </div>
      )}

      {!busy && download?.state === "failed" && (
        <p className="mt-2 text-[9.5px] text-bad">上次下载失败：{download.state}</p>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {busy ? (
          <Button size="xs" variant="ghost" onClick={() => void cancelDownload(model.id, variant.id)}>
            取消
          </Button>
        ) : variant.installed ? (
          <Button
            size="xs"
            variant="ghost"
            icon={<Trash2 size={10} />}
            disabled={!desktop}
            onClick={() => {
              void uninstall(model.id, variant.id, modelDirectory).catch((error) =>
                notify("删除失败", error),
              );
            }}
          >
            删除模型文件
          </Button>
        ) : (
          <Button
            size="xs"
            variant="subtle"
            icon={download?.state === "downloading" ? <Loader2 size={10} /> : <Download size={10} />}
            disabled={!desktop || variant.sha256 === null}
            title={
              !desktop
                ? "浏览器预览不下载模型"
                : variant.sha256 === null
                  ? "下载文件的 SHA-256 尚未实测，下载保持禁用"
                  : `下载到 ${modelDirectory}`
            }
            onClick={() => {
              void downloadVariant(model.id, variant.id, modelDirectory).catch((error) =>
                notify("下载失败", error),
              );
            }}
          >
            {download?.state === "failed" ? "重试下载" : download?.state === "cancelled" ? "继续下载" : "下载"}
          </Button>
        )}
        {download?.state === "failed" && downloadSource === "official" && (
          <MirrorRetryButton
            onRetry={() => {
              void retryWithMirror(model.id, variant.id, modelDirectory).catch((error) =>
                notify("镜像下载也失败了", error),
              );
            }}
          />
        )}
        <span className="ml-auto text-[9px] text-ink-3">保存到 {modelDirectory}</span>
      </div>
    </div>
  );
}

export function ModelCenterPage() {
  const models = useModelStore((state) => state.models);
  const storage = useModelStore((state) => state.storage);
  const storageError = useModelStore((state) => state.storageError);
  const hydration = useModelStore((state) => state.hydrate);

  return (
    <div className="space-y-4 animate-fade-up">
      <SectionHeading
        eyebrow="Models"
        title="本地模型"
        description="识别用 Whisper（whisper-cli），翻译用 Qwen3-4B（llama.cpp）。权重都留在本机，下载完成后按 SHA-256 校验并记录。"
      />

      {storage === "unavailable" && storageError && (
        <div className="rounded-[10px] border border-line bg-panel-2/50 px-3.5 py-2.5 text-[11px] leading-relaxed text-ink-2">
          {storageError}
        </div>
      )}
      {storage === "error" && storageError && (
        <div className="rounded-[10px] border border-bad/25 bg-bad/[0.05] px-3.5 py-2.5 text-[11px] leading-relaxed text-bad">
          {storageError}
        </div>
      )}

      {models.some((model) => model.variants.some((variant) => variant.sha256 === null)) && (
        <div className="flex items-start gap-2.5 rounded-[10px] border border-warn/25 bg-warn/[0.05] px-3.5 py-2.5">
          <TriangleAlert size={13} className="mt-0.5 shrink-0 text-warn" />
          <p className="text-[10.5px] leading-relaxed text-ink-2">
            尚未在本机实测 SHA-256 的变体保持禁用（下方有标注）；已实测的变体可以正常下载，
            不会用未核对的哈希放行。
          </p>
        </div>
      )}

      {(["asr", "translation", "separation"] as const).map((category) => {
        const group = models.filter((model) => model.category === category);
        if (group.length === 0) return null;
        return (
          <div key={category} className="space-y-3">
            <div className="flex items-center gap-2 pt-1">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-3">
                {category === "asr"
                  ? "识别模型 · Whisper"
                  : category === "translation"
                    ? "翻译模型 · Qwen / llama.cpp"
                    : "人声分离 · Demucs / ONNX"}
              </h2>
              <span className="text-[9.5px] text-ink-3">
                {category === "asr"
                  ? "产出日语原文"
                  : category === "translation"
                    ? "把日语原文翻译成简体中文"
                    : "识别前分离出人声轨"}
              </span>
            </div>
            {group.map((model) => (
        <Panel key={model.id}>
          <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-3.5">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-[13px] font-semibold text-ink">{model.name}</h3>
                <Badge tone="neutral">{model.version}</Badge>
                <Badge tone="neutral">{model.license}</Badge>
              </div>
              <p className="mt-1 max-w-2xl text-[10.5px] leading-relaxed text-ink-2">
                {model.description}
              </p>
              <a
                href={model.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-1 inline-block text-[9.5px] text-accent hover:underline"
              >
                上游模型仓库
              </a>
            </div>
            <Button size="xs" variant="ghost" onClick={() => void hydration()}>
              刷新状态
            </Button>
          </div>
          <div className="space-y-2 px-4 pb-4">
            {model.variants.map((variant) => (
              <VariantRow key={variant.id} model={model} variant={variant} />
            ))}
          </div>
        </Panel>
            ))}
          </div>
        );
      })}
    </div>
  );
}
