/**
 * Balance targets from GAME.md §5.2, pinned. Greedy bot crews, 6-day van, 500 fixed seeds.
 * Fixed seeds make these deterministic; the margins are the safety net for future rule changes.
 */
import { describe, expect, it } from "vitest";
import { listLength, runBots } from "../src";

const SEEDS = 500;

function stats(crew: number, attendance: number, seeds = SEEDS) {
  let finished = 0, early = 0, jams = 0, cat = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    const r = runBots({ crew, days: 6, seed, attendance });
    if (r.finishedDay >= 0) finished++;
    if (r.finishedDay >= 0 && r.finishedDay < 2) early++;
    if (r.stuckRun >= 2) jams++;
    if (r.st.cat.lured + r.st.cat.escapes > 0) cat++;
  }
  return { finished: finished / seeds, early: early / seeds, jams: jams / seeds, cat: cat / seeds };
}

describe("balance (GAME.md §5.2)", () => {
  for (const crew of [1, 2, 4, 8]) {
    it(`crew ${crew} at 60% attendance finishes in 60-90% of vans; no jams; the cat matters`, () => {
      const s = stats(crew, 0.6);
      expect(s.finished, `finish rate crew ${crew}`).toBeGreaterThanOrEqual(0.6);
      expect(s.finished, `finish rate crew ${crew}`).toBeLessThanOrEqual(0.9);
      expect(s.jams).toBeLessThanOrEqual(0.05);
      expect(s.cat).toBeGreaterThanOrEqual(0.8);
    }, 120_000);
  }
  it("a crew of 8 with 100% attendance does not finish before day 2 in more than 10% of vans", () => {
    expect(stats(8, 1, 200).early).toBeLessThanOrEqual(0.1);
  }, 120_000);
  it("bigger crews never get a shorter list than a crew of 1", () => {
    for (let c = 2; c <= 8; c++) expect(listLength(c, 0)).toBeGreaterThanOrEqual(listLength(1, 0));
  });
});
