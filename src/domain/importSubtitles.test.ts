import { describe, expect, it } from "vitest";
import type { SubtitleCue } from "@/domain/types";
import { buildAss } from "@/domain/ass";
import { buildSrt } from "@/domain/srt";
import {
  detectSubtitleFormat,
  importSubtitleFile,
  parseAss,
  parseSrt,
  toSubtitleCues,
} from "@/domain/importSubtitles";

function cue(overrides: Partial<SubtitleCue> = {}): SubtitleCue {
  return {
    id: "c-1",
    order: 1,
    startMs: 1_000,
    endMs: 3_500,
    japanese: "こんにちは。",
    chinese: "你好。",
    status: "confirmed",
    ...overrides,
  };
}

const SRT = `1
00:00:01,000 --> 00:00:03,500
こんにちは。

2
00:00:04,000 --> 00:00:06,250
元気ですか？
`;

describe("detectSubtitleFormat", () => {
  it("reads the extension case-insensitively and refuses anything else", () => {
    expect(detectSubtitleFormat("ep04.ja.SRT")).toBe("srt");
    expect(detectSubtitleFormat("ep04.ass")).toBe("ass");
    expect(detectSubtitleFormat("ep04.ssa")).toBe("ass");
    expect(detectSubtitleFormat("ep04.txt")).toBeNull();
    expect(detectSubtitleFormat("ep04")).toBeNull();
  });
});

describe("parseSrt", () => {
  it("reads every block with real millisecond timings", () => {
    const parsed = parseSrt(SRT);

    expect(parsed).toEqual({
      ok: true,
      skipped: 0,
      cues: [
        { startMs: 1_000, endMs: 3_500, lines: ["こんにちは。"] },
        { startMs: 4_000, endMs: 6_250, lines: ["元気ですか？"] },
      ],
    });
  });

  it("survives a BOM, CRLF and blocks without an index line", () => {
    const parsed = parseSrt(
      "\uFEFF00:00:02,000 --> 00:00:04,000\r\n一行目\r\n二行目\r\n\r\n",
    );

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.cues).toHaveLength(1);
    expect(parsed.cues[0].lines).toEqual(["一行目", "二行目"]);
    expect(parsed.cues[0].startMs).toBe(2_000);
  });

  it("counts a broken timecode or an empty text as skipped, never repaired", () => {
    const parsed = parseSrt(`1
00:00:05,000 --> 00:00:02,000
倒过来了

2
不是时间码
文字

3
00:00:07,000 --> 00:00:08,000

`);

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.cues).toEqual([]);
    expect(parsed.skipped).toBe(3);
  });

  it("pads a short fraction and accepts a dot separator", () => {
    const parsed = parseSrt("1\n00:00:01.5 --> 00:00:02,25\nはい\n");

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.cues).toEqual([{ startMs: 1_500, endMs: 2_250, lines: ["はい"] }]);
  });

  it("skips an impossible clock and a zero-length cue", () => {
    const parsed = parseSrt(`1
00:60:00,000 --> 00:61:00,000
ありえない

2
00:00:03,000 --> 00:00:03,000
長さなし
`);

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.cues).toEqual([]);
    expect(parsed.skipped).toBe(2);
  });

  it("ignores settings that follow the end time", () => {
    const parsed = parseSrt("1\n00:00:01,000 --> 00:00:02,000 X1:100 X2:200\nはい\n");

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.cues[0].endMs).toBe(2_000);
  });
});

describe("parseAss", () => {
  it("reads Dialogue rows through the Format line and joins commas in the text", () => {
    const script = `[Script Info]
ScriptType: v4.00+

[Events]
Format: Layer, End, Start, Style, Text
Dialogue: 0,0:00:04.00,0:00:02.00,Default,你好，世界
`;

    const parsed = parseAss(script);

    expect(parsed).toEqual({
      ok: true,
      skipped: 0,
      // Start and End are found by name, not by column position.
      cues: [{ startMs: 2_000, endMs: 4_000, lines: ["你好，世界"] }],
    });
  });

  it("turns \\N into lines and drops override blocks", () => {
    const script = `[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:01.00,0:00:03.50,Default,,0,0,0,,{\\an8}一行目\\N二行目
`;

    const parsed = parseAss(script);

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.cues[0].lines).toEqual(["一行目", "二行目"]);
    expect(parsed.cues[0].endMs).toBe(3_500);
  });

  it("reads centiseconds, including a one-digit fraction", () => {
    const script = `[Events]
Format: Layer, Start, End, Style, Text
Dialogue: 0,0:00:01.5,0:00:02.50,Default,はい
`;

    const parsed = parseAss(script);

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.cues).toEqual([{ startMs: 1_500, endMs: 2_500, lines: ["はい"] }]);
  });

  it("skips a zero-length row and a row with an unreadable time", () => {
    const script = `[Events]
Format: Layer, Start, End, Style, Text
Dialogue: 0,0:00:01.00,0:00:01.00,Default,長さなし
Dialogue: 0,いま,0:00:02.00,Default,だめ
`;

    const parsed = parseAss(script);

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.cues).toEqual([]);
    expect(parsed.skipped).toBe(2);
  });

  it("refuses a Dialogue row that comes before the Format line", () => {
    const script = `[Events]
Dialogue: 0,0:00:01.00,0:00:02.00,Default,はい
Format: Layer, Start, End, Style, Text
`;

    const parsed = parseAss(script);

    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.reason).toContain("Format");
  });

  it("refuses a file without an [Events] Format line instead of guessing columns", () => {
    const parsed = parseAss("[Script Info]\nTitle: something\n");

    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.reason).toContain("[Events]");
  });

  it("refuses a Format line that puts Text before the end of the row", () => {
    const parsed = parseAss(`[Events]
Format: Layer, Start, End, Text, Style
Dialogue: 0,0:00:01.00,0:00:02.00,はい,Default
`);

    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.reason).toContain("Text");
  });

  it("round-trips the ASS this app exports", () => {
    const file = buildAss(
      [cue(), cue({ id: "c-2", order: 2, japanese: "元気ですか？", chinese: "你好吗？" })],
      "bilingual",
    );

    const parsed = parseAss(file);

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.cues).toEqual([
      { startMs: 1_000, endMs: 3_500, lines: ["こんにちは。", "你好。"] },
      { startMs: 1_000, endMs: 3_500, lines: ["元気ですか？", "你好吗？"] },
    ]);
  });
});

