import { describe, expect, it } from "vitest";
import type { EditorChange, EditorProblem, EditorSelection, HighlightSpan } from "./bridge";
import { createRows, layout, setFolds, setWrapped, type RowModel, type ViewState } from "./map";
import { paint } from "./render";
import { fakeCtx } from "./testing";

const MUTED = "rgb(120, 120, 120)";
const ACCENT = "rgb(80, 140, 220)";
const BORDER = "rgb(38, 40, 44)";
const INK = "rgb(220, 222, 226)";
const EDGE = { x: 119, y: 0, w: 1, h: 300, style: BORDER, alpha: 1 };

const view = (over: Partial<ViewState> = {}): ViewState => ({
  firstLine: 0,
  lastLine: 1,
  lineCount: 1,
  scrollTop: 0,
  scrollHeight: 2,
  clientHeight: 2,
  version: 1,
  ...over,
});

function input(over: Partial<Parameters<typeof paint>[1]> = {}) {
  return {
    W: 120,
    H: 300,
    l: layout(view(), 300),
    rows: null as RowModel | null,
    text: ["hello world"],
    colors: new Map<number, HighlightSpan[]>(),
    problems: [] as EditorProblem[],
    changes: [] as EditorChange[],
    selections: [] as EditorSelection[],
    tab: 1,
    muted: MUTED,
    accent: ACCENT,
    border: BORDER,
    ink: INK,
    error: "rgb(219, 86, 86)",
    warning: "rgb(220, 167, 57)",
    weak: "rgb(110, 140, 170)",
    added: "rgb(60, 160, 90)",
    modified: "rgb(70, 130, 200)",
    deleted: "rgb(150, 150, 155)",
    dragging: false,
    ...over,
  };
}

