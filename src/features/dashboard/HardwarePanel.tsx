import { Cpu, HardDrive, MemoryStick, MonitorCog, RefreshCw, Zap } from "lucide-react";
import { useAppStore } from "@/store/appStore";
import { CompatibilityBadge } from "@/components/domain/StatusBadges";
import { Button } from "@/components/ui/Button";
import { Panel, PanelHeader } from "@/components/ui/Panel";
import { Badge } from "@/components/ui/Badge";
import type { HardwareProfile } from "@/domain/types";

export function HardwarePanel({ hardware }: { hardware: HardwareProfile }) {
  const pushToast = useAppStore((state) => state.pushToast);

  return (
    <Panel className="flex flex-col">
      <PanelHeader
        icon={<MonitorCog size={14} />}
        title="当前设备"
        description="用于模型兼容性判定"
        actions={<Badge tone="warn">模拟检测</Badge>}
      />
      <div className="flex-1 space-y-2 px-4 pb-3">
        <div className="rounded-[8px] border border-line bg-panel-2/60 p-2.5">
          <div className="flex items-center gap-2">
            <Cpu size={13} className="text-accent" />
            <span className="text-[12px] font-medium text-ink">{hardware.cpuModel}</span>
          </div>
          <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1 text-[10.5px]">
            <span className="text-ink-3">操作系统</span>
            <span className="text-right text-ink-2">{hardware.osName} {hardware.osVersion}</span>
            <span className="text-ink-3">架构</span>
            <span className="text-right font-mono text-ink-2">{hardware.cpuArchitecture}</span>
            <span className="text-ink-3">核心数</span>
            <span className="text-right text-ink-2">{hardware.cpuCores} 核</span>
          </div>
        </div>

        <div className="flex items-center justify-between rounded-[8px] border border-line bg-panel-2/60 px-2.5 py-2">
          <span className="inline-flex items-center gap-2 text-[10.5px] text-ink-3">
            <MemoryStick size={12} /> 统一内存
          </span>
          <span className="text-[11px] font-medium tabular-nums text-ink">{hardware.memoryGb} GB</span>
        </div>
        <div className="flex items-center justify-between rounded-[8px] border border-line bg-panel-2/60 px-2.5 py-2">
          <span className="inline-flex items-center gap-2 text-[10.5px] text-ink-3">
            <HardDrive size={12} /> GPU
          </span>
          <span className="truncate pl-3 text-right text-[11px] font-medium text-ink">{hardware.gpuModel}</span>
        </div>

        <div>
          <div className="mb-1.5 flex items-center gap-1.5 text-[10px] text-ink-3">
            <Zap size={11} /> 可用加速后端
          </div>
          <div className="flex flex-wrap gap-1">
            {hardware.acceleration.map((item) => (
              <Badge key={item} tone="accent">{item}</Badge>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between rounded-[8px] border border-good/15 bg-good/[0.05] px-2.5 py-1.5">
          <span className="text-[10px] text-ink-2">Kotoba Whisper · Metal</span>
          <CompatibilityBadge status="supported_accelerated" />
        </div>
      </div>
      <div className="flex items-center justify-between border-t border-line px-4 py-2">
        <span className="text-[9.5px] text-ink-3">真实硬件检测将在 Phase 2 接入</span>
        <Button
          size="xs"
          variant="ghost"
          icon={<RefreshCw size={11} />}
          onClick={() =>
            pushToast({
              tone: "info",
              title: "硬件检测尚未接入",
              description: "Phase 2 将通过 Rust 后端读取 CPU、GPU 与内存信息。",
            })
          }
        >
          重新检测
        </Button>
      </div>
    </Panel>
  );
}
