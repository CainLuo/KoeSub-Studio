import { useLocation } from "react-router-dom";
import { Moon, Sun } from "lucide-react";
import { navigationForPath } from "@/app/navigation";
import { useAppStore } from "@/store/appStore";
import { IconButton } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";

export function TopBar() {
  const location = useLocation();
  const current = navigationForPath(location.pathname);
  const settings = useAppStore((state) => state.settings);
  const updateSettings = useAppStore((state) => state.updateSettings);

  const isDark = settings.theme === "dark";

  return (
    <header className="drag-region z-20 flex h-12 shrink-0 items-center justify-between border-b border-line bg-app/55 px-4 backdrop-blur-xl">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="text-[11.5px] text-ink-3">KoeSub</span>
        <span className="text-ink-3/50">/</span>
        <span className="truncate text-[12px] font-medium text-ink">{current?.label ?? "页面"}</span>
        <Badge tone="neutral" className="ml-1 hidden md:inline-flex">
          本地 · 不上传视频
        </Badge>
      </div>

      <div className="no-drag flex items-center gap-1.5">
        <IconButton
          label={isDark ? "切换到浅色主题" : "切换到深色主题"}
          onClick={() => updateSettings({ theme: isDark ? "light" : "dark" })}
        >
          {isDark ? <Sun size={14} /> : <Moon size={14} />}
        </IconButton>
      </div>
    </header>
  );
}