describe("paint", () => {
  it("only clears and draws the right edge without a view", () => {
    const ctx = fakeCtx();
    expect(paint(ctx, input({ l: null }))).toBeNull();
    expect(ctx.clears).toEqual([[0, 0, 120, 300]]);
    expect(ctx.fills).toEqual([EDGE]);
  });

  it("draws faint word blocks past the change lane and reports missing colours", () => {
    const ctx = fakeCtx();
    expect(paint(ctx, input())).toEqual([0, 1]);
    expect(ctx.fills.filter((f) => f.alpha === 0.16)).toEqual([
      { x: 3, y: 0, w: 5, h: 2.5, style: MUTED, alpha: 0.16 },
      { x: 9, y: 0, w: 5, h: 2.5, style: MUTED, alpha: 0.16 },
    ]);
    expect(ctx.fills[0]).toEqual(EDGE);
  });

  it("draws coloured spans muted to token alpha and skips grey ones", () => {
    const ctx = fakeCtx();
    const colors = new Map<number, HighlightSpan[]>([
      [0, [
        { from: 0, to: 5, color: "rgb(200, 60, 60)" },
        { from: 6, to: 11, color: "rgb(120, 122, 124)" },
      ]],
    ]);
    expect(paint(ctx, input({ colors }))).toBeNull();
    expect(ctx.fills).toContainEqual({ x: 3, y: 0, w: 5, h: 2.5, style: "rgb(200, 60, 60)", alpha: 0.7 });
    expect(ctx.fills.some((f) => f.style === "rgb(120, 122, 124)")).toBe(false);
  });

  it("counts a tab as the columns the editor gives it", () => {
    const ctx = fakeCtx();
    const colors = new Map<number, HighlightSpan[]>([[0, [{ from: 1, to: 4, color: "rgb(200, 60, 60)" }]]]);
    paint(ctx, input({ text: ["\tfoo"], colors, tab: 4 }));
    expect(ctx.fills.filter((f) => f.alpha === 0.16)).toEqual([{ x: 7, y: 0, w: 3, h: 2.5, style: MUTED, alpha: 0.16 }]);
    expect(ctx.fills).toContainEqual({ x: 7, y: 0, w: 3, h: 2.5, style: "rgb(200, 60, 60)", alpha: 0.7 });
  });

  it("stretches every row by the configured pixels per row", () => {
    const ctx = fakeCtx();
    paint(ctx, input({ px: 5, colors: new Map([[0, []]]) }));
    expect(ctx.fills.filter((f) => f.style === MUTED)).toEqual([
      { x: 3, y: 0, w: 5, h: 4.5, style: MUTED, alpha: 0.16 },
      { x: 9, y: 0, w: 5, h: 4.5, style: MUTED, alpha: 0.16 },
    ]);
  });

  it("leaves only the lanes, the frame and the marker bands when degraded", () => {
    const ctx = fakeCtx();
    const colors = new Map<number, HighlightSpan[]>([[0, [{ from: 0, to: 5, color: "rgb(200, 60, 60)" }]]]);
    expect(paint(ctx, input({ degrade: true, colors, problems: [{ line: 0, lastLine: 0, severity: "error" }] }))).toBeNull();
    expect(ctx.fills.filter((f) => f.style === MUTED || f.style === "rgb(200, 60, 60)")).toEqual([]);
    expect(ctx.fills.some((f) => f.style === "rgb(219, 86, 86)")).toBe(true);
  });

  it("draws a wrapped line as tall as its rows and skips a hidden one", () => {
    const rows = createRows(3);
    setWrapped(rows, 0, [1, 3, 1]);
    const ctx = fakeCtx();
    paint(ctx, input({ rows, text: ["a", "b", "c"], colors: new Map([[0, []], [1, []], [2, []]]), l: layout(view({ lineCount: 3, lastLine: 3 }), 300, rows) }));
    expect(ctx.fills.filter((f) => f.style === MUTED)).toEqual([
      { x: 3, y: 0, w: 1, h: 2.5, style: MUTED, alpha: 0.16 },
      { x: 3, y: 3, w: 1, h: 8.5, style: MUTED, alpha: 0.16 },
      { x: 3, y: 12, w: 1, h: 2.5, style: MUTED, alpha: 0.16 },
    ]);
  });

  it("leaves a folded-away line out of the map", () => {
    const rows = createRows(3);
    setFolds(rows, [{ fromLine: 0, toLine: 1 }]);
    const ctx = fakeCtx();
    const l = layout(view({ lineCount: 3, lastLine: 3 }), 300, rows);
    const colors = new Map<number, HighlightSpan[]>([[0, []], [2, []]]);
    expect(paint(ctx, input({ rows, text: ["a", "b", "c"], l, colors }))).toBeNull();
    expect(ctx.fills.filter((f) => f.style === MUTED)).toHaveLength(2);
  });

  it("marks the VCS changes in the left lane", () => {
    const ctx = fakeCtx();
    const changes: EditorChange[] = [
      { line: 0, lastLine: 0, kind: "added" },
      { line: 1, lastLine: 1, kind: "modified" },
      { line: 2, lastLine: 2, kind: "deleted" },
    ];
    const l = layout(view({ lineCount: 4, lastLine: 4 }), 300);
    paint(ctx, input({ l, text: ["a", "b", "c", "d"], changes }));
    expect(ctx.fills.filter((f) => f.x === 0 && f.w === 3)).toEqual([
      { x: 0, y: 0, w: 3, h: 3, style: "rgb(60, 160, 90)", alpha: 1 },
      { x: 0, y: 3, w: 3, h: 3, style: "rgb(70, 130, 200)", alpha: 1 },
      { x: 0, y: 5, w: 3, h: 2, style: "rgb(150, 150, 155)", alpha: 1 },
    ]);
  });

  it("marks problems in the right lane and lets an error win", () => {
    const ctx = fakeCtx();
    const problems: EditorProblem[] = [
      { line: 0, lastLine: 0, severity: "error" },
      { line: 0, lastLine: 0, severity: "weakWarning" },
      { line: 1, lastLine: 2, severity: "warning" },
    ];
    const l = layout(view({ lineCount: 4, lastLine: 4 }), 300);
    paint(ctx, input({ l, text: ["a", "b", "c", "d"], problems }));
    const lane = ctx.fills.filter((f) => f.x === 116);
    expect(lane).toEqual([
      { x: 116, y: 0, w: 3, h: 3, style: "rgb(110, 140, 170)", alpha: 1 },
      { x: 116, y: 3, w: 3, h: 6, style: "rgb(220, 167, 57)", alpha: 1 },
      { x: 116, y: 0, w: 3, h: 3, style: "rgb(219, 86, 86)", alpha: 1 },
    ]);
  });

  it("draws the caret as a bar and a selection as the text it covers", () => {
    const caret = fakeCtx();
    paint(caret, input({ selections: [{ anchor: { line: 0, column: 6 }, head: { line: 0, column: 6 } }] }));
    expect(caret.fills).toContainEqual({ x: 9, y: 0, w: 1, h: 3, style: INK, alpha: 1 });
    const held = fakeCtx();
    const l = layout(view({ lineCount: 3, lastLine: 3 }), 300);
    paint(held, input({ l, text: ["one", "two", "three"], selections: [{ anchor: { line: 0, column: 1 }, head: { line: 2, column: 3 } }] }));
    expect(held.fills.filter((f) => f.alpha === 0.35)).toEqual([
      { x: 4, y: 0, w: 2, h: 3, style: ACCENT, alpha: 0.35 },
      { x: 3, y: 3, w: 3, h: 3, style: ACCENT, alpha: 0.35 },
      { x: 3, y: 6, w: 3, h: 3, style: ACCENT, alpha: 0.35 },
    ]);
  });

  it("marks the visible area with a translucent block, stronger while dragging", () => {
    const calm = fakeCtx();
    paint(calm, input());
    expect(calm.fills).toHaveLength(4);
    expect(calm.fills[0]).toEqual(EDGE);
    expect(calm.fills.at(-1)).toEqual({ x: 0, y: 0, w: 120, h: 4, style: ACCENT, alpha: 0.1 });
    const held = fakeCtx();
    paint(held, input({ dragging: true }));
    expect(held.fills.at(-1)).toEqual({ x: 0, y: 0, w: 120, h: 4, style: ACCENT, alpha: 0.2 });
    expect(held.globalAlpha).toBe(1);
  });

  it("reports the missing slice of a long file", () => {
    const ctx = fakeCtx();
    const colors = new Map<number, HighlightSpan[]>();
    for (let i = 0; i < 60; i++) colors.set(i, []);
    const l = layout(view({ lineCount: 1000, lastLine: 10, scrollHeight: 2000, clientHeight: 300 }), 300);
    expect(paint(ctx, input({ l, text: Array(1000).fill("x"), colors }))).toEqual([60, 100]);
  });
});
