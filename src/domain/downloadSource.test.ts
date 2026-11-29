import { describe, expect, it } from "vitest";
import { hasMirror, modelDownloadUrl } from "@/domain/downloadSource";

const eager = "https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf";

describe("modelDownloadUrl", () => {
  it("keeps the original address for the official source", () => {
    expect(modelDownloadUrl(eager, "official")).toBe(eager);
  });

  it("moves a Hugging Face URL onto the mirror", () => {
    expect(modelDownloadUrl(eager, "mirror")).toBe(
      "https://hf-mirror.com/Qwen/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf",
    );
  });

  it("does not invent a mirror for an address it does not know", () => {
    const other = "https://example.invalid/model.gguf";
    expect(modelDownloadUrl(other, "mirror")).toBe(other);
    expect(hasMirror(other)).toBe(false);
  });

  it("knows which addresses have a mirror", () => {
    expect(hasMirror(eager)).toBe(true);
  });
});
