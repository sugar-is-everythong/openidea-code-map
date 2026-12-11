/**
 * The lens page: the overlay (`[[contributes.overlays]] id = "code-lens"`) the
 * panel drives through the plugin's wasm side, which forwards the panel's
 * `lens-show` payload verbatim. It sees nothing of the IDE itself: lines, trims
 * and syntax spans all arrive in the message.
 *
 * Layout trick: the frame is as wide as `width + gap`, the card only `width`,
 * and the gap on the frame's right edge stays transparent — so with a
 * right-side anchor the card lands beside the minimap strip instead of over
 * the editor's corner. The frame is also as tall as the host allows and the
 * card slides inside it to the pointer's height (payload `y`), which is how
 * the lens follows the mouse without a host round-trip per move.
 */
import type { HighlightSpan } from "./bridge";

interface LensItem {
  line: number;
  text: string;
  trim: number;
  isFocus: boolean;
  spans?: HighlightSpan[];
}

interface LensMessage {
  op?: string;
  fileName?: string;
  focusLine?: number;
  anchor?: string;
  width?: number;
  gap?: number;
  y?: number;
  items?: LensItem[];
}

const ANCHORS = ["top-right", "middle-right", "bottom-right"] as const;
const ROW_H = 18;
/** Max overlay frame height (host clamp) — the room the card slides through. */
const FOLLOW_H = 800;
/** Panel-viewport y → overlay-frame y: the panel starts under the editor tab
 * bar, the frame at titlebar + padding. Theme-dependent; off by a few px. */
const Y_CAL = 26;
const card = document.getElementById("card");
const headerEl = document.getElementById("header");
const linesEl = document.getElementById("lines");
let placed = { anchor: "", width: 0, height: 0 };

/** Colored runs address raw UTF-16 columns; `trim` columns were cut from the line's start. */
function appendColoredText(container: HTMLElement, text: string, trim: number, spans: HighlightSpan[]): void {
  if (!text) {
    container.textContent = " ";
    return;
  }
  let cursor = 0;
  const maxEnd = trim + text.length;
  for (const span of spans) {
    const from = Math.max(trim, span.from) - trim;
    const to = Math.min(maxEnd, span.to) - trim;
    if (to <= cursor || from >= text.length) continue;
    if (from > cursor) container.appendChild(document.createTextNode(text.slice(cursor, from)));
    const seg = document.createElement("span");
    seg.style.color = span.color;
    seg.textContent = text.slice(Math.max(cursor, from), to);
    container.appendChild(seg);
    cursor = Math.max(cursor, to);
  }
  if (cursor < text.length) container.appendChild(document.createTextNode(text.slice(cursor)));
}

function renderHeader(msg: LensMessage): void {
  if (!headerEl) return;
  headerEl.textContent = "";
  if (msg.fileName) {
    const name = document.createElement("span");
    name.textContent = msg.fileName;
    headerEl.appendChild(name);
  }
  const at = document.createElement("b");
  at.textContent = `L${Math.max(0, msg.focusLine ?? 0) + 1}`;
  headerEl.appendChild(at);
}

function renderLines(items: LensItem[]): void {
  if (!linesEl) return;
  linesEl.textContent = "";
  for (const item of items) {
    const row = document.createElement("div");
    row.className = item.isFocus ? "row focus" : "row";
    const ln = document.createElement("span");
    ln.className = "ln";
    ln.textContent = String(item.line + 1);
    const code = document.createElement("span");
    code.className = "code";
    const spans = Array.isArray(item.spans) ? item.spans : [];
    if (spans.length) appendColoredText(code, item.text ?? "", item.trim || 0, spans);
    else code.textContent = item.text || " ";
    row.append(ln, code);
    linesEl.appendChild(row);
  }
}

/** Slide the card so the focus row sits at the pointer (payload y, panel space). */
function positionCard(items: LensItem[], y: number): void {
  if (!card) return;
  const idx = Math.max(0, items.findIndex((it) => it.isFocus));
  const centerIn = 1 + (headerEl?.offsetHeight || 0) + idx * ROW_H + ROW_H / 2;
  const cardH = card.offsetHeight || centerIn * 2;
  const max = Math.max(0, window.innerHeight - cardH - 4);
  card.style.top = `${Math.min(max, Math.max(4, Math.round(y + Y_CAL - centerIn)))}px`;
}

async function resize(msg: LensMessage, items: LensItem[]): Promise<void> {
  if (!card || !window.openidea?.overlay) return;
  const width = Math.min(640, Math.max(200, Math.round(msg.width || 360)));
  const gap = Math.min(400, Math.max(0, Math.round(msg.gap || 0)));
  card.style.width = `${width}px`;
  const follow = typeof msg.y === "number" && Number.isFinite(msg.y);
  // Following needs a tall frame pinned to the top; the card then moves by CSS alone.
  const anchor = follow ? "top-right" : (ANCHORS as readonly string[]).includes(msg.anchor || "") ? msg.anchor! : "top-right";
  const height = follow
    ? FOLLOW_H
    : Math.min(720, Math.max(64, (headerEl?.offsetHeight || 0) + items.length * ROW_H + 8));
  if (placed.anchor === anchor && placed.width === width + gap && placed.height === height) {
    if (follow) positionCard(items, msg.y!);
    return;
  }
  placed = { anchor, width: width + gap, height };
  try {
    await window.openidea.overlay.place({ anchor, width: width + gap, height });
  } catch {
    // A host without overlay placement keeps the declared frame; the card still shows.
  }
  if (follow) positionCard(items, msg.y!);
  else card.style.top = "0px";
}

window.openidea?.onMessage?.((raw) => {
  let msg: LensMessage | null = null;
  try {
    msg = JSON.parse(raw) as LensMessage;
  } catch {
    return;
  }
  if (!msg || msg.op !== "lens-show" || !Array.isArray(msg.items)) return;
  renderHeader(msg);
  renderLines(msg.items);
  void resize(msg, msg.items);
});
