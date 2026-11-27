import { Cpu, HardDrive, MemoryStick, MonitorCog, RefreshCw, Zap } from "lucide-react";
import { useAppStore } from "@/store/appStore";
import { Button } from "@/components/ui/Button";
import { Panel, PanelHeader } from "@/components/ui/Panel";
import { Badge } from "@/components/ui/Badge";
import type { HardwareProfile } from "@/domain/types";

/**
 * Nothing is probed until `get_hardware_profile` exists (Phase 2), so an absent
 * profile renders 「未检测」 rather than a plausible-looking machine.
 */
export function HardwarePanel({ hardware }: { hardware: HardwareProfile | null }) {
  const pushToast = useAppStore((state) => state.pushToast);

  return (
    <Panel className="flex flex-col">
      <PanelHeader
        icon={<MonitorCog size={14} />}
        title="当前设备"
        description="用于模型兼容性判定"
        actions={<Badge tone="neutral">{hardware ? "已检测" : "未检测"}</Badge>}
      />
      <div className="flex-1 space-y-2 px-4 pb-3">
        <div className="rounded-[8px] border border-line bg-panel-2/60 p-2.5">
          <div className="flex items-center gap-2">
            <Cpu size={13} className="text-accent" />
            <span className="text-[12px] font-medium text-ink">
              {hardware?.cpuModel ?? "CPU 未检测"}
            </span>
          </div>
          <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1 text-[10.5px]">
            <span className="text-ink-3">操作系统</span>
            <span className="text-right text-ink-2">
              {hardware ? `${hardware.osName} ${hardware.osVersion}` : "未检测"}
            </span>
            <span className="text-ink-3">架构</span>
            <span className="text-right font-mono text-ink-2">
              {hardware?.cpuArchitecture ?? "未检测"}
            </span>
            <span className="text-ink-3">核心数</span>
            <span className="text-right text-ink-2">
              {hardware ? `${hardware.cpuCores} 核` : "未检测"}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between rounded-[8px] border border-line bg-panel-2/60 px-2.5 py-2">
          <span className="inline-flex items-center gap-2 text-[10.5px] text-ink-3">
            <MemoryStick size={12} /> 统一内存
          </span>
          <span className="text-[11px] font-medium tabular-nums text-ink">
            {hardware ? `${hardware.memoryGb} GB` : "未检测"}
          </span>
        </div>
        <div className="flex items-center justify-between rounded-[8px] border border-line bg-panel-2/60 px-2.5 py-2">
          <span className="inline-flex items-center gap-2 text-[10.5px] text-ink-3">
            <HardDrive size={12} /> GPU
          </span>
          <span className="truncate pl-3 text-right text-[11px] font-medium text-ink">
            {hardware?.gpuModel ?? "未检测"}
          </span>
        </div>

        <div>
          <div className="mb-1.5 flex items-center gap-1.5 text-[10px] text-ink-3">
            <Zap size={11} /> 可用加速后端
          </div>
          <div className="flex flex-wrap gap-1">
            {hardware && hardware.acceleration.length > 0 ? (
              hardware.acceleration.map((item) => (
                <Badge key={item} tone="accent">{item}</Badge>
              ))
            ) : (
              <span className="text-[10px] text-ink-3">未检测</span>
            )}
          </div>
        </div>

        <p className="rounded-[8px] border border-line bg-panel-2/40 px-2.5 py-2 text-[10px] leading-relaxed text-ink-3">
          设备信息与加速后端由 Rust 后端读取，尚未实现（get_hardware_profile · Phase 2）。在此之前不显示任何推测值。
        </p>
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
              title: "硬件检测尚未实现",
              description: "NOT_IMPLEMENTED：Phase 2 通过 get_hardware_profile 读取 CPU、GPU 与内存。",
            })
          }
        >
          重新检测
        </Button>
      </div>
    </Panel>
  );
}
