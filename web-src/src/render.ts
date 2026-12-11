import type { EditorChange, EditorProblem, EditorSelection, HighlightSpan } from "./bridge";
import { columnX, isGrey, LINE, lineToRow, visibleSlice, type Layout, type RowModel } from "./map";

/** The 2D context calls the map uses, so a recording fake can stand in for canvas. */
export interface PaintContext {
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  fillStyle: string | CanvasGradient | CanvasPattern;
  globalAlpha: number;
}

/** Width of the left lane (VCS changes). */
export const LANE = 3;
/** Where the right lane (problems) starts: one pixel past it is the border line. */
export const RAIL = LANE + 1;
/** Where the text starts, and the column its last drawn one has. */
export const TEXT = LANE;

export interface PaintInput {
  W: number;
  H: number;
  l: Layout | null;
  /** Rows per line, or null while the host reports none (API before 1.19). */
  rows: RowModel | null;
  text: string[];
  colors: Map<number, HighlightSpan[]>;
  problems: EditorProblem[];
  changes: EditorChange[];
  selections: EditorSelection[];
  /** Columns the editor gives a tab; 1 draws a tab as one column. */
  tab: number;
  /** Pixels per visual row; the declared default is `LINE`. */
  px?: number;
  /** A file too large to colour: draw only the lanes, the selections and the frame. */
  degrade?: boolean;
  muted: string;
  accent: string;
  border: string;
  ink: string;
  error: string;
  warning: string;
  weak: string;
  added: string;
  modified: string;
  deleted: string;
  dragging: boolean;
}

/** Panel geometry: the lines the panel shows, and where each one is drawn. */
interface Geo {
  first: number;
  last: number;
  /** Top of a line, in panel pixels. */
  y: (line: number) => number;
  /** Height of one line, at least a pixel. */
  h: (line: number) => number;
  /** Pixels from the start of `from` to the start of `to`. */
  span: (from: number, to: number) => number;
}

const SEVERITY = { weakWarning: 0, warning: 1, error: 2 } as const;

/** Plain words stay a faint texture; colours read on top of them. */
export const MUTED_ALPHA = 0.16;
/** Syntax colours at full strength make the map heavy; blending with the editor background keeps it light. */
export const TOKEN_ALPHA = 0.7;

/**
 * Paints the visible slice of the file, its markers and the viewport frame.
 * Returns the half-open line range whose colours are still missing, or null
 * when complete.
 */
export function paint(ctx: PaintContext, input: PaintInput): [number, number] | null {
  const { W, H, l, text, colors, muted, accent, border, dragging, tab } = input;
  const px = input.px ?? LINE;
  ctx.clearRect(0, 0, W, H);
  // The IDE draws the line on the editor side only; this one separates the map
  // from whatever sits to its right.
  ctx.globalAlpha = 1;
  ctx.fillStyle = border;
  ctx.fillRect(W - 1, 0, 1, H);
  if (!l) return null;

  const row = (line: number) => lineToRow(input.rows, line);
  const offset = l.offset;
  const geo: Geo = {
    first: 0,
    last: 0,
    y: (line) => row(line) * px - offset,
    h: (line) => Math.max(1, (row(line + 1) - row(line)) * px),
    span: (from, to) => Math.max(0, row(to) - row(from)) * px,
  };
  const slice = visibleSlice(offset, H, text.length, input.rows, px);
  geo.first = slice.first;
  geo.last = slice.last;

  const missing: number[] = [];
  if (!input.degrade) for (let i = geo.first; i < geo.last; i++) {
    if (row(i + 1) === row(i)) continue; // a fold hides the line, so it has no row
    const y = geo.y(i);
    const h = geo.h(i);
    const line = text[i] || "";
    ctx.globalAlpha = MUTED_ALPHA;
    ctx.fillStyle = muted;
    for (const word of line.matchAll(/\S+/g)) {
      ctx.fillRect(TEXT + columnX(line, word.index ?? 0, tab), y, word[0].length, h - 0.5);
    }
    ctx.globalAlpha = TOKEN_ALPHA;
    const spans = colors.get(i);
    if (!spans) {
      missing.push(i);
      continue;
    }
    for (const s of spans) {
      if (isGrey(s.color)) continue;
      const x = TEXT + columnX(line, s.from, tab);
      ctx.fillStyle = s.color;
      ctx.fillRect(x, y, TEXT + columnX(line, s.to, tab) - x, h - 0.5);
    }
  }
  ctx.globalAlpha = 1;

  drawChanges(ctx, input, geo);
  drawProblems(ctx, input, geo);
  drawSelections(ctx, input, geo);

  // A tinted block, not an outline: light enough that the code beneath reads through.
  ctx.fillStyle = accent;
  ctx.globalAlpha = dragging ? 0.2 : 0.1;
  ctx.fillRect(0, l.top, W, Math.max(l.height, 4));
  ctx.globalAlpha = 1;
  return missing.length ? [missing[0], missing[missing.length - 1] + 1] : null;
}

