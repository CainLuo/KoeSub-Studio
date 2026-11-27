/** Display formatting helpers. All timing values are milliseconds unless noted. */

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** exponent;
  const digits = exponent === 0 ? 0 : value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(digits)} ${units[exponent]}`;
}

function pad(value: number, length = 2): string {
  return String(Math.floor(value)).padStart(length, "0");
}

/** SRT timecode: 00:01:12,300 */
export function formatSrtTime(ms: number): string {
  const safe = Math.max(0, ms);
  const hours = Math.floor(safe / 3_600_000);
  const minutes = Math.floor((safe % 3_600_000) / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1000);
  const millis = Math.floor(safe % 1000);
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)},${pad(millis, 3)}`;
}

/** Compact transport clock: 01:12.3 */
export function formatClock(ms: number): string {  const safe = Math.max(0, ms);
  const hours = Math.floor(safe / 3_600_000);
  const minutes = Math.floor((safe % 3_600_000) / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1000);
  const tenths = Math.floor((safe % 1000) / 100);
  if (hours > 0) return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}.${tenths}`;
  return `${pad(minutes)}:${pad(seconds)}.${tenths}`;
}

/** Human duration: 1 小时 12 分 / 3 分 22 秒 */
export function formatDuration(ms: number): string {
  const totalSeconds = Math.round(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours} 小时 ${minutes} 分`;
  if (minutes > 0) return `${minutes} 分 ${seconds} 秒`;
  return `${seconds} 秒`;
}

export function formatPercent(ratio: number, digits = 0): string {
  return `${(ratio * 100).toFixed(digits)}%`;
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function formatRelative(iso: string, now = Date.now()): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return iso;
  const diffMinutes = Math.round((now - then) / 60_000);
  if (diffMinutes < 1) return "刚刚";
  if (diffMinutes < 60) return `${diffMinutes} 分钟前`;
  const hours = Math.round(diffMinutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} 天前`;
  return formatDateTime(iso);
}

export function truncateMiddle(text: string, maxLength = 42): string {
  if (text.length <= maxLength) return text;
  const head = Math.ceil((maxLength - 1) / 2);
  const tail = Math.floor((maxLength - 1) / 2);
  return `${text.slice(0, head)}…${text.slice(-tail)}`;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Parses either `HH:MM:SS,mmm` (SRT) or `MM:SS.mmm` / `HH:MM:SS.mmm` input.
 * Returns null when the text cannot be understood, so callers can revert.
 */
export function parseTimecode(input: string): number | null {
  const normalized = input.trim().replace(",", ".");
  if (!normalized) return null;
  const parts = normalized.split(":");
  if (parts.length < 2 || parts.length > 3) return null;
  const secondsPart = parts.pop();
  if (secondsPart === undefined) return null;
  const secondsValue = Number(secondsPart);
  if (!Number.isFinite(secondsValue) || secondsValue < 0) return null;
  const minutesValue = Number(parts.pop());
  if (!Number.isFinite(minutesValue) || minutesValue < 0) return null;
  const hoursValue = parts.length > 0 ? Number(parts.pop()) : 0;
  if (!Number.isFinite(hoursValue) || hoursValue < 0) return null;
  return Math.round(((hoursValue * 60 + minutesValue) * 60 + secondsValue) * 1000);
}

