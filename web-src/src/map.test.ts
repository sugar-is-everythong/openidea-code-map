import { describe, expect, it } from "vitest";
import type { ViewState } from "./map";
import {
  CHUNK,
  chunks,
  columnX,
  createRows,
  frameTopToLine,
  isGrey,
  layout,
  lineToRow,
  resizeRows,
  rowToLine,
  setFolds,
  setWrapped,
  visibleSlice,
} from "./map";

const view = (over: Partial<ViewState> = {}): ViewState => ({
  firstLine: 0,
  lastLine: 10,
  lineCount: 100,
  scrollTop: 0,
  scrollHeight: 1000,
  clientHeight: 200,
  version: 1,
  ...over,
});

/** Ten lines, of which the third one wraps into four rows. */
function wrappedRows(): ReturnType<typeof createRows> {
  const m = createRows(10);
  setWrapped(m, 0, [1, 1, 4, 1, 1, 1, 1, 1, 1, 1]);
  return m;
}

describe("layout", () => {
  it("is zeroed without a view", () => {
    expect(layout(null, 300)).toEqual({
      H: 300,
      offset: 0,
      top: 0,
      height: 0,
      range: 1,
      visible: 0,
      L: 1,
      vRows: 0,
      total: 1,
      px: 3,
    });
  });

  it("does not slide a map shorter than the panel", () => {
    const l = layout(view({ lineCount: 100 }), 300);
    expect(l.offset).toBe(0);
    expect(l.top).toBe(0);
    expect(l.height).toBe(30);
    expect(l.range).toBe(270);
    expect(l.L).toBe(100);
  });

  it("slides a tall map with the scroll position", () => {
    const tall = { lineCount: 1000, scrollHeight: 2000, clientHeight: 300, lastLine: 10 };
    expect(layout(view({ ...tall, scrollTop: 0, firstLine: 0 }), 300)).toMatchObject({ offset: 0, top: 0, range: 270 });
    const mid = layout(view({ ...tall, scrollTop: 850, firstLine: 495, lastLine: 505 }), 300);
    expect(mid.offset).toBe(1350);
    expect(mid.top).toBe(135);
    const end = layout(view({ ...tall, scrollTop: 1700, firstLine: 990, lastLine: 1000 }), 300);
    expect(end.offset).toBe(2700);
    expect(end.top).toBe(270);
    expect(end.top + end.height).toBe(300);
  });

  it("clamps the scroll progress and the scrollable span", () => {
    const tall = { lineCount: 1000, scrollHeight: 2000, clientHeight: 300 };
    expect(layout(view({ ...tall, scrollTop: -50 }), 300).offset).toBe(0);
    expect(layout(view({ ...tall, scrollTop: 99999 }), 300).offset).toBe(2700);
    expect(layout(view({ scrollHeight: 200, clientHeight: 200, scrollTop: 0 }), 300).offset).toBe(0);
  });

  it("handles an empty visible span and fractional lines", () => {
    const none = layout(view({ firstLine: 5, lastLine: 5 }), 300);
    expect(none.visible).toBe(0);
    expect(none.height).toBe(0);
    expect(none.range).toBe(300);
    const frac = layout(view({ firstLine: 10.5, lastLine: 20.25 }), 300);
    expect(frac.visible).toBeCloseTo(9.75);
    expect(frac.height).toBeCloseTo(29.25);
    expect(frac.top).toBeCloseTo(31.5);
  });

  it("measures the frame in rows when the file wraps", () => {
    const l = layout(view({ lineCount: 10, firstLine: 2, lastLine: 3, scrollHeight: 1000, clientHeight: 200 }), 300, wrappedRows());
    expect(l.top).toBeCloseTo(6);
    expect(l.height).toBeCloseTo(12);
    expect(l.vRows).toBeCloseTo(4);
    expect(l.total).toBe(13);
    expect(l.range).toBeCloseTo(13 * 3 - 12);
  });
});

describe("frameTopToLine", () => {
  const l = layout(view({ lineCount: 1000, scrollHeight: 2000, clientHeight: 300 }), 300);

  it("maps the ends of the travel to the ends of the file", () => {
    expect(frameTopToLine(l, 0)).toBe(0);
    expect(frameTopToLine(l, l.range)).toBe(990);
    expect(frameTopToLine(l, l.range / 2)).toBe(495);
  });

  it("clamps outside the travel and is monotonic", () => {
    expect(frameTopToLine(l, -10)).toBe(0);
    expect(frameTopToLine(l, 10000)).toBe(990);
    expect(frameTopToLine(l, 100)).toBeLessThan(frameTopToLine(l, 200));
  });

  it("round-trips a consistent viewport", () => {
    const mid = layout(
      view({ lineCount: 1000, scrollHeight: 2000, clientHeight: 300, scrollTop: 850, firstLine: 495, lastLine: 505 }),
      300,
    );
    expect(frameTopToLine(mid, mid.top)).toBeCloseTo(495);
  });

  it("lands on the wrapped line the press is inside", () => {
    const m = wrappedRows();
    const short = layout(view({ lineCount: 10, firstLine: 0, lastLine: 1, scrollHeight: 2000, clientHeight: 300 }), 300, m);
    expect(short.range).toBeCloseTo((13 - 1) * 3);
    expect(frameTopToLine(short, 3, m)).toBeCloseTo(1);
    expect(frameTopToLine(short, 6, m)).toBeCloseTo(2);
    expect(frameTopToLine(short, 12, m)).toBeCloseTo(2.5);
    expect(frameTopToLine(short, short.range, m)).toBeCloseTo(9);
  });
});

