import { formatClock } from "@/lib/format";
import { cn } from "@/lib/cn";

const barHeights = Array.from({ length: 120 }, (_, index) => {
  const envelope = Math.sin((index / 120) * Math.PI);
  const detail = Math.abs(Math.sin(index * 1.37) * 0.5 + Math.sin(index * 0.41) * 0.3);
  return Math.max(8, (0.24 + detail) * envelope * 100);
});

/**
 * Waveform placeholder. Real peaks will be produced by the FFmpeg audio
 * pipeline in Phase 5; the geometry here is deterministic so the playhead and
 * selection behaviours can be developed and tested now.
 */
export function WaveformStrip({
  progress,
  onSeek,
  className,
  height = 64,
  markers,
  durationMs = 60_000,
}: {
  /** 0–1. */
  progress: number;
  onSeek?: (ratio: number) => void;
  className?: string;
  height?: number;
  markers?: Array<{ from: number; to: number; tone?: "accent" | "warn" }>;
  durationMs?: number;
}) {
  const clamped = Math.min(1, Math.max(0, progress));

  return (
    <div
      className={cn("relative w-full overflow-hidden rounded-[8px] border border-line bg-panel-2/60", onSeek && "cursor-pointer", className)}
      style={{ height }}
      onClick={(event) => {
        if (!onSeek) return;
        const rect = event.currentTarget.getBoundingClientRect();
        onSeek((event.clientX - rect.left) / rect.width);
      }}
      role={onSeek ? "slider" : undefined}
      aria-label={onSeek ? "音频波形定位" : undefined}
      aria-valuenow={Math.round(clamped * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      tabIndex={onSeek ? 0 : undefined}
      onKeyDown={(event) => {
        if (!onSeek) return;
        if (event.key === "ArrowRight") onSeek(Math.min(1, clamped + 0.02));
        if (event.key === "ArrowLeft") onSeek(Math.max(0, clamped - 0.02));
      }}
    >
      {markers?.map((marker, index) => (
        <div
          key={index}
          className={cn(
            "absolute inset-y-0 opacity-30",
            marker.tone === "warn" ? "bg-warn" : "bg-accent",
          )}
          style={{ left: `${marker.from * 100}%`, width: `${(marker.to - marker.from) * 100}%` }}
        />
      ))}
      <div className="absolute inset-0 flex items-center gap-px px-1">
        {barHeights.map((barHeight, index) => {
          const ratio = index / barHeights.length;
          const active = ratio <= clamped;
          return (
            <span
              key={index}
              className={cn(
                "flex-1 rounded-full transition-colors duration-150",
                active ? "bg-accent/75" : "bg-ink-3/25",
              )}
              style={{ height: `${barHeight}%`, minWidth: 1 }}
            />
          );
        })}
      </div>
      <div
        className="absolute inset-y-0 z-10 w-px bg-ink/80 shadow-[0_0_6px_rgba(255,255,255,0.25)]"
        style={{ left: `${clamped * 100}%` }}
      >
        <span className="absolute -top-0.5 left-1/2 size-1.5 -translate-x-1/2 rounded-full bg-ink" />
      </div>
      <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-between px-1.5 pt-1 font-mono text-[8px] text-ink-3/80">
        <span>{formatClock(0)}</span>
        <span>{formatClock(durationMs)}</span>
      </div>
    </div>
  );
}
