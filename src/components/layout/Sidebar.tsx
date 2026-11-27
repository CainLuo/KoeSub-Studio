import { NavLink } from "react-router-dom";
import {
  ChevronsLeft,
  ChevronsRight,
  Database,
  FlaskConical,
  PanelLeftClose,
} from "lucide-react";
import { navigationSections, settingsNavigation } from "@/app/navigation";
import { useAppStore } from "@/store/appStore";
import { useModelStore } from "@/store/modelStore";
import { installedBytes } from "@/data/modelCatalog";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/cn";
import { Progress } from "@/components/ui/Progress";

function BrandMark() {
  return (
    <div className="relative flex size-8 shrink-0 items-center justify-center rounded-[9px] bg-[linear-gradient(150deg,#8f7dff,#5b4de0)] shadow-[0_4px_14px_-4px_rgba(124,109,242,0.7)]">
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden>
        <path
          d="M3 12h2.2l1.6-5.2L9.4 17l1.9-8 1.7 6 1.4-3H21"
          stroke="white"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

export function Sidebar() {
  const collapsed = useAppStore((state) => state.sidebarCollapsed);
  const toggleSidebar = useAppStore((state) => state.toggleSidebar);
  const models = useModelStore((state) => state.models);
  const usedBytes = installedBytes(models);
  // Storage headroom is illustrative until the backend reports the real disk quota.
  const quotaBytes = 32 * 1024 ** 3;
  const storageRatio = Math.min(100, (usedBytes / quotaBytes) * 100);

  return (
    <aside
      className={cn(
        "flex h-full shrink-0 flex-col border-r border-line bg-panel/72 backdrop-blur-xl transition-[width] duration-200",
        collapsed ? "w-[62px]" : "w-[218px]",
      )}
    >
      <div className="drag-region flex h-12 items-center gap-2.5 px-3.5">
        <BrandMark />
        {!collapsed && (
          <div className="min-w-0">
            <div className="text-[12.5px] font-semibold leading-tight tracking-[-0.01em] text-ink">
              KoeSub <span className="font-normal text-ink-3">Studio</span>
            </div>
            <div className="text-[9px] font-medium uppercase tracking-[0.14em] text-ink-3">
              subtitle workstation
            </div>
          </div>
        )}
      </div>

      <nav className="no-drag flex-1 space-y-5 overflow-y-auto px-2 pb-4 pt-3">
        {navigationSections.map((section) => (
          <div key={section.title}>
            {!collapsed && (
              <div className="mb-1.5 px-2 text-[9.5px] font-semibold uppercase tracking-[0.14em] text-ink-3/80">
                {section.title}
              </div>
            )}
            <div className="space-y-0.5">
              {section.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === "/"}
                  title={collapsed ? `${item.label} · ${item.shortcut}` : undefined}
                  className={({ isActive }) =>
                    cn(
                      "group relative flex items-center gap-2.5 rounded-[8px] py-[7px] text-[12.5px] font-medium transition-colors duration-150",
                      collapsed ? "justify-center px-0" : "px-2",
                      isActive
                        ? "bg-panel-3 text-ink"
                        : "text-ink-2 hover:bg-panel-2 hover:text-ink",
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <item.icon
                        size={15}
                        strokeWidth={1.8}
                        className={cn(
                          "shrink-0 transition-colors",
                          isActive ? "text-accent" : "text-ink-3 group-hover:text-ink-2",
                        )}
                      />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                      {!collapsed && isActive && (
                        <span className="absolute inset-y-1.5 left-0 w-[2px] rounded-full bg-accent" />
                      )}
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-line px-2 py-2">
        <NavLink
          to={settingsNavigation.to}
          title={collapsed ? "设置" : undefined}
          className={({ isActive }) =>
            cn(
              "group flex items-center gap-2.5 rounded-[8px] py-[7px] text-[12.5px] font-medium transition-colors",
              collapsed ? "justify-center px-0" : "px-2",
              isActive ? "bg-panel-3 text-ink" : "text-ink-2 hover:bg-panel-2 hover:text-ink",
            )
          }
        >
          <settingsNavigation.icon size={15} strokeWidth={1.8} className="shrink-0 text-ink-3" />
          {!collapsed && <span>设置</span>}
        </NavLink>
      </div>

      {!collapsed ? (
        <div className="space-y-3 border-t border-line px-3 py-3.5">
          <div>
            <div className="mb-1.5 flex items-center justify-between text-[10px] text-ink-3">
              <span className="inline-flex items-center gap-1.5">
                <Database size={11} />
                模型存储
              </span>
              <span className="tabular-nums text-ink-2">{formatBytes(usedBytes)}</span>
            </div>
            <Progress value={storageRatio} tone="accent" className="h-1" label="模型存储占用" />
          </div>
          <div className="flex items-center justify-between rounded-[7px] border border-warn/20 bg-warn/[0.06] px-2 py-1.5">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-medium text-warn">
              <FlaskConical size={11} />
              Mock 引擎
            </span>
            <span className="text-[9.5px] text-ink-3">Phase 1</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[9.5px] text-ink-3">v0.1.0 · UI Preview</span>
            <button
              onClick={toggleSidebar}
              aria-label="收起侧边栏"
              className="rounded p-1 text-ink-3 transition-colors hover:bg-panel-3 hover:text-ink"
            >
              <ChevronsLeft size={13} />
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2 border-t border-line py-2.5">
          <button
            onClick={toggleSidebar}
            aria-label="展开侧边栏"
            className="rounded p-1.5 text-ink-3 transition-colors hover:bg-panel-3 hover:text-ink"
          >
            <ChevronsRight size={13} />
          </button>
          <PanelLeftClose size={12} className="text-ink-3/50" aria-hidden />
        </div>
      )}
    </aside>
  );
}
