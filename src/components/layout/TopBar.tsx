import { useLocation, useNavigate } from "react-router-dom";
import { Bell, Moon, Search, Sun } from "lucide-react";
import { navigationForPath } from "@/app/navigation";
import { useAppStore } from "@/store/appStore";
import { IconButton } from "@/components/ui/Button";
import { KeyHint } from "@/components/ui/EmptyState";
import { Badge } from "@/components/ui/Badge";

export function TopBar() {
  const location = useLocation();
  const navigate = useNavigate();
  const current = navigationForPath(location.pathname);
  const settings = useAppStore((state) => state.settings);
  const updateSettings = useAppStore((state) => state.updateSettings);
  const setCommandPaletteOpen = useAppStore((state) => state.setCommandPaletteOpen);

  const isDark = settings.theme === "dark";

  return (
    <header className="drag-region z-20 flex h-12 shrink-0 items-center justify-between border-b border-line bg-app/55 px-4 backdrop-blur-xl">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="text-[11.5px] text-ink-3">KoeSub</span>
        <span className="text-ink-3/50">/</span>
        <span className="truncate text-[12px] font-medium text-ink">{current?.label ?? "页面"}</span>
        <Badge tone="good" className="ml-1 hidden md:inline-flex">
          本机推理 · Qwen3-4B
        </Badge>
      </div>

      <div className="no-drag flex items-center gap-1.5">
        <button
          onClick={() => setCommandPaletteOpen(true)}
          className="mr-1 hidden h-7 items-center gap-2 rounded-[7px] border border-line bg-panel-2 pl-2.5 pr-1.5 text-[11.5px] text-ink-3 transition-colors hover:border-line-strong hover:text-ink-2 sm:flex"
        >
          <Search size={12} />
          <span className="pr-6">搜索或跳转</span>
          <KeyHint>⌘K</KeyHint>
        </button>
        <IconButton label="新建项目" onClick={() => navigate("/projects?new=1")}>
          <span className="text-[15px] leading-none">＋</span>
        </IconButton>
        <IconButton
          label={isDark ? "切换到浅色主题" : "切换到深色主题"}
          onClick={() => updateSettings({ theme: isDark ? "light" : "dark" })}
        >
          {isDark ? <Sun size={14} /> : <Moon size={14} />}
        </IconButton>
        <IconButton label="通知">
          <span className="relative">
            <Bell size={14} />
            <span className="absolute -right-0.5 -top-0.5 size-1.5 rounded-full bg-accent ring-2 ring-app" />
          </span>
        </IconButton>
        <div className="ml-1 flex size-7 items-center justify-center rounded-full bg-[linear-gradient(140deg,#4b4b66,#26263a)] text-[10px] font-semibold text-white ring-1 ring-white/10">
          CL
        </div>
      </div>
    </header>
  );
}
