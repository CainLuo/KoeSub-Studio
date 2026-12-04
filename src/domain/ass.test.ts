import { describe, expect, it } from "vitest";
import type { SubtitleCue } from "@/domain/types";
import { assFileNames, assEventText, buildAss, formatAssTime } from "@/domain/ass";

function cue(overrides: Partial<SubtitleCue> & { id: string }): SubtitleCue {
  return {
    order: 1,
    startMs: 1_000,
    endMs: 2_500,
    japanese: "こんにちは。",
    chinese: "你好。",
    status: "needs_review",
    ...overrides,
  };
}

describe("formatAssTime", () => {
  it("writes the H:MM:SS.cc clock and rounds to centiseconds", () => {
    expect(formatAssTime(0)).toBe("0:00:00.00");
    expect(formatAssTime(62_500)).toBe("0:01:02.50");
    expect(formatAssTime(3_600_000 + 5_000)).toBe("1:00:05.00");
    // 1,004 ms rounds to 1.00 s like a player shows it, it is not truncated.
    expect(formatAssTime(1_004)).toBe("0:00:01.00");
  });
});

describe("assEventText", () => {
  it("joins lines with the ASS newline and neutralizes override braces", () => {
    expect(assEventText("一行目\n二行目")).toBe("一行目\\N二行目");
    expect(assEventText("{\\b1}太字")).toBe("｛\\b1｝太字");
    expect(assEventText("   ")).toBe("");
  });
});

describe("buildAss", () => {
  it("writes a script with the default style and one dialogue per cue", () => {
    const ass = buildAss([cue({ id: "a" })]);

    expect(ass.startsWith("[Script Info]")).toBe(true);
    expect(ass).toContain("[V4+ Styles]");
    expect(ass).toContain("Style: Default,Noto Sans CJK SC,64");
    expect(ass).toContain(
      "Dialogue: 0,0:00:01.00,0:00:02.50,Default,,0,0,0,,こんにちは。",
    );
  });

  it("writes both languages on two lines for the bilingual variant", () => {
    const ass = buildAss([cue({ id: "a" })], "bilingual");
    expect(ass).toContain("こんにちは。\\N你好。");
  });

  it("skips a cue with no text for the chosen variant", () => {
    const ass = buildAss(
      [cue({ id: "a", chinese: "  " }), cue({ id: "b", chinese: "再见。" })],
      "chinese",
    );
    expect(ass).toContain(",,再见。");
    expect(ass).not.toContain("こんにちは。");
  });

  it("writes a BOM only when asked and CRLF when chosen", () => {
    const plain = buildAss([cue({ id: "a" })]);
    expect(plain.startsWith("\uFEFF")).toBe(false);
    expect(plain).not.toContain("\r\n");

    const bom = buildAss([cue({ id: "a" })], "japanese", { bom: true });
    expect(bom.startsWith("\uFEFF")).toBe(true);

    const crlf = buildAss([cue({ id: "a" })], "japanese", { lineEnding: "crlf" });
    expect(crlf).toContain("\r\n");
    expect(crlf.split("\r\n").length).toBeGreaterThan(10);
  });
});

describe("assFileNames", () => {
  it("names each variant with the .ass extension", () => {
    expect(assFileNames.japanese).toBe("japanese.ass");
    expect(assFileNames.chinese).toBe("chinese.ass");
    expect(assFileNames.bilingual).toBe("japanese_chinese.ass");
  });
});
