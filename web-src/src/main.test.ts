import { describe, expect, it } from "vitest";
import type {
  DocumentState,
  EditorBridge,
  EditorChange,
  EditorFold,
  EditorProblem,
  EditorSelection,
  EditorTarget,
  EditorViewport,
  HighlightSpan,
} from "./bridge";
import { start, type CanvasLike, type PointerLike, type WheelLike } from "./main";
import { fakeCtx } from "./testing";

const TARGET: EditorTarget = { path: "/p/a.rs", language: "rust", version: 7, lineCount: 100, tabSize: 4 };
const VIEWPORT: EditorViewport = {
  firstLine: 0,
  lastLine: 10,
  lineCount: 100,
  scrollTop: 0,
  scrollHeight: 1000,
  clientHeight: 200,
};
const SPAN: HighlightSpan = { from: 0, to: 2, color: "rgb(200, 60, 60)" };
const PALETTE: Record<string, string> = {
  "--openidea-fg-muted": "rgb(120, 120, 120)",
  "--openidea-border": "rgb(38, 40, 44)",
  "--openidea-fg": "rgb(220, 222, 226)",
  "--openidea-danger": "rgb(219, 86, 86)",
  "--openidea-warning": "rgb(220, 167, 57)",
  "--openidea-info": "rgb(110, 140, 170)",
  "--openidea-change-added": "rgb(60, 160, 90)",
  "--openidea-change-modified": "rgb(70, 130, 200)",
  "--openidea-change-deleted": "rgb(150, 150, 155)",
};

interface Pending {
  from: number;
  to: number;
  resolve: (spans: HighlightSpan[][]) => void;
}

