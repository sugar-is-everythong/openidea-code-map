import {
  themeVar,
  type EditorBridge,
  type EditorChange,
  type EditorProblem,
  type EditorSelection,
  type HighlightSpan,
} from "./bridge";
import {
  chunks,
  createRows,
  frameTopToLine,
  layout,
  resizeRows,
  setFolds,
  setWrapped,
  type RowModel,
  type ViewState,
} from "./map";
import { paint, type PaintContext } from "./render";

export interface PointerLike {
  offsetY: number;
  pointerId: number;
}

export interface WheelLike {
  deltaY: number;
  preventDefault(): void;
}

export interface CanvasLike {
  clientWidth: number;
  clientHeight: number;
  width: number;
  height: number;
  getContext(kind: "2d"): PaintContext | null;
  setPointerCapture(id: number): void;
  addEventListener(type: "wheel", fn: (e: WheelLike) => void, opts: { passive: boolean }): void;
  addEventListener(
    type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel",
    fn: (e: PointerLike) => void,
  ): void;
}

export interface Deps {
  canvas: CanvasLike;
  editor: EditorBridge;
  themeVar: (name: string) => string;
  raf: (fn: () => void) => void;
  /** Runs `fn` after `ms`; the row layout is refetched on a delay, so typing does not restyle it every frame. */
  delay: (fn: () => void, ms: number) => void;
  observeResize: (fn: () => void) => void;
  onThemeChange: (fn: () => void) => void;
  dpr: () => number;
}

/** How long to wait after a layout change before the rows of the whole file are read again. */
export const ROWS_GAP = 200;

