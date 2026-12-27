import { describe, expect, it } from "vitest";
import { anchorFits, anchorOf } from "../src/render/anchor";

describe("renderer anchors", () => {
  it("finds the anchor of a whole piece", () => {
    expect(anchorOf("b2h", [62, 63])).toEqual([6, 7]);
    expect(anchorOf("bl3b", [55, 62, 63])).toEqual([6, 6]);
  });

  it("drops a stale anchor after a race gives the uid to another piece", () => {
    // B's optimistic bl3b at (6,6) bounced; A's b2h at (6,7) got the same uid on replay
    const stale = { kind: "bl3b" as const, at: [6, 6] as [number, number] };
    expect(anchorFits(stale, "b2h", [62, 63])).toBe(false);
    // same kind, other place: a whole piece only fits its own anchor
    expect(anchorFits({ kind: "b2h", at: [6, 6] }, "b2h", [62, 63])).toBe(false);
    expect(anchorFits({ kind: "b2h", at: [6, 7] }, "b2h", [62, 63])).toBe(true);
  });

  it("keeps the anchor of a piece cut by a strap", () => {
    // bl3b at (6,6) after row 7 was strapped: only cell 55 is left
    expect(anchorFits({ kind: "bl3b", at: [6, 6] }, "bl3b", [55])).toBe(true);
  });
});