describe("visibleSlice", () => {
  it("covers the panel and clamps to the text", () => {
    expect(visibleSlice(0, 300, 1000)).toEqual({ first: 0, last: 100 });
    expect(visibleSlice(850, 300, 1000)).toEqual({ first: 283, last: 384 });
    expect(visibleSlice(1700, 300, 1000)).toEqual({ first: 566, last: 667 });
    expect(visibleSlice(0, 300, 10)).toEqual({ first: 0, last: 10 });
  });

  it("covers the rows the panel shows", () => {
    const m = wrappedRows();
    expect(visibleSlice(0, 12, 10, m)).toEqual({ first: 0, last: 3 });
    expect(visibleSlice(0, 18, 10, m)).toEqual({ first: 0, last: 3 });
    expect(visibleSlice(0, 21, 10, m)).toEqual({ first: 0, last: 4 });
    expect(visibleSlice(6, 9, 10, m)).toEqual({ first: 2, last: 3 });
  });
});

describe("rows", () => {
  it("starts with one row per line", () => {
    const m = createRows(10);
    expect(m.total).toBe(10);
    expect(m.prefix[4]).toBe(4);
    expect(lineToRow(m, 4)).toBe(4);
    expect(rowToLine(m, 4)).toBe(4);
    expect(createRows(0).total).toBe(0);
  });

  it("counts the rows a wrapped line takes", () => {
    const m = wrappedRows();
    expect(m.total).toBe(13);
    expect(lineToRow(m, 2)).toBe(2);
    expect(lineToRow(m, 2.5)).toBe(4);
    expect(lineToRow(m, 3)).toBe(6);
    expect(rowToLine(m, 4)).toBeCloseTo(2.5);
    expect(rowToLine(m, 6)).toBe(3);
    expect(rowToLine(m, 99)).toBe(10);
  });

  it("counts no rows for the lines a fold hides", () => {
    const m = createRows(6);
    setFolds(m, [{ fromLine: 1, toLine: 3 }]);
    expect(Array.from(m.rows)).toEqual([1, 1, 0, 0, 1, 1]);
    expect(m.total).toBe(4);
    expect(lineToRow(m, 3)).toBe(2);
    expect(rowToLine(m, 2)).toBe(4);
    setFolds(m, []);
    expect(m.total).toBe(6);
  });

  it("keeps the wrapped rows of a line a fold uncovered", () => {
    const m = createRows(5);
    setWrapped(m, 0, [1, 1, 4, 1, 1]);
    setFolds(m, [{ fromLine: 1, toLine: 3 }]);
    expect(m.total).toBe(3);
    setFolds(m, []);
    expect(m.total).toBe(8);
    expect(Array.from(m.rows)).toEqual([1, 1, 4, 1, 1]);
  });

  it("returns to one row per line when soft wrap turns off", () => {
    const m = wrappedRows();
    setWrapped(m, 0, null);
    expect(m.total).toBe(10);
    expect(Array.from(m.base)).toEqual(new Array(10).fill(1));
  });

  it("fills only the rows it was asked about", () => {
    const m = createRows(5);
    setWrapped(m, 2, [3, 3]);
    expect(Array.from(m.base)).toEqual([1, 1, 3, 3, 1]);
  });

  it("keeps what it knows when the document changes length", () => {
    const m = createRows(4);
    setWrapped(m, 0, [1, 5, 1, 1]);
    setFolds(m, [{ fromLine: 0, toLine: 1 }]);
    const grown = resizeRows(m, 6);
    expect(Array.from(grown.base)).toEqual([1, 5, 1, 1, 1, 1]);
    expect(Array.from(grown.rows)).toEqual([1, 0, 1, 1, 1, 1]);
    expect(grown.total).toBe(5);
    const shrunk = resizeRows(m, 2);
    expect(Array.from(shrunk.base)).toEqual([1, 5]);
    expect(shrunk.folds).toEqual([{ fromLine: 0, toLine: 1 }]);
  });
});

describe("chunks", () => {
  it("splits at the bridge limit", () => {
    expect(chunks(0, 5000)).toEqual([
      [0, CHUNK],
      [CHUNK, 2 * CHUNK],
      [2 * CHUNK, 5000],
    ]);
    expect(chunks(0, 100)).toEqual([[0, 100]]);
    expect(chunks(3, 3)).toEqual([]);
  });
});

describe("isGrey", () => {
  it("treats a channel spread below 24 as grey", () => {
    expect(isGrey("rgb(100, 100, 123)")).toBe(true);
    expect(isGrey("rgb(100, 100, 124)")).toBe(false);
    expect(isGrey("rgba(10, 20, 30, 0.5)")).toBe(true);
    expect(isGrey("rgb(255, 0, 0)")).toBe(false);
    expect(isGrey("#aabbcc")).toBe(false);
    expect(isGrey("")).toBe(false);
  });
});

describe("columnX", () => {
  it("expands tabs to the width the editor gives them", () => {
    expect(columnX("\tfoo", 0, 4)).toBe(0);
    expect(columnX("\tfoo", 1, 4)).toBe(4);
    expect(columnX("\tfoo", 4, 4)).toBe(7);
    expect(columnX("  \tx", 3, 4)).toBe(6);
    expect(columnX("\tx", 1, 1)).toBe(1);
    expect(columnX("\tx", 9, 4)).toBe(5);
  });
});
