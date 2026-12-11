import { describe, expect, it } from "vitest";
import type { HighlightSpan } from "./bridge";
import { dedentLines, expandTabs, sliceLens } from "./lens";

describe("expandTabs", () => {
  it("expands to the editor's tab stops", () => {
    expect(expandTabs("\tfoo", 4)).toBe("    foo");
    expect(expandTabs("a\tb", 4)).toBe("a   b");
    expect(expandTabs("abc", 4)).toBe("abc");
    expect(expandTabs("", 4)).toBe("");
  });
});

describe("dedentLines", () => {
  it("trims the indentation the block shares", () => {
    const r = dedentLines(["    if (x) {", "        y();", "", "    }"], 4);
    expect(r.lines).toEqual(["if (x) {", "    y();", "", "}"]);
    expect(r.trimmed).toEqual([4, 4, 0, 4]);
  });

  it("keeps everything when nothing is indented", () => {
    const r = dedentLines(["a", " b"], 4);
    expect(r.lines).toEqual(["a", " b"]);
    expect(r.trimmed).toEqual([0, 0]);
  });
});

describe("sliceLens", () => {
  const lines = Array.from({ length: 20 }, (_, i) => `  line ${i}`);
  const span: HighlightSpan = { from: 2, to: 6, color: "rgb(1, 2, 3)" };
  const colors = new Map<number, HighlightSpan[]>([[10, [span]]]);

  it("centers the window on the focus line and carries the cached spans", () => {
    const s = sliceLens(lines, 10, 9, 4, colors);
    expect(s.startLine).toBe(6);
    expect(s.endLine).toBe(15);
    expect(s.items).toHaveLength(9);
    expect(s.items[4].line).toBe(10);
    expect(s.items[4].isFocus).toBe(true);
    expect(s.items[4].text).toBe("line 10");
    expect(s.items[4].trim).toBe(2);
    expect(s.items[4].spans).toEqual([span]);
    expect(s.items[0].spans).toEqual([]);
  });

  it("clamps at the file edges and floors short counts", () => {
    const top = sliceLens(lines, 0, 9, 4, colors);
    expect(top.startLine).toBe(0);
    expect(top.endLine).toBe(9);
    const bottom = sliceLens(lines, 19, 9, 4, colors);
    expect(bottom.startLine).toBe(11);
    expect(bottom.endLine).toBe(20);
    expect(sliceLens(lines, 5, 2, 4, colors).items).toHaveLength(3);
  });

  it("handles an empty file", () => {
    expect(sliceLens([], 0, 9, 4, new Map())).toEqual({ startLine: 0, endLine: 0, focusLine: 0, items: [] });
  });
});
