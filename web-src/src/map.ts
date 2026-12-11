import type { EditorFold, EditorViewport } from "./bridge";

/** Pixels per visual row of the map; one pixel per character column. */
export const LINE = 3;
/** The bridge serves highlights and wrapped rows at most this many lines per call. */
export const CHUNK = 2000;

/** The viewport as the page tracks it, stamped with the document version it was read at. */
export interface ViewState extends EditorViewport {
  version: number;
}

/**
 * Which visual row every line starts at. A line is one row, more when soft wrap
 * splits it, none while a fold hides it — so the map cannot count lines.
 */
export interface RowModel {
  lineCount: number;
  /** Rows the wrap gives each line (never 0: hiding a line is a fold's job). 1 until the bridge reports it. */
  base: Int32Array;
  /** The folds the bridge last reported, applied over `base`. */
  folds: EditorFold[];
  /** Rows of each line: `base`, or 0 inside a fold. */
  rows: Int32Array;
  /** Rows before each line, so `prefix.length` is `lineCount + 1`. */
  prefix: Int32Array;
  /** Rows of the whole document. */
  total: number;
}

export function createRows(lineCount: number): RowModel {
  const n = Math.max(0, Math.floor(lineCount));
  const m: RowModel = {
    lineCount: n,
    base: new Int32Array(n).fill(1),
    folds: [],
    rows: new Int32Array(n).fill(1),
    prefix: new Int32Array(n + 1),
    total: n,
  };
  rebuild(m);
  return m;
}

/** The same rows for a document that grew or shrank; lines past the old end start out unreported. */
export function resizeRows(m: RowModel, lineCount: number): RowModel {
  const n = Math.max(0, Math.floor(lineCount));
  if (n === m.lineCount) return m;
  const next = createRows(n);
  next.base.set(m.base.subarray(0, Math.min(m.lineCount, n)));
  setFolds(next, m.folds);
  return next;
}

function rebuild(m: RowModel): void {
  let acc = 0;
  for (let i = 0; i < m.lineCount; i++) {
    m.prefix[i] = acc;
    acc += m.rows[i];
  }
  m.prefix[m.lineCount] = acc;
  m.total = acc;
}

/** Lines hidden by a fold take no row; the line the fold starts on keeps its own. */
export function setFolds(m: RowModel, folds: readonly EditorFold[]): void {
  m.folds = folds.map((f) => ({ fromLine: f.fromLine, toLine: f.toLine }));
  m.rows.set(m.base);
  for (const f of m.folds) {
    const first = Math.floor(f.fromLine) + 1;
    const last = Math.min(m.lineCount - 1, Math.floor(f.toLine));
    for (let i = first; i <= last; i++) m.rows[i] = 0;
  }
  rebuild(m);
}

/**
 * Rows the bridge reported for `[fromLine, fromLine + counts.length)`; null when
 * the editor does not wrap, which makes every line one row again.
 */
export function setWrapped(m: RowModel, fromLine: number, counts: readonly number[] | null): void {
  if (counts === null) m.base.fill(1);
  else {
    const at = Math.max(0, Math.floor(fromLine));
    for (let i = 0; i < counts.length && at + i < m.lineCount; i++) m.base[at + i] = Math.max(1, counts[i] | 0);
  }
  setFolds(m, m.folds);
}

/** Where (fractional) `line` sits, in fractional rows from the start of the document. */
export function lineToRow(m: RowModel | null, line: number): number {
  if (!m) return Math.max(0, line);
  const i = Math.min(m.lineCount, Math.max(0, Math.floor(line)));
  const rows = i < m.lineCount ? m.rows[i] : 0;
  return m.prefix[Math.min(i, m.lineCount)] + Math.min(1, Math.max(0, line - i)) * rows;
}

/** The (fractional) line at `row`, skipping the lines a fold hid. */
export function rowToLine(m: RowModel | null, row: number): number {
  if (!m) return Math.max(0, row);
  if (m.lineCount === 0) return 0;
  const r = Math.min(m.total, Math.max(0, row));
  let lo = 0;
  let hi = m.lineCount;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (m.prefix[mid] <= r) lo = mid;
    else hi = mid - 1;
  }
  const i = Math.min(lo, m.lineCount - 1);
  const rows = m.rows[i];
  return Math.max(0, rows > 0 ? i + (r - m.prefix[i]) / rows : i);
}

/** Where the map sits inside the panel, and where the visible area sits inside the map. */
export interface Layout {
  /** Panel height in pixels. */
  H: number;
  /** How far the map is slid up, when it is taller than the panel. */
  offset: number;
  /** Top of the viewport frame, in panel pixels. */
  top: number;
  height: number;
  /** The travel of the frame's top: pressing at `range` means the last line. */
  range: number;
  /** Lines the editor shows, fractional. */
  visible: number;
  L: number;
  /** Rows the frame covers, and rows the document has. */
  vRows: number;
  total: number;
  /** Pixels each row takes in this layout. */
  px: number;
}

export function layout(view: ViewState | null, H: number, m: RowModel | null = null, px = LINE): Layout {
  if (!view) return { H, offset: 0, top: 0, height: 0, range: 1, visible: 0, L: 1, vRows: 0, total: 1, px };
  const L = Math.max(1, view.lineCount);
  const visible = Math.max(0, view.lastLine - view.firstLine);
  const scrollable = Math.max(1, view.scrollHeight - view.clientHeight);
  const p = Math.min(1, Math.max(0, view.scrollTop / scrollable));
  const total = m ? m.total : L;
  const from = lineToRow(m, view.firstLine);
  const vRows = Math.max(0, lineToRow(m, view.lastLine) - from);
  const mapH = total * px;
  const offset = p * Math.max(0, mapH - H);
  const height = vRows * px;
  return {
    H,
    offset,
    top: from * px - offset,
    height,
    range: Math.max(1, Math.min(H, mapH) - height),
    visible,
    L,
    vRows,
    total,
    px,
  };
}

/** The line to put at the top of the editor when the frame's top is pressed at `frameTop`. */
export function frameTopToLine(l: Layout, frameTop: number, m: RowModel | null = null): number {
  const p = Math.min(1, Math.max(0, frameTop / l.range));
  if (!m) return p * Math.max(0, l.L - l.visible);
  return rowToLine(m, p * Math.max(0, m.total - l.vRows));
}

/** The lines the panel currently shows, as a half-open range into the text. */
export function visibleSlice(
  offset: number,
  H: number,
  textLength: number,
  m: RowModel | null = null,
  px = LINE,
): { first: number; last: number } {
  const first = Math.max(0, Math.floor(rowToLine(m, offset / px)));
  const last = Math.max(first, Math.min(textLength, Math.ceil(rowToLine(m, (offset + H) / px))));
  return { first, last };
}

/** `[from, to)` split into bridge-sized calls. */
export function chunks(from: number, to: number, size = CHUNK): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let at = from; at < to; at += size) out.push([at, Math.min(to, at + size)]);
  return out;
}

/** Whether a highlight colour is a grey: plain text and comments stay faint. */
export function isGrey(color: string): boolean {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(color);
  return !!m && Math.max(+m[1], +m[2], +m[3]) - Math.min(+m[1], +m[2], +m[3]) < 24;
}

/** The map column of a UTF-16 column: a tab is as wide as the editor draws it. */
export function columnX(line: string, column: number, tabSize: number): number {
  if (tabSize <= 1) return column;
  let x = 0;
  const to = Math.min(column, line.length);
  for (let i = 0; i < to; i++) x += line[i] === "\t" ? tabSize : 1;
  return x;
}
