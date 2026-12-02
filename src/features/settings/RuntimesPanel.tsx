import { Boxes, Download, RefreshCw, Trash2 } from "lucide-react";
import type { Tone } from "@/domain/labels";
import type { RuntimeComponent, RuntimeStatus } from "@/domain/types";
import { downloadSourceNotes } from "@/domain/downloadSource";
import { useAppStore } from "@/store/appStore";
import { formatBytes, formatDateTime } from "@/lib/format";
import { useRuntimeStore } from "@/store/runtimeStore";
import { MirrorRetryButton } from "@/components/domain/MirrorRetryButton";
import { Panel, PanelHeader } from "@/components/ui/Panel";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { SegmentedControl } from "@/components/ui/Tabs";
import { cn } from "@/lib/cn";

const statusMeta: Record<RuntimeStatus, { label: string; tone: Tone }> = {
  installed: { label: "已安装", tone: "good" },
  missing: { label: "文件缺失", tone: "bad" },
  not_installed: { label: "未安装", tone: "neutral" },
  unsupported: { label: "该平台未提供", tone: "warn" },
};

function stageLabel(stage: "downloading" | "verifying" | "installing" | undefined): string {
  if (stage === "verifying") return "正在校验 SHA-256…";
  if (stage === "installing") return "正在解压…";
  return "正在下载…";
}