function harness(
  opts: { manual?: boolean; height?: number; lines?: number; api?: boolean; softWrap?: boolean; bridge?: boolean } = {},
) {
  const lines = opts.lines ?? 100;
  const modern = opts.api !== false;
  const log: string[] = [];
  const pending: Pending[] = [];
  const highlightCalls: Array<[number, number]> = [];
  const wrappedCalls: Array<[number, number]> = [];
  const scrollCalls: number[] = [];
  const scrollByCalls: number[] = [];
  const captures: number[] = [];
  const sent: Array<Record<string, unknown>> = [];
  const messageHandlers: Array<(raw: string) => void> = [];
  const handlers = {
    target: [] as Array<(t: EditorTarget | null) => void>,
    change: [] as Array<(s: DocumentState) => void>,
    viewport: [] as Array<(v: EditorViewport) => void>,
    highlights: [] as Array<(r: { fromLine: number; toLine: number }) => void>,
    problems: [] as Array<(p: EditorProblem[]) => void>,
    changes: [] as Array<(c: EditorChange[]) => void>,
    selections: [] as Array<(s: EditorSelection[]) => void>,
    layout: [] as Array<(l: { folded: EditorFold[]; softWrap: boolean }) => void>,
  };
  let target: EditorTarget | null = { ...TARGET, lineCount: lines };
  let doc: DocumentState = { version: 7, text: Array(lines).fill("fn main() {}").join("\n") };
  let viewport: EditorViewport = { ...VIEWPORT, lineCount: lines };
  let problems: EditorProblem[] = [];
  let changes: EditorChange[] = [];
  let selections: EditorSelection[] = [];
  let folds: EditorFold[] = [];
  let softWrap = opts.softWrap ?? false;
  let rows: number[] | null = null;
  let captureThrows = false;
  let wheelOpts: { passive: boolean } | null = null;

  const base: EditorBridge = {
    get: async () => {
      log.push("get");
      return target;
    },
    onTarget: (fn) => handlers.target.push(fn),
    document: {
      get: async () => {
        log.push("document.get");
        return doc;
      },
      onChange: (fn) => handlers.change.push(fn),
    },
    viewport: async () => {
      log.push("viewport");
      return viewport;
    },
    onViewport: (fn) => handlers.viewport.push(fn),
    scrollTo: async (line) => {
      scrollCalls.push(line);
    },
    scrollBy: async (px) => {
      scrollByCalls.push(px);
    },
    highlights: (from, to) => {
      log.push(`highlights:${from}:${to}`);
      highlightCalls.push([from, to]);
      const spans = () => Array.from({ length: to - from }, () => [SPAN]);
      if (opts.manual) return new Promise<HighlightSpan[][]>((resolve) => pending.push({ from, to, resolve }));
      return Promise.resolve(spans());
    },
    onHighlights: (fn) => handlers.highlights.push(fn),
  };
  const editor: EditorBridge = modern
    ? {
        ...base,
        problems: async () => {
          log.push("problems");
          return problems;
        },
        onProblems: (fn) => handlers.problems.push(fn),
        folded: async () => {
          log.push("folded");
          return folds;
        },
        wrapped: (from, to) => {
          log.push(`wrapped:${from}:${to}`);
          wrappedCalls.push([from, to]);
          if (!softWrap) return Promise.resolve(null);
          const counts = rows ?? Array.from({ length: to - from }, () => 1);
          return Promise.resolve(counts.slice(from, to));
        },
        onLayout: (fn) => handlers.layout.push(fn),
        selections: async () => {
          log.push("selections");
          return selections;
        },
        onSelections: (fn) => handlers.selections.push(fn),
        changes: async () => {
          log.push("changes");
          return changes;
        },
        onChanges: (fn) => handlers.changes.push(fn),
      }
    : base;

  const ctx = fakeCtx();
  const listeners = new Map<string, Array<(e: PointerLike | WheelLike) => void>>();
  const canvas: CanvasLike = {
    clientWidth: 120,
    clientHeight: opts.height ?? 300,
    width: 0,
    height: 0,
    getContext: () => ctx,
    setPointerCapture: (id) => {
      if (captureThrows) throw new Error("synthetic pointer");
      captures.push(id);
    },
    addEventListener: ((type: string, fn: (e: PointerLike | WheelLike) => void, o?: { passive: boolean }) => {
      if (type === "wheel") wheelOpts = o ?? null;
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
    }) as CanvasLike["addEventListener"],
  };

  const queue: Array<() => void> = [];
  const timeouts: Array<() => void> = [];
  let resizeFn = () => {};
  let themeFn = () => {};
  const deps = {
    canvas,
    editor,
    themeVar: (n: string) => PALETTE[n] ?? "rgb(80, 140, 220)",
    raf: (fn: () => void) => {
      queue.push(fn);
    },
    delay: (fn: () => void) => {
      timeouts.push(fn);
    },
    observeResize: (fn: () => void) => {
      resizeFn = fn;
    },
    onThemeChange: (fn: () => void) => {
      themeFn = fn;
    },
    dpr: () => 1,
    ...(opts.bridge
      ? {
          postMessage: (raw: string) => {
            sent.push(JSON.parse(raw) as Record<string, unknown>);
          },
          onMessage: (fn: (raw: string) => void) => {
            messageHandlers.push(fn);
          },
        }
      : {}),
  };

  const tick = () => new Promise((r) => setTimeout(r, 0));
  const flush = () => {
    for (let i = 0; queue.length && i < 100; i++) queue.shift()!();
  };
  async function settle() {
    await tick();
    flush();
    await tick();
    flush();
  }
  const emit = (type: string, e: PointerLike | WheelLike) => {
    for (const fn of listeners.get(type) ?? []) fn(e);
  };

  return {
    ctx,
    log,
    pending,
    sent,
    sendConfig: (config: Record<string, unknown>) => {
      for (const fn of messageHandlers) fn(JSON.stringify({ op: "config", config }));
    },
    highlightCalls,
    wrappedCalls,
    scrollCalls,
    scrollByCalls,
    captures,
    handlers,
    queue,
    flush,
    settle,
    tick,
    emit,
    start: () => start(deps),
    setTarget: (t: EditorTarget | null) => {
      target = t;
    },
    wheelOpts: () => wheelOpts,
    setCaptureThrows: (v: boolean) => {
      captureThrows = v;
    },
    resize: () => resizeFn(),
    theme: () => themeFn(),
    runTimeouts: async () => {
      for (const fn of timeouts.splice(0)) fn();
      await settle();
    },
    setMarkers: (m: { problems?: EditorProblem[]; changes?: EditorChange[]; selections?: EditorSelection[]; folds?: EditorFold[]; softWrap?: boolean; rows?: number[] }) => {
      if (m.problems) problems = m.problems;
      if (m.changes) changes = m.changes;
      if (m.selections) selections = m.selections;
      if (m.folds) folds = m.folds;
      if (m.rows) rows = m.rows;
      if (m.softWrap !== undefined) softWrap = m.softWrap;
    },
    resolvePending: () => {
      for (const p of pending.splice(0)) p.resolve(Array.from({ length: p.to - p.from }, () => [SPAN]));
    },
  };
}

