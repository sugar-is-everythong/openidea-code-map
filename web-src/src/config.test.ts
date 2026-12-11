import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, normalizeConfig } from "./config";

describe("normalizeConfig", () => {
  it("falls back to the base for anything not an object", () => {
    expect(normalizeConfig(null)).toEqual(DEFAULT_CONFIG);
    expect(normalizeConfig("nope")).toEqual(DEFAULT_CONFIG);
    expect(normalizeConfig(7)).toEqual(DEFAULT_CONFIG);
  });

  it("clamps numbers onto their ranges", () => {
    const c = normalizeConfig({
      pixelsPerRow: 99,
      largeFileLimit: -5,
      hoverLensLines: 2,
      hoverLensWidth: 100,
      hoverLensGap: 999,
    });
    expect(c.pixelsPerRow).toBe(6);
    expect(c.largeFileLimit).toBe(0);
    expect(c.hoverLensLines).toBe(5);
    expect(c.hoverLensWidth).toBe(200);
    expect(c.hoverLensGap).toBe(400);
  });

  it("parses numeric strings and ignores junk", () => {
    const c = normalizeConfig({ pixelsPerRow: "4", hoverLensLines: "abc", enabled: "yes" });
    expect(c.pixelsPerRow).toBe(4);
    expect(c.hoverLensLines).toBe(DEFAULT_CONFIG.hoverLensLines);
    expect(c.enabled).toBe(true);
  });

  it("keeps whitelisted enums and drops the rest", () => {
    expect(normalizeConfig({ largeFileMode: "hide" }).largeFileMode).toBe("hide");
    expect(normalizeConfig({ largeFileMode: "nuke" }).largeFileMode).toBe("degrade");
    expect(normalizeConfig({ hoverLensAnchor: "bottom-right" }).hoverLensAnchor).toBe("bottom-right");
    expect(normalizeConfig({ hoverLensAnchor: "left" }).hoverLensAnchor).toBe("top-right");
  });

  it("layers a partial payload over a base", () => {
    const base = { ...DEFAULT_CONFIG, enabled: false };
    const c = normalizeConfig({ hoverLensWidth: 500 }, base);
    expect(c.enabled).toBe(false);
    expect(c.hoverLensWidth).toBe(500);
  });
});