function RuntimeRow({ component }: { component: RuntimeComponent }) {
  const installing = useRuntimeStore((state) => state.installing);
  const progress = useRuntimeStore((state) => state.progress);
  const error = useRuntimeStore((state) => state.componentErrors[component.id]);
  const mirrorOffered = useRuntimeStore((state) => state.mirrorFallbacks[component.id]);
  const install = useRuntimeStore((state) => state.install);
  const retryWithMirror = useRuntimeStore((state) => state.retryWithMirror);
  const cancel = useRuntimeStore((state) => state.cancel);
  const remove = useRuntimeStore((state) => state.remove);

  const busy = installing === component.id;
  const managed = component.managed;
  const meta = statusMeta[component.status];
  // A detected-only runtime (whisper-cli) is never "installed by the app".
  const statusLabel = managed
    ? meta.label
    : component.status === "installed"
      ? "已检测"
      : "未找到";
  const statusTone = managed
    ? meta.tone
    : component.status === "installed"
      ? "good"
      : "warn";
  const percent =
    busy && progress && progress.total > 0
      ? Math.min(100, Math.round((progress.downloaded / progress.total) * 100))
      : null;

  return (
    <div className="rounded-[8px] border border-line bg-panel-2/40 px-3 py-2.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12px] font-medium text-ink">{component.name}</span>
            <span className="font-mono text-[9.5px] text-ink-3">{component.version}</span>
            <Badge tone={statusTone} dot>
              {statusLabel}
            </Badge>
            <Badge tone="neutral">{component.license}</Badge>
            {!managed && <Badge tone="neutral">系统提供</Badge>}
          </div>
          <p className="mt-1 text-[10.5px] leading-relaxed text-ink-2">{component.summary}</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[9px] text-ink-3">
            {component.platform && <span>{component.platform}</span>}
            {component.backend && <span>{component.backend}</span>}
            {component.downloadBytes !== null && <span>下载 {formatBytes(component.downloadBytes)}</span>}
            {component.installedBytes !== null && <span>占用 {formatBytes(component.installedBytes)}</span>}
            {component.installedAt && <span>安装于 {formatDateTime(component.installedAt)}</span>}
            <a
              href={component.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="text-accent hover:underline"
            >
              上游发布页
            </a>
          </div>
          {component.installedPath && (
            <div className="mt-1 truncate font-mono text-[9px] text-ink-3" title={component.installedPath}>
              {component.installedPath}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {!managed ? (
            <Button size="sm" variant="secondary" disabled>
              系统提供
            </Button>
          ) : busy ? (
            <Button size="sm" variant="ghost" onClick={() => void cancel(component.id)}>
              取消
            </Button>
          ) : component.status === "installed" || component.status === "missing" ? (
            <>
              {component.status === "missing" && (
                <Button
                  size="sm"
                  variant="primary"
                  icon={<RefreshCw size={12} />}
                  disabled={Boolean(installing)}
                  onClick={() => void install(component.id)}
                >
                  重新安装
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                icon={<Trash2 size={12} />}
                disabled={Boolean(installing)}
                onClick={() => void remove(component.id)}
              >
                移除
              </Button>
            </>
          ) : component.status === "unsupported" ? (
            <Button size="sm" variant="secondary" disabled>
              无预编译包
            </Button>
          ) : (
            <Button
              size="sm"
              variant="primary"
              icon={<Download size={12} />}
              disabled={Boolean(installing)}
              onClick={() => void install(component.id)}
            >
              一键安装
            </Button>
          )}
        </div>
      </div>

      {busy && (
        <div className="mt-2">
          <div className="h-1 overflow-hidden rounded-full bg-panel-3">
            <div
              className={cn(
                "h-full rounded-full bg-accent transition-[width] duration-200",
                percent === null && "w-1/3 animate-pulse",
              )}
              style={percent === null ? undefined : { width: `${percent}%` }}
            />
          </div>
          <div className="mt-1 flex justify-between font-mono text-[9px] text-ink-3">
            <span>{stageLabel(progress?.stage)}</span>
            <span>{percent === null ? "" : `${percent}%`}</span>
          </div>
        </div>
      )}

      {!busy && component.platformNote && (
        <p className="mt-1.5 text-[9.5px] leading-relaxed text-ink-3">{component.platformNote}</p>
      )}
      {error && (
        <div className="mt-1.5 space-y-1.5">
          <p className="text-[9.5px] leading-relaxed text-bad">{error}</p>
          {mirrorOffered && !busy && (
            <div className="flex items-center gap-2">
              <span className="text-[9.5px] text-ink-3">官方源连不上？</span>
              <MirrorRetryButton onRetry={() => void retryWithMirror(component.id)} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * One-click install for the local runtimes. The list, the status and the sizes
 * all come from the backend: an installed entry means the binaries were found on
 * disk, not that a download was started.
 */
export function RuntimesPanel() {
  const components = useRuntimeStore((state) => state.components);
  const status = useRuntimeStore((state) => state.status);
  const error = useRuntimeStore((state) => state.error);
  const hydrate = useRuntimeStore((state) => state.hydrate);
  const settings = useAppStore((state) => state.settings);
  const updateSettings = useAppStore((state) => state.updateSettings);

  return (
    <Panel id="settings-runtime">
      <PanelHeader
        icon={<Boxes size={14} />}
        title="基础运行环境"
        description="模型之外的全部运行时：FFmpeg 由应用下载、校验并安装；whisper-cli 由系统提供，应用只检测路径与版本"
        actions={
          <Button
            size="xs"
            variant="ghost"
            icon={<RefreshCw size={11} />}
            disabled={status === "loading"}
            onClick={() => void hydrate()}
          >
            刷新
          </Button>
        }
      />
      <div className="space-y-2 px-4 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[7px] border border-line bg-panel-2/40 px-3 py-2">
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-ink-2">下载源</div>
            <div className="text-[9.5px] leading-relaxed text-ink-3">
              {downloadSourceNotes[settings.downloadSource]}
            </div>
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
        {status === "unavailable" && (
          <p className="rounded-[7px] border border-line bg-panel-2/50 px-3 py-2 text-[10.5px] leading-relaxed text-ink-2">
            {error}
          </p>
        )}
        {status === "failed" && (
          <p className="rounded-[7px] border border-bad/25 bg-bad/[0.05] px-3 py-2 text-[10.5px] leading-relaxed text-bad">
            {error}
          </p>
        )}
        {components.map((component) => (
          <RuntimeRow key={component.id} component={component} />
        ))}
        {status === "ready" && components.length === 0 && (
          <p className="text-[10.5px] text-ink-3">目录里没有可安装的运行时。</p>
        )}
        <p className="text-[9.5px] leading-relaxed text-ink-3">
          安装后的路径与校验值记录在本地数据库；「移除」只删除应用自己解压的目录，不会碰模型文件。
        </p>
      </div>
    </Panel>
  );
}
