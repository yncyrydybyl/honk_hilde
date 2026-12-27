import { describe, expect, it } from "vitest";
import { replay, runBots } from "../src";

describe("Pfeffer never makes a van unwinnable by herself", () => {
  it("across 1000 seeds and bot crews she always leaves a blocked cell by the next night", () => {
    let luredOrEscaped = 0;
    for (let seed = 1; seed <= 1000; seed++) {
      const crew = 1 + (seed % 4);
      const g = runBots({ crew, days: 6, seed, attendance: 0.6 });
      const r = replay(g.st.van, g.events);
      let catAt = -2;
      for (const l of r.log) {
        if (l.id !== "" && l.fx.some((f) => f.t === "lure")) catAt = -1; // lured by a placement
        if (l.id !== "" || !l.fx.some((f) => f.t === "day") || l.fx.some((f) => f.t === "end")) continue;
        const moved = l.fx.find((f) => f.t === "catMove" || f.t === "catEscape" || f.t === "lure");
        // she was on a cell last night: tonight she must move, escape or hop into a basket (never stay put)
        if (catAt >= 0) expect(moved, `seed ${seed}`).toBeDefined();
        if (moved?.t === "catMove" || moved?.t === "catEscape") catAt = moved.to;
        else if (moved?.t === "lure") catAt = -1;
        else if (catAt === -2) catAt = -1; // first night with no cat on a cell
      }
      if (r.st.cat.mode === "van") expect(r.st.grid[r.st.cat.at]).toBe(0);
      if (r.st.ended?.kind === "honk") expect(r.st.cat.mode).toBe("dashboard");
      if (r.st.cat.lured + r.st.cat.escapes > 0) luredOrEscaped++;
    }
    expect(luredOrEscaped).toBeGreaterThan(800);
  }, 60_000);
});
