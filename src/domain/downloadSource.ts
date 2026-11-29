import type { DownloadSource } from "@/domain/types";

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
  return source === "mirror" && url.startsWith(HUGGING_FACE)
    ? `${HUGGING_FACE_MIRROR}${url.slice(HUGGING_FACE.length)}`
    : url;
}