/** The VCS lane: a band per hunk, a tick where text was deleted. */
function drawChanges(ctx: PaintContext, input: PaintInput, geo: Geo): void {
  ctx.globalAlpha = 1;
  for (const c of input.changes) {
    const color = changeColor(input, c);
    if (!color) continue;
    const line = clamp(c.line, 0, input.text.length - 1);
    if (line < geo.first || line >= geo.last) continue;
    ctx.fillStyle = color;
    // A deletion sits on the line the removed text was above: a tick, not a band.
    if (c.kind === "deleted") ctx.fillRect(0, geo.y(line) - 1, LANE, 2);
    else ctx.fillRect(0, geo.y(line), LANE, Math.max(geo.h(line), geo.span(line, Math.min(geo.last, Math.max(line, c.lastLine) + 1))));
  }
}

function changeColor(input: PaintInput, c: EditorChange): string {
  return c.kind === "added" ? input.added : c.kind === "deleted" ? input.deleted : input.modified;
}

/** The problem lane, weakest first so an error is never hidden by a hint. */
function drawProblems(ctx: PaintContext, input: PaintInput, geo: Geo): void {
  const x = input.W - RAIL;
  ctx.globalAlpha = 1;
  for (const p of [...input.problems].sort((a, b) => SEVERITY[a.severity] - SEVERITY[b.severity])) {
    const color = p.severity === "error" ? input.error : p.severity === "warning" ? input.warning : input.weak;
    if (!color) continue;
    const from = clamp(Math.floor(p.line), geo.first, geo.last);
    const to = clamp(Math.max(from, Math.floor(p.lastLine)) + 1, geo.first, geo.last);
    if (to <= from) continue;
    ctx.fillStyle = color;
    ctx.fillRect(x, geo.y(from), LANE, Math.max(geo.h(from), geo.span(from, to)));
  }
}

/** The caret as a bar, a selection as the text it covers. */
function drawSelections(ctx: PaintContext, input: PaintInput, geo: Geo): void {
  const { text, tab, accent, ink } = input;
  const right = Math.max(TEXT + 1, input.W - RAIL);
  ctx.globalAlpha = 1;
  for (const s of input.selections) {
    const forward = s.anchor.line < s.head.line || (s.anchor.line === s.head.line && s.anchor.column <= s.head.column);
    const from = forward ? s.anchor : s.head;
    const to = forward ? s.head : s.anchor;
    if (from.line === to.line && from.column === to.column) {
      if (!ink || from.line < geo.first || from.line >= geo.last) continue;
      ctx.fillStyle = ink;
      ctx.fillRect(TEXT + columnX(text[from.line] || "", from.column, tab), geo.y(from.line), 1, Math.max(geo.h(from.line), input.px ?? LINE));
      continue;
    }
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.35;
    for (let i = clamp(from.line, geo.first, geo.last - 1); i <= clamp(to.line, geo.first, geo.last - 1); i++) {
      const line = text[i] || "";
      const x = TEXT + columnX(line, i === from.line ? from.column : 0, tab);
      // A line between the two ends is covered as far as its text reaches.
      const end = Math.min(right, TEXT + columnX(line, i === to.line ? to.column : line.length, tab));
      if (end > x) ctx.fillRect(x, geo.y(i), end - x, geo.h(i));
    }
    ctx.globalAlpha = 1;
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
