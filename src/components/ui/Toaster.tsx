import { useEffect } from "react";
import { CheckCircle2, Info, TriangleAlert, X, CircleAlert } from "lucide-react";
import { useAppStore, type Toast } from "@/store/appStore";
import type { Tone } from "@/domain/labels";
import { cn } from "@/lib/cn";

const toneIcon: Record<Tone, typeof Info> = {
  good: CheckCircle2,
  warn: TriangleAlert,
  bad: CircleAlert,
  info: Info,
  accent: Info,
  neutral: Info,
};

const toneColor: Record<Tone, string> = {
  good: "text-good",
  warn: "text-warn",
  bad: "text-bad",
  info: "text-info",
  accent: "text-accent",
  neutral: "text-ink-2",
};

function ToastCard({ toast }: { toast: Toast }) {
  const dismissToast = useAppStore((state) => state.dismissToast);
  const Icon = toneIcon[toast.tone];

  useEffect(() => {
    const timer = setTimeout(() => dismissToast(toast.id), 4200);
    return () => clearTimeout(timer);
  }, [toast.id, dismissToast]);

  return (
    <div
      role="status"
      className="pointer-events-auto flex w-[320px] items-start gap-2.5 rounded-[10px] border border-line-strong bg-panel px-3.5 py-3 shadow-float animate-fade-up"
    >
      <Icon size={15} className={cn("mt-px shrink-0", toneColor[toast.tone])} />
      <div className="min-w-0 flex-1">
        <p className="text-[12px] font-medium leading-snug text-ink">{toast.title}</p>
        {toast.description && (
          <p className="mt-0.5 text-[11px] leading-relaxed text-ink-3">{toast.description}</p>
        )}
      </div>
      <button
        onClick={() => dismissToast(toast.id)}
        aria-label="关闭通知"
        className="-mr-1 -mt-1 rounded p-1 text-ink-3 transition-colors hover:text-ink"
      >
        <X size={12} />
      </button>
    </div>
  );
}

export function Toaster() {
  const toasts = useAppStore((state) => state.toasts);
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex flex-col items-end gap-2">
      {toasts.map((toast) => (
        <ToastCard key={toast.id} toast={toast} />
      ))}
    </div>
  );
}
