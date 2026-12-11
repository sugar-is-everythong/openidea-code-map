/**
 * The editor-panel half of the IDE's frame bridge (`window.openidea`), which
 * the IDE injects before the page's scripts. Shapes follow the host's ops:
 * `src/features/plugins/views/WebView.tsx` and `frame-bridge.js`.
 *
 * The members added after API 1.10 are optional: an older IDE does not answer
 * them, and the map then draws without that layer.
 */

export interface DocumentState {
  version: number;
  text: string;
}

/** The group's file, or null when the group shows no text editor. */
export interface EditorTarget {
  path: string;
  language: string;
  version: number;
  lineCount: number;
  /** API 1.19: the width the editor gives a tab. */
  tabSize?: number;
}

/** 0-based, fractional lines; pixels for the scroll geometry. */
export interface EditorViewport {
  firstLine: number;
  lastLine: number;
  lineCount: number;
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}

/** One coloured run of a line; columns are UTF-16 code units. */
export interface HighlightSpan {
  from: number;
  to: number;
  color: string;
}

/** One problem of the marker bar (API 1.19): 0-based lines. */
export interface EditorProblem {
  line: number;
  /** The last line the problem covers (`line` for most). */
  lastLine: number;
  severity: "error" | "warning" | "weakWarning";
}

/** A fold (API 1.19): the line that stays visible and the last one it hides. */
export interface EditorFold {
  fromLine: number;
  toLine: number;
}

/** A VCS change of the lane beside the line numbers (API 1.19): 0-based lines. */
export interface EditorChange {
  line: number;
  /** The last changed line; `line` for a deletion, marked above that line. */
  lastLine: number;
  kind: "added" | "modified" | "deleted";
}

/** A position (API 1.19): 0-based line, UTF-16 column. */
export interface EditorPosition {
  line: number;
  column: number;
}

/** A selection (API 1.19); the caret is one whose `anchor` equals `head`. */
export interface EditorSelection {
  anchor: EditorPosition;
  head: EditorPosition;
}

/** What `onLayout` hears (API 1.19). */
export interface EditorLayout {
  folded: EditorFold[];
  softWrap: boolean;
}

export interface EditorBridge {
  get(): Promise<EditorTarget | null>;
  onTarget(fn: (target: EditorTarget | null) => void): void;
  document: {
    get(): Promise<DocumentState>;
    onChange(fn: (state: DocumentState) => void): void;
  };
  viewport(): Promise<EditorViewport>;
  onViewport(fn: (viewport: EditorViewport) => void): void;
  /** Scrolls so that (fractional) `line` is at the top of the visible area. */
  scrollTo(line: number): Promise<void>;
  scrollBy(pixels: number): Promise<void>;
  /** Syntax colours of `[fromLine, toLine)`, at most 2000 lines per call. */
  highlights(fromLine: number, toLine: number): Promise<HighlightSpan[][]>;
  onHighlights(fn: (range: { fromLine: number; toLine: number }) => void): void;
  /** API 1.19: the marker bar's problems. */
  problems?(): Promise<EditorProblem[]>;
  onProblems?(fn: (problems: EditorProblem[]) => void): void;
  /** API 1.19: the folds, and the rows each line takes once soft wrap splits it. */
  folded?(): Promise<EditorFold[]>;
  /** Rows of `[fromLine, toLine)`, at most 2000; 0 for folded-away lines, null without soft wrap. */
  wrapped?(fromLine: number, toLine: number): Promise<number[] | null>;
  onLayout?(fn: (layout: EditorLayout) => void): void;
  /** API 1.19: the caret and selections, the main one first. */
  selections?(): Promise<EditorSelection[]>;
  onSelections?(fn: (selections: EditorSelection[]) => void): void;
  /** API 1.19: the VCS changes beside the line numbers. */
  changes?(): Promise<EditorChange[]>;
  onChanges?(fn: (changes: EditorChange[]) => void): void;
}

export interface FrameTheme {
  dark: boolean;
  vars: Readonly<Record<string, string>>;
}

export interface OpenideaBridge {
  readonly theme: FrameTheme | null;
  onThemeChange(fn: (theme: FrameTheme) => void): void;
  /** The plugin's wasm code (only when it ships a component). */
  postMessage?(raw: string): void;
  onMessage?(fn: (raw: string) => void): void;
  /** Only present in an editor panel (`?openidea=editor-panel`). */
  editor?: EditorBridge;
  /** Only present in an overlay (`?openidea=overlay`). */
  overlay?: {
    get(): Promise<{ anchor: string; width: number; height: number }>;
    /** Anchors are the nine workbench positions; sizes clamp to 40–800 and the window. */
    place(args: { anchor?: string; width?: number; height?: number }): Promise<{ anchor: string; width: number; height: number }>;
  };
}

/** A theme colour as the IDE resolved it, e.g. `rgb(122, 130, 141)`. */
export function themeVar(name: string): string {
  return window.openidea?.theme?.vars[name] ?? "";
}
