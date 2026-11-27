import { Cpu, HardDrive, MemoryStick, MonitorCog, RefreshCw, Zap } from "lucide-react";
import { useAppStore } from "@/store/appStore";
import { useSystemStore } from "@/store/systemStore";
import { Button } from "@/components/ui/Button";
import { Panel, PanelHeader } from "@/components/ui/Panel";
import { Badge } from "@/components/ui/Badge";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/format";

const statusLabels = {
  idle: "未检测",
  detecting: "检测中",
  detected: "已检测",
  unavailable: "无法检测",
  failed: "检测失败",
} as const;

const statusTones = {
  idle: "neutral",
  detecting: "neutral",
  detected: "good",
  unavailable: "warn",
  failed: "bad",
} as const;

/**
 * Device panel driven by the real probe. Every value comes from
 * `get_hardware_profile`; when no profile exists the rows stay 「未检测」 and the
 * footer states why, instead of showing a plausible-looking machine.
 */
export function HardwarePanel() {
  const pushToast = useAppStore((state) => state.pushToast);
  const profile = useSystemStore((state) => state.profile);
  const status = useSystemStore((state) => state.status);
  const error = useSystemStore((state) => state.error);
  const detect = useSystemStore((state) => state.detect);

  const osLabel = profile
    ? [profile.osName, profile.osVersion].filter(Boolean).join(" ") || "未检测"
    : "未检测";

  const handleDetect = async () => {
    await detect();
    const result = useSystemStore.getState();
    if (result.status === "detected") {
      pushToast({
        tone: "good",
        title: "设备检测完成",
        description: "已读取本机操作系统、CPU、内存与 GPU。",
      });
    } else if (result.error) {
      pushToast({ tone: "bad", title: "无法检测设备", description: result.error });
    }
  };

  return (
    <Panel className="flex flex-col">
      <PanelHeader
        icon={<MonitorCog size={14} />}
        title="当前设备"
        description="用于模型兼容性判定"
        actions={<Badge tone={statusTones[status]}>{statusLabels[status]}</Badge>}
      />
      <div className="flex-1 space-y-2 px-4 pb-3">
        <div className="rounded-[8px] border border-line bg-panel-2/60 p-2.5">
          <div className="flex items-center gap-2">
            <Cpu size={13} className="text-accent" />
            <span className="text-[12px] font-medium text-ink">
              {profile?.cpuModel ?? "CPU 未检测"}
            </span>
          </div>
          <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1 text-[10.5px]">
            <span className="text-ink-3">操作系统</span>
            <span className="text-right text-ink-2">{osLabel}</span>
            <span className="text-ink-3">架构</span>
            <span className="text-right font-mono text-ink-2">
              {profile?.cpuArchitecture ?? "未检测"}
            </span>
            <span className="text-ink-3">核心数</span>
            <span className="text-right text-ink-2">
              {profile ? `${profile.cpuCores} 核` : "未检测"}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between rounded-[8px] border border-line bg-panel-2/60 px-2.5 py-2">
          <span className="inline-flex items-center gap-2 text-[10.5px] text-ink-3">
            <MemoryStick size={12} /> 内存
          </span>
          <span className="text-[11px] font-medium tabular-nums text-ink">
            {profile ? `${profile.memoryGb} GB` : "未检测"}
          </span>
        </div>
        <div className="flex items-center justify-between rounded-[8px] border border-line bg-panel-2/60 px-2.5 py-2">
          <span className="inline-flex items-center gap-2 text-[10.5px] text-ink-3">
            <HardDrive size={12} /> GPU
          </span>
          <span className="truncate pl-3 text-right text-[11px] font-medium text-ink">
            {profile?.gpuModel ?? "未检测"}
          </span>
        </div>

        <div>
          <div className="mb-1.5 flex items-center gap-1.5 text-[10px] text-ink-3">
            <Zap size={11} /> 平台加速能力
          </div>
          <div className="flex flex-wrap gap-1">
            {profile && profile.acceleration.length > 0 ? (
              profile.acceleration.map((item) => (
                <Badge key={item} tone="accent">{item}</Badge>
              ))
            ) : (
              <span className="text-[10px] text-ink-3">
                {status === "detected" ? "平台未报告加速能力" : "未检测"}
              </span>
            )}
          </div>
          <p className="mt-1 text-[9.5px] leading-relaxed text-ink-3">
            加速能力来自操作系统报告；推理运行时尚未接入，实验室后端仍不可用。
          </p>
        </div>

        <p className="rounded-[8px] border border-line bg-panel-2/40 px-2.5 py-2 text-[10px] leading-relaxed text-ink-3">
          {status === "detected" && profile
            ? `检测于 ${formatDateTime(profile.detectedAt)} · 数据来自本机 sysinfo 与平台 API（get_hardware_profile）。`
            : status === "detecting"
              ? "正在读取系统信息…"
              : status === "unavailable" || status === "failed"
                ? (error ?? "检测不可用。")
                : "尚未检测本机硬件。"}
        </p>
      </div>
      <div className="flex items-center justify-between border-t border-line px-4 py-2">
        <span className="text-[9.5px] text-ink-3">get_hardware_profile · Phase 2</span>
        <Button
          size="xs"
          variant="ghost"
          icon={<RefreshCw size={11} className={cn(status === "detecting" && "animate-spin")} />}
          disabled={status === "detecting"}
          onClick={handleDetect}
        >
          重新检测
        </Button>
      </div>
    </Panel>
  );
}