describe("start", () => {
  it("reads target, document and viewport in order, then colours the slice", async () => {
    const h = harness();
    h.start();
    await h.settle();
    expect(h.log.slice(0, 3)).toEqual(["get", "document.get", "viewport"]);
    expect(h.highlightCalls).toEqual([[0, 100]]);
    expect(h.ctx.transforms[0]).toEqual([1, 0, 0, 1, 0, 0]);
    expect(h.ctx.fills.some((f) => f.style === SPAN.color)).toBe(true);
  });

  it("reads the markers of a new file", async () => {
    const h = harness();
    h.start();
    await h.settle();
    expect(h.log).toContain("problems");
    expect(h.log).toContain("changes");
    expect(h.log).toContain("selections");
    expect(h.log).toContain("folded");
    expect(h.wrappedCalls).toEqual([[0, 100]]);
  });

  it("draws without the API 1.19 calls an older host does not answer", async () => {
    const h = harness({ api: false });
    h.start();
    await h.settle();
    expect(h.log.filter((l) => /problems|changes|selections|wrapped|folded/.test(l))).toEqual([]);
    expect(h.ctx.fills.some((f) => f.style === SPAN.color)).toBe(true);
    h.emit("pointerdown", { offsetY: 5, pointerId: 1 });
    expect(h.scrollCalls.length).toBe(1);
  });

  it("clears the map when the group shows no editor", async () => {
    const h = harness();
    h.start();
    await h.settle();
    h.setMarkers({
      problems: [{ line: 1, lastLine: 1, severity: "error" }],
      changes: [{ line: 1, lastLine: 1, kind: "modified" }],
      selections: [{ anchor: { line: 1, column: 0 }, head: { line: 1, column: 0 } }],
    });
    for (const fn of h.handlers.problems) fn([{ line: 1, lastLine: 1, severity: "error" }]);
    for (const fn of h.handlers.changes) fn([{ line: 1, lastLine: 1, kind: "modified" }]);
    for (const fn of h.handlers.selections) fn([{ anchor: { line: 1, column: 0 }, head: { line: 1, column: 0 } }]);
    await h.settle();
    expect(h.ctx.fills.some((f) => f.style === "rgb(219, 86, 86)")).toBe(true);
    h.ctx.fills.length = 0;
    h.setTarget(null);
    for (const fn of h.handlers.target) fn(null);
    await h.settle();
    expect(h.ctx.fills).toEqual([{ x: 119, y: 0, w: 1, h: 300, style: "rgb(38, 40, 44)", alpha: 1 }]);
    expect(h.ctx.clears.at(-1)).toEqual([0, 0, 120, 300]);
    h.emit("pointerdown", { offsetY: 50, pointerId: 1 });
    expect(h.scrollCalls).toEqual([]);
  });

  it("follows the caret and the VCS lane as the editor reports them", async () => {
    const h = harness();
    h.start();
    await h.settle();
    h.ctx.fills.length = 0;
    for (const fn of h.handlers.selections) fn([{ anchor: { line: 4, column: 3 }, head: { line: 4, column: 3 } }]);
    for (const fn of h.handlers.changes) fn([{ line: 4, lastLine: 6, kind: "added" }]);
    await h.settle();
    expect(h.ctx.fills).toContainEqual({ x: 6, y: 12, w: 1, h: 3, style: "rgb(220, 222, 226)", alpha: 1 });
    expect(h.ctx.fills).toContainEqual({ x: 0, y: 12, w: 3, h: 9, style: "rgb(60, 160, 90)", alpha: 1 });
  });

  it("applies a fold at once and reads the wrapped rows after the layout settles", async () => {
    const h = harness({ lines: 20, softWrap: true, height: 120 });
    h.start();
    await h.settle();
    h.wrappedCalls.length = 0;
    h.setMarkers({ folds: [{ fromLine: 2, toLine: 9 }] });
    for (const fn of h.handlers.layout) fn({ folded: [{ fromLine: 2, toLine: 9 }], softWrap: true });
    expect(h.wrappedCalls).toEqual([]);
    await h.runTimeouts();
    expect(h.wrappedCalls).toEqual([[0, 20]]);
  });

  it("stops reading rows when soft wrap turns off", async () => {
    const h = harness({ lines: 20, softWrap: true });
    h.start();
    await h.settle();
    h.wrappedCalls.length = 0;
    for (const fn of h.handlers.layout) fn({ folded: [], softWrap: false });
    await h.runTimeouts();
    expect(h.wrappedCalls).toEqual([]);
  });

  it("refetches only the invalidated range", async () => {
    const h = harness();
    h.start();
    await h.settle();
    h.highlightCalls.length = 0;
    for (const fn of h.handlers.highlights) fn({ fromLine: 10, toLine: 20 });
    await h.settle();
    expect(h.highlightCalls).toEqual([[10, 20]]);
  });

  it("fetches a long slice in bridge-sized chunks and dedupes in-flight loads", async () => {
    const h = harness({ manual: true, lines: 5000, height: 10000 });
    h.start();
    await h.settle();
    expect(h.highlightCalls).toEqual([[0, 2000]]);
    h.resize();
    await h.settle();
    expect(h.highlightCalls).toEqual([[0, 2000]]);
    h.resolvePending();
    await h.settle();
    expect(h.highlightCalls).toEqual([
      [0, 2000],
      [2000, 3334],
    ]);
    h.resolvePending();
    await h.settle();
    expect(h.highlightCalls).toEqual([
      [0, 2000],
      [2000, 3334],
    ]);
    expect(h.pending).toEqual([]);
  });

  it("drops a load that finishes after an edit bumped the version", async () => {
    const h = harness({ manual: true });
    h.start();
    await h.settle();
    expect(h.pending.length).toBe(1);
    for (const fn of h.handlers.change) fn({ version: 8, text: "a\nb" });
    expect(h.queue.length).toBe(1);
    h.resolvePending();
    await h.tick();
    expect(h.queue.length).toBe(1);
    h.flush();
    await h.settle();
    expect(h.highlightCalls).toEqual([[0, 100]]);
    expect(h.pending).toEqual([]);
  });

  it("keeps the document version across viewport updates", async () => {
    const h = harness({ manual: true });
    h.start();
    await h.settle();
    for (const fn of h.handlers.viewport) fn({ ...VIEWPORT, scrollTop: 100 });
    h.resolvePending();
    await h.tick();
    expect(h.queue.length).toBe(1);
  });

  it("swaps the text on change, keeping colours until the host invalidates them", async () => {
    const h = harness();
    h.start();
    await h.settle();
    h.ctx.fills.length = 0;
    for (const fn of h.handlers.change) fn({ version: 9, text: "x\ny\nz" });
    await h.settle();
    expect(h.ctx.fills.filter((f) => f.alpha === 0.16)).toEqual([
      { x: 3, y: 0, w: 1, h: 2.5, style: "rgb(120, 120, 120)", alpha: 0.16 },
      { x: 3, y: 3, w: 1, h: 2.5, style: "rgb(120, 120, 120)", alpha: 0.16 },
      { x: 3, y: 6, w: 1, h: 2.5, style: "rgb(120, 120, 120)", alpha: 0.16 },
    ]);
    for (const fn of h.handlers.highlights) fn({ fromLine: 0, toLine: 3 });
    await h.settle();
    expect(h.highlightCalls.at(-1)).toEqual([0, 3]);
  });

  it("drags the frame from inside, and stops on pointerup", async () => {
    const h = harness({ lines: 1000 });
    h.start();
    await h.settle();
    h.emit("pointerdown", { offsetY: 5, pointerId: 3 });
    expect(h.captures).toEqual([3]);
    expect(h.scrollCalls.at(-1)).toBe(0);
    h.emit("pointermove", { offsetY: 145, pointerId: 3 });
    expect(h.scrollCalls.at(-1)).toBeCloseTo((140 / 270) * 990, 6);
    h.emit("pointerup", { offsetY: 145, pointerId: 3 });
    const n = h.scrollCalls.length;
    h.emit("pointermove", { offsetY: 200, pointerId: 3 });
    expect(h.scrollCalls.length).toBe(n);
  });

  it("centres the viewport when pressed outside the frame", async () => {
    const h = harness({ lines: 1000 });
    h.start();
    await h.settle();
    h.emit("pointerdown", { offsetY: 200, pointerId: 1 });
    expect(h.scrollCalls.at(-1)).toBeCloseTo((185 / 270) * 990, 6);
  });

  it("drags even when pointer capture is unavailable, and stops on cancel", async () => {
    const h = harness({ lines: 1000 });
    h.setCaptureThrows(true);
    h.start();
    await h.settle();
    h.emit("pointerdown", { offsetY: 5, pointerId: 9 });
    expect(h.scrollCalls.length).toBe(1);
    h.emit("pointercancel", { offsetY: 5, pointerId: 9 });
    h.emit("pointermove", { offsetY: 100, pointerId: 9 });
    expect(h.scrollCalls.length).toBe(1);
  });

  it("scrolls the editor on wheel without scrolling the panel", async () => {
    const h = harness();
    h.start();
    await h.settle();
    let prevented = 0;
    h.emit("wheel", {
      deltaY: 120,
      preventDefault: () => {
        prevented++;
      },
    });
    expect(h.scrollByCalls).toEqual([120]);
    expect(prevented).toBe(1);
    expect(h.wheelOpts()).toEqual({ passive: false });
  });

  it("redraws on theme change and resize, coalesced per frame", async () => {
    const h = harness();
    h.start();
    await h.settle();
    h.theme();
    h.theme();
    expect(h.queue.length).toBe(1);
    h.flush();
    h.resize();
    expect(h.queue.length).toBe(1);
  });

  const mutedYs = (ctx: ReturnType<typeof fakeCtx>) => [
    ...new Set(ctx.fills.filter((f) => f.style === "rgb(120, 120, 120)").map((f) => f.y)),
  ].sort((a, b) => a - b);

  it("announces ready, then redraws at the configured pixels per row", async () => {
    const h = harness({ bridge: true });
    h.start();
    await h.settle();
    expect(h.sent[0]).toEqual({ op: "ready" });
    expect(mutedYs(h.ctx)[1]).toBe(3);
    h.ctx.fills.length = 0;
    h.sendConfig({ pixelsPerRow: 6 });
    await h.settle();
    expect(mutedYs(h.ctx)[1]).toBe(6);
  });

  it("opens the lens on a resting pointer and closes it on leave", async () => {
    const h = harness({ bridge: true });
    h.start();
    await h.settle();
    h.sent.length = 0;
    h.emit("pointermove", { offsetY: 12, pointerId: 1 });
    await h.runTimeouts();
    const show = h.sent.find((m) => m.op === "lens-show") as unknown as {
      focusLine: number;
      fileName: string;
      anchor: string;
      width: number;
      gap: number;
      y: number;
      items: Array<{ line: number; isFocus: boolean }>;
    };
    expect(show.focusLine).toBe(4);
    expect(show.fileName).toBe("a.rs");
    expect(show.anchor).toBe("top-right");
    expect(show.width).toBe(360);
    expect(show.gap).toBe(160);
    expect(show.y).toBe(12);
    expect(show.items).toHaveLength(9);
    expect(show.items[4].isFocus).toBe(true);
    h.emit("pointerleave", { offsetY: 0, pointerId: 1 });
    expect(h.sent.some((m) => m.op === "lens-hide")).toBe(true);
  });

  it("slides the open lens with the pointer", async () => {
    const h = harness({ bridge: true });
    h.start();
    await h.settle();
    h.sent.length = 0;
    h.emit("pointermove", { offsetY: 12, pointerId: 1 });
    await h.runTimeouts();
    expect(h.sent.filter((m) => m.op === "lens-show")).toHaveLength(1);
    h.sent.length = 0;
    h.emit("pointermove", { offsetY: 42, pointerId: 1 });
    await h.settle();
    const next = h.sent.filter((m) => m.op === "lens-show");
    expect(next).toHaveLength(1);
    expect(next[0]!.y).toBe(42);
    expect(next[0]!.focusLine).toBe(14);
    h.sent.length = 0;
    h.emit("pointermove", { offsetY: 43, pointerId: 1 }); // same line, <3px drift: no resend
    await h.settle();
    expect(h.sent.filter((m) => m.op === "lens-show")).toHaveLength(0);
  });

  it("only degrades a large file and restores the colours below the limit", async () => {
    const h = harness({ bridge: true, lines: 60 });
    h.start();
    await h.settle();
    h.sent.length = 0;
    h.ctx.fills.length = 0;
    h.sendConfig({ largeFileLimit: 10 });
    await h.settle();
    expect(h.ctx.fills.filter((f) => f.style === "rgb(120, 120, 120)" || f.style === SPAN.color)).toEqual([]);
    h.emit("pointermove", { offsetY: 12, pointerId: 1 });
    await h.runTimeouts();
    expect(h.sent.some((m) => m.op === "lens-show")).toBe(false);
    expect(h.sent).toEqual([]); // the panel never asks the host to unmount itself
    h.sendConfig({ largeFileLimit: 0 });
    await h.settle();
    expect(h.ctx.fills.some((f) => f.style === SPAN.color)).toBe(true);
    expect(h.sent).toEqual([]);
  });

  it("stops asking for rows when real visual rows is off, and refetches on", async () => {
    const h = harness({ bridge: true, softWrap: true });
    h.start();
    await h.settle();
    expect(h.wrappedCalls).toEqual([[0, 100]]);
    h.sendConfig({ realVisualRows: false });
    await h.settle();
    expect(h.wrappedCalls).toEqual([[0, 100]]);
    h.sendConfig({ realVisualRows: true });
    await h.runTimeouts();
    expect(h.wrappedCalls.length).toBe(2);
  });
});
