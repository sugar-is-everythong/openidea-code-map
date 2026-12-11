/**
 * The panel's effective configuration: what the plugin's wasm side pushes as
 * `{ op: "config", config }`, normalized so a page on an older host — which
 * never hears from the plugin — keeps drawing exactly as it did before.
 * Keys mirror `settings.schema.json`; the numeric bounds enforced here must
 * stay in sync with `src/lib.rs` (the schema itself cannot declare them
 * before plugin API 1.21).
 */

export type LargeFileMode = "degrade" | "hide";
export type LensAnchor = "top-right" | "middle-right" | "bottom-right";

export interface Config {
  enabled: boolean;
  pixelsPerRow: number;
  realVisualRows: boolean;
  largeFileLimit: number;
  largeFileMode: LargeFileMode;
  showHoverLens: boolean;
  hoverLensLines: number;
  hoverLensAnchor: LensAnchor;
  hoverLensWidth: number;
  hoverLensGap: number;
}

export const DEFAULT_CONFIG: Config = {
  enabled: true,
  pixelsPerRow: 3,
  realVisualRows: true,
  largeFileLimit: 50000,
  largeFileMode: "degrade",
  showHoverLens: true,
  hoverLensLines: 9,
  hoverLensAnchor: "top-right",
  hoverLensWidth: 360,
  hoverLensGap: 160,
};

function bool(v: unknown, fallback: boolean): boolean {
  return v === true || v === false ? v : fallback;
}

function int(v: unknown, fallback: number, min: number, max: number): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}

/** Clamps every field of a (possibly partial, hostile) payload onto the defaults. */
export function normalizeConfig(raw: unknown, base: Config = DEFAULT_CONFIG): Config {
  if (typeof raw !== "object" || raw === null) return base;
  const r = raw as Record<string, unknown>;
  return {
    enabled: bool(r.enabled, base.enabled),
    pixelsPerRow: int(r.pixelsPerRow, base.pixelsPerRow, 2, 6),
    realVisualRows: bool(r.realVisualRows, base.realVisualRows),
    largeFileLimit: int(r.largeFileLimit, base.largeFileLimit, 0, 500_000),
    largeFileMode: oneOf(r.largeFileMode, ["degrade", "hide"] as const, base.largeFileMode),
    showHoverLens: bool(r.showHoverLens, base.showHoverLens),
    hoverLensLines: int(r.hoverLensLines, base.hoverLensLines, 5, 21),
    hoverLensAnchor: oneOf(r.hoverLensAnchor, ["top-right", "middle-right", "bottom-right"] as const, base.hoverLensAnchor),
    hoverLensWidth: int(r.hoverLensWidth, base.hoverLensWidth, 200, 640),
    hoverLensGap: int(r.hoverLensGap, base.hoverLensGap, 0, 400),
  };
}
