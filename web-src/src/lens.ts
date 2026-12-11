/**
 * Hover lens helpers: the lines around the hovered row, with the common leading
 * indentation trimmed so nested code stays readable in a narrow card. The
 * shapes mirror CodeGlance Pro's lens payload (Apache-2.0).
 */
import type { HighlightSpan } from "./bridge";

export interface LensItem {
  line: number;
  /** Tab-expanded, dedented text. */
  text: string;
  /** Columns removed from the line's start; raw span columns minus this one. */
  trim: number;
  isFocus: boolean;
  spans: HighlightSpan[];
}

export interface LensSlice {
  startLine: number;
  endLine: number;
  focusLine: number;
  items: LensItem[];
}

/** Expands tabs to the editor's tab stops so indentation compares as the editor draws it. */
export function expandTabs(line: string, tabSize: number): string {
  if (!line || !line.includes("\t")) return line || "";
  const step = Math.max(1, Math.trunc(tabSize) || 4);
  let out = "";
  let visual = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === "\t") {
      const spaces = step - (visual % step);
      out += " ".repeat(spaces);
      visual += spaces;
    } else {
      out += line[i];
      visual += 1;
    }
  }
  return out;
}

/** Trims the indentation the whole slice shares. */
export function dedentLines(lines: readonly string[], tabSize: number): { lines: string[]; trimmed: number[] } {
  const expanded = lines.map((line) => expandTabs(line, tabSize));
  let minIndent = Infinity;
  for (const s of expanded) {
    if (!s.trim()) continue;
    let indent = 0;
    while (indent < s.length && s[indent] === " ") indent++;
    if (indent < minIndent) minIndent = indent;
  }
  if (!Number.isFinite(minIndent) || minIndent <= 0) {
    return { lines: expanded, trimmed: expanded.map(() => 0) };
  }
  return {
    lines: expanded.map((s) => (s.length >= minIndent ? s.slice(minIndent) : s.trimStart())),
    trimmed: expanded.map((s) => (s.length >= minIndent ? minIndent : s.length - s.trimStart().length)),
  };
}

/** `count` lines centered on `focusLine` (clamped into the file), dedented, with their cached spans. */
export function sliceLens(
  lines: readonly string[],
  focusLine: number,
  count: number,
  tabSize: number,
  colors: Map<number, HighlightSpan[]>,
): LensSlice {
  const n = lines.length;
  if (!n) return { startLine: 0, endLine: 0, focusLine: 0, items: [] };
  const clamped = Math.max(3, Math.min(n, Math.trunc(count) || 9));
  const focus = Math.max(0, Math.min(n - 1, Math.trunc(focusLine) || 0));
  const half = Math.floor(clamped / 2);
  let start = Math.max(0, focus - half);
  const end = Math.min(n, start + clamped);
  start = Math.max(0, end - clamped);

  const { lines: dedented, trimmed } = dedentLines(lines.slice(start, end), tabSize);
  return {
    startLine: start,
    endLine: end,
    focusLine: focus,
    items: dedented.map((text, idx) => ({
      line: start + idx,
      text,
      trim: trimmed[idx],
      isFocus: start + idx === focus,
      spans: colors.get(start + idx) ?? [],
    })),
  };
}
