import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, CornerDownLeft, Moon, Sun } from "lucide-react";
import { createPortal } from "react-dom";
import { allNavigationItems } from "@/app/navigation";
import { useAppStore } from "@/store/appStore";
import { cn } from "@/lib/cn";
import { KeyHint } from "@/components/ui/EmptyState";

interface Command {
  id: string;
  label: string;
  hint: string;
  icon: React.ReactNode;
  run: () => void;
}

export function CommandPalette() {
  const open = useAppStore((state) => state.commandPaletteOpen);
  const setOpen = useAppStore((state) => state.setCommandPaletteOpen);
  const settings = useAppStore((state) => state.settings);
  const updateSettings = useAppStore((state) => state.updateSettings);
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);

  const commands = useMemo<Command[]>(() => {
    const navigationCommands = allNavigationItems.map((item) => ({
      id: `nav:${item.to}`,
      label: item.label,
      hint: item.description,
      icon: <item.icon size={14} />,
      run: () => navigate(item.to),
    }));
    return [
      ...navigationCommands,
      {
        id: "theme",
        label: settings.theme === "dark" ? "切换到浅色主题" : "切换到深色主题",
        hint: "外观设置",
        icon: settings.theme === "dark" ? <Sun size={14} /> : <Moon size={14} />,
        run: () => updateSettings({ theme: settings.theme === "dark" ? "light" : "dark" }),
      },
    ];
  }, [navigate, settings.theme, updateSettings]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return commands;
    return commands.filter(
      (command) =>
        command.label.toLowerCase().includes(term) || command.hint.toLowerCase().includes(term),
    );
  }, [commands, query]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen(!useAppStore.getState().commandPaletteOpen);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setOpen]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setIndex(0);
    const timer = setTimeout(() => inputRef.current?.focus(), 30);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    setIndex(0);
  }, [query]);

  if (!open) return null;

  const close = () => setOpen(false);

  const runAt = (position: number) => {
    const command = filtered[position];
    if (!command) return;
    command.run();
    close();
  };

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-start justify-center p-6 pt-[14vh]">
      <div className="fixed inset-0 bg-black/55 backdrop-blur-[3px] animate-fade-in" onClick={close} aria-hidden />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="命令面板"
        className="relative z-10 w-full max-w-[560px] overflow-hidden rounded-[14px] border border-line-strong bg-panel shadow-float animate-scale-in"
      >
        <div className="flex items-center gap-2.5 border-b border-line px-4">
          <span className="text-ink-3">⌘</span>
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") close();
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setIndex((current) => Math.min(filtered.length - 1, current + 1));
              }
              if (event.key === "ArrowUp") {
                event.preventDefault();
                setIndex((current) => Math.max(0, current - 1));
              }
              if (event.key === "Enter") {
                event.preventDefault();
                runAt(index);
              }
            }}
            placeholder="输入页面名称或操作…"
            className="h-12 flex-1 bg-transparent text-[13.5px] text-ink outline-none placeholder:text-ink-3"
          />
          <KeyHint>ESC</KeyHint>
        </div>
        <div className="max-h-[320px] overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="px-3 py-8 text-center text-[12px] text-ink-3">
              没有匹配的命令
            </div>
          ) : (
            filtered.map((command, position) => (
              <button
                key={command.id}
                onMouseEnter={() => setIndex(position)}
                onClick={() => runAt(position)}
                className={cn(
                  "flex w-full items-center gap-3 rounded-[8px] px-3 py-2.5 text-left transition-colors",
                  position === index ? "bg-panel-3" : "hover:bg-panel-2",
                )}
              >
                <span className={cn("shrink-0", position === index ? "text-accent" : "text-ink-3")}>
                  {command.icon}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-medium text-ink">{command.label}</span>
                  <span className="block truncate text-[10.5px] text-ink-3">{command.hint}</span>
                </span>
                {position === index ? (
                  <CornerDownLeft size={13} className="text-ink-3" />
                ) : (
                  <ArrowRight size={13} className="text-transparent" />
                )}
              </button>
            ))
          )}
        </div>
        <div className="flex items-center gap-4 border-t border-line px-4 py-2 text-[10px] text-ink-3">
          <span className="inline-flex items-center gap-1"><KeyHint>↑</KeyHint><KeyHint>↓</KeyHint> 选择</span>
          <span className="inline-flex items-center gap-1"><KeyHint>↵</KeyHint> 打开</span>
          <span className="ml-auto">KoeSub Studio</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
