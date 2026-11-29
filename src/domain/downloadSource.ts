import type { DownloadSource } from "@/domain/types";

export const downloadSourceLabels: Record<DownloadSource, string> = {
  official: "官方源",
  mirror: "国内镜像",
};

/** Where each source lives, so the choice is not a mystery toggle. */
export const downloadSourceNotes: Record<DownloadSource, string> = {
  official: "GitHub Releases 与 Hugging Face 的原始地址。",
  mirror: "GitHub 经 ghproxy.net 代理，Hugging Face 经 hf-mirror.com；内容仍按同一 SHA-256 校验。",
};

const HUGGING_FACE = "https://huggingface.co/";
const HUGGING_FACE_MIRROR = "https://hf-mirror.com/";

/**
 * Rewrites a model URL onto the mirror for the chosen source.
 *
 * Only Hugging Face has a mirror mapping in this build; any other URL is
 * returned unchanged rather than sent somewhere invented. The mirror is a
 * transport: the SHA-256 recorded in the catalogue still decides whether the
 * bytes that arrived are the right ones.
 */
export function modelDownloadUrl(url: string, source: DownloadSource): string {
  if (source === "official") return url;
  return url.startsWith(HUGGING_FACE)
    ? `${HUGGING_FACE_MIRROR}${url.slice(HUGGING_FACE.length)}`
    : url;
}

/** True when this build knows a mirror for the URL. */
export function hasMirror(url: string): boolean {
  return url.startsWith(HUGGING_FACE);
}