describe("importSubtitleFile", () => {
  it("round-trips the bilingual SRT this app exports", () => {
    const file = buildSrt([cue()], "bilingual");

    const imported = importSubtitleFile("ep04.srt", file, "bilingual");

    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    expect(imported.format).toBe("srt");
    expect(imported.cues).toEqual([
      { startMs: 1_000, endMs: 3_500, japanese: "こんにちは。", chinese: "你好。" },
    ]);
    expect(imported.chineseMissing).toBe(0);
  });

  it("keeps the whole block on the side the user picked", () => {
    const imported = importSubtitleFile("ep04.srt", SRT, "japanese");

    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    expect(imported.cues[0]).toEqual({
      startMs: 1_000,
      endMs: 3_500,
      japanese: "こんにちは。",
      chinese: "",
    });

    const chinese = importSubtitleFile("ep04.srt", SRT, "chinese");
    expect(chinese.ok).toBe(true);
    if (!chinese.ok) return;
    expect(chinese.cues[0].japanese).toBe("");
    expect(chinese.cues[0].chinese).toBe("こんにちは。");
  });

  it("leaves the Chinese side empty on a one-line bilingual cue instead of copying it", () => {
    const imported = importSubtitleFile(
      "ep04.srt",
      "1\n00:00:01,000 --> 00:00:02,000\nこんにちは。\n\n2\n00:00:03,000 --> 00:00:04,000\n元気。\n你好。\n",
      "bilingual",
    );

    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    expect(imported.cues[0].chinese).toBe("");
    expect(imported.cues[1].chinese).toBe("你好。");
    expect(imported.chineseMissing).toBe(1);
  });

  it("keeps every line after the first on the Chinese side of a bilingual cue", () => {
    const imported = importSubtitleFile(
      "ep04.srt",
      "1\n00:00:01,000 --> 00:00:02,000\n一行目\n二行目\n三行目\n",
      "bilingual",
    );

    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    expect(imported.cues[0].japanese).toBe("一行目");
    expect(imported.cues[0].chinese).toBe("二行目\n三行目");
    expect(imported.chineseMissing).toBe(0);
  });

  it("says an ASS with no Dialogue rows has nothing to import", () => {
    const imported = importSubtitleFile(
      "ep04.ass",
      "[Events]\nFormat: Layer, Start, End, Style, Text\n",
      "japanese",
    );

    expect(imported.ok).toBe(false);
    if (imported.ok) return;
    expect(imported.reason).toContain("Dialogue");
  });

  it("refuses an unknown extension and a file with no readable cues", () => {
    const wrongFormat = importSubtitleFile("ep04.txt", SRT, "japanese");
    expect(wrongFormat.ok).toBe(false);
    if (wrongFormat.ok) return;
    expect(wrongFormat.reason).toContain(".srt");

    const empty = importSubtitleFile("ep04.srt", "", "japanese");
    expect(empty.ok).toBe(false);
    if (empty.ok) return;
    expect(empty.reason).toContain("没有可读取的字幕");
  });
});

describe("toSubtitleCues", () => {
  it("turns an empty list into no rows instead of a placeholder", () => {
    expect(toSubtitleCues([], (order) => `import-${order}`)).toEqual([]);
  });

  it("numbers the rows in file order and marks them for review", () => {
    const rows = toSubtitleCues(
      [
        { startMs: 0, endMs: 1_000, japanese: "はい", chinese: "是" },
        { startMs: 1_500, endMs: 2_000, japanese: "いいえ", chinese: "" },
      ],
      (order) => `import-${order}`,
    );

    expect(rows).toEqual([
      {
        id: "import-1",
        order: 1,
        startMs: 0,
        endMs: 1_000,
        japanese: "はい",
        chinese: "是",
        status: "needs_review",
      },
      {
        id: "import-2",
        order: 2,
        startMs: 1_500,
        endMs: 2_000,
        japanese: "いいえ",
        chinese: "",
        status: "needs_review",
      },
    ]);
  });
});