export function start(deps: Deps): void {
  const { canvas, editor } = deps;
  let text: string[] = [];
  let colors = new Map<number, HighlightSpan[]>();
  let rows: RowModel = createRows(0);
  let problems: EditorProblem[] = [];
  let changes: EditorChange[] = [];
  let selections: EditorSelection[] = [];
  let tab = 1;
  const loading = new Set<string>();
  let view: ViewState | null = null;
  let drag: { grab: number } | null = null;
  let queued = false;
  // Which file this state belongs to: a reply about an older one is dropped.
  let generation = 0;
  let rowsBusy = false;
  let rowsAgain = false;
  let rowsScheduled = false;

  function redraw(): void {
    if (queued) return;
    queued = true;
    deps.raf(draw);
  }

  function draw(): void {
    queued = false;
    const dpr = deps.dpr();
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const l = view ? layout(view, H, rows) : null;
    const missing = paint(ctx, {
      W,
      H,
      l,
      rows,
      text,
      colors,
      problems,
      changes,
      selections,
      tab,
      muted: deps.themeVar("--openidea-fg-muted"),
      accent: deps.themeVar("--openidea-accent"),
      border: deps.themeVar("--openidea-border"),
      ink: deps.themeVar("--openidea-fg"),
      error: deps.themeVar("--openidea-danger"),
      warning: deps.themeVar("--openidea-warning"),
      weak: deps.themeVar("--openidea-info"),
      added: deps.themeVar("--openidea-change-added"),
      modified: deps.themeVar("--openidea-change-modified"),
      deleted: deps.themeVar("--openidea-change-deleted"),
      dragging: !!drag,
    });
    if (missing) void load(missing[0], missing[1]);
  }

  async function load(from: number, to: number): Promise<void> {
    const key = `${from}:${to}`;
    if (loading.has(key)) return;
    loading.add(key);
    const target = view ? view.version : 0;
    const gen = generation;
    try {
      for (const [a, b] of chunks(from, to)) {
        const lines = await editor.highlights(a, b);
        if (gen !== generation) return;
        lines.forEach((spans, i) => colors.set(a + i, spans));
      }
    } finally {
      loading.delete(key);
    }
    if (gen === generation && view && view.version === target) redraw();
  }

  /** The rows every line takes: read after a burst of layout changes settles. */
  function scheduleRows(): void {
    if (rowsScheduled) return;
    rowsScheduled = true;
    deps.delay(() => {
      rowsScheduled = false;
      void syncRows();
    }, ROWS_GAP);
  }

  async function syncRows(): Promise<void> {
    if (!editor.wrapped) return;
    if (rowsBusy) {
      rowsAgain = true;
      return;
    }
    rowsBusy = true;
    const model = rows;
    const gen = generation;
    try {
      for (const [from, to] of chunks(0, model.lineCount)) {
        const counts = await editor.wrapped(from, to);
        if (gen !== generation || model !== rows) return;
        setWrapped(model, from, counts);
        if (counts === null) break; // no soft wrap: every line is one row
      }
    } finally {
      rowsBusy = false;
    }
    if (rowsAgain) {
      rowsAgain = false;
      scheduleRows();
      return;
    }
    redraw();
  }

  async function syncMarkers(): Promise<void> {
    const gen = generation;
    const [p, c, s] = await Promise.all([
      editor.problems?.() ?? [],
      editor.changes?.() ?? [],
      editor.selections?.() ?? [],
    ]);
    if (gen !== generation) return;
    problems = p;
    changes = c;
    selections = s;
    redraw();
  }

  async function reload(): Promise<void> {
    generation++;
    const gen = generation;
    const target = await editor.get();
    if (gen !== generation) return;
    colors = new Map();
    text = [];
    problems = [];
    changes = [];
    selections = [];
    rowsAgain = false;
    if (!target) {
      view = null;
      rows = createRows(0);
      return redraw();
    }
    const doc = await editor.document.get();
    if (gen !== generation) return;
    text = doc.text.split("\n");
    tab = target.tabSize ?? 1;
    view = Object.assign(await editor.viewport(), { version: target.version });
    rows = createRows(Math.max(target.lineCount, text.length));
    setFolds(rows, (await editor.folded?.()) ?? []);
    redraw();
    void syncRows();
    void syncMarkers();
  }

  editor.onTarget(() => void reload());
  editor.document.onChange((doc) => {
    text = doc.text.split("\n");
    if (view) view.version = doc.version;
    if (text.length !== rows.lineCount) {
      rows = resizeRows(rows, text.length);
      scheduleRows();
    }
    redraw();
  });
  editor.onViewport((v) => {
    view = Object.assign(v, { version: view ? view.version : 0 });
    if (v.lineCount !== rows.lineCount) {
      rows = resizeRows(rows, v.lineCount);
      scheduleRows();
    }
    redraw();
  });
  editor.onHighlights(({ fromLine, toLine }) => {
    for (const k of [...colors.keys()]) if (k >= fromLine && k < toLine) colors.delete(k);
    redraw();
  });
  editor.onProblems?.((p) => {
    problems = p;
    redraw();
  });
  editor.onChanges?.((c) => {
    changes = c;
    redraw();
  });
  editor.onSelections?.((s) => {
    selections = s;
    redraw();
  });
  editor.onLayout?.(({ folded, softWrap }) => {
    setFolds(rows, folded);
    if (softWrap) scheduleRows();
    else setWrapped(rows, 0, null);
    redraw();
  });
  deps.onThemeChange(redraw);
  deps.observeResize(redraw);

  function scrollToFrameTop(frameTop: number): void {
    if (!view) return;
    void editor.scrollTo(frameTopToLine(layout(view, canvas.clientHeight, rows), frameTop, rows));
  }

  canvas.addEventListener("pointerdown", (e) => {
    if (!view) return;
    const { top, height } = layout(view, canvas.clientHeight, rows);
    const grab = e.offsetY >= top && e.offsetY <= top + height ? e.offsetY - top : height / 2;
    drag = { grab };
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic pointers (tests) have no capture; dragging still works.
    }
    scrollToFrameTop(e.offsetY - grab);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (drag) scrollToFrameTop(e.offsetY - drag.grab);
  });
  const stop = () => {
    drag = null;
    redraw();
  };
  canvas.addEventListener("pointerup", stop);
  canvas.addEventListener("pointercancel", stop);
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      void editor.scrollBy(e.deltaY);
    },
    { passive: false },
  );

  void reload();
}

if (typeof document !== "undefined" && typeof window !== "undefined") {
  const canvas = document.getElementById("map");
  const editor = window.openidea?.editor;
  if (canvas instanceof HTMLCanvasElement && editor) {
    start({
      canvas,
      editor,
      themeVar,
      raf: (fn) => requestAnimationFrame(fn),
      delay: (fn, ms) => {
        setTimeout(fn, ms);
      },
      observeResize: (fn) => {
        new ResizeObserver(fn).observe(canvas);
      },
      onThemeChange: (fn) => window.openidea?.onThemeChange(fn),
      dpr: () => window.devicePixelRatio || 1,
    });
  }
}
