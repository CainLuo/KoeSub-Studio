import { useCallback, useEffect, useState } from "react";

/**
 * UI-only transport used while real audio playback is unavailable.
 * It advances a virtual playhead so waveform, subtitle highlight and review
 * interactions can be exercised end to end.
 */
export function useMockPlayer(durationMs: number) {
  const [playing, setPlaying] = useState(false);
  const [positionMs, setPositionMs] = useState(0);

  useEffect(() => {
    setPlaying(false);
    setPositionMs(0);
  }, [durationMs]);

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      setPositionMs((current) => {
        const next = current + 100;
        if (next >= durationMs) {
          setPlaying(false);
          return durationMs;
        }
        return next;
      });
    }, 100);
    return () => clearInterval(timer);
  }, [playing, durationMs]);

  const play = useCallback(() => {
    setPositionMs((current) => (current >= durationMs ? 0 : current));
    setPlaying(true);
  }, [durationMs]);

  const pause = useCallback(() => setPlaying(false), []);

  const toggle = useCallback(() => {
    setPlaying((current) => !current);
  }, []);

  const seek = useCallback(
    (ms: number) => {
      setPositionMs(Math.min(durationMs, Math.max(0, ms)));
    },
    [durationMs],
  );

  return {
    playing,
    positionMs,
    progress: durationMs > 0 ? positionMs / durationMs : 0,
    play,
    pause,
    toggle,
    seek,
  };
}
