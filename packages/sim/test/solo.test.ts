import { describe, expect, it } from "vitest";
import {
  applyEvent, bestMove, dayStart, dailySeed, dailyStars, dailyVanStars, garageAnyFit, garagePlace, levelOf, MEDALS, MEDAL_IDS, newDailyVan, newGarage,
  newSolo, replay, runBots, SOLO_DAYS, SOLO_ME, soloFerdl, soloNextDay, soloNote, soloPlace, soloStuck, stateHash, vanMedals, jammed,
  PIECES, type Garage,
} from "../src";
import { A, blank, curb, place, put, row } from "./util";

describe("Practice Move", () => {
  it("a day is one tray refill; the whole van is replayable from its events", () => {
    const { solo } = newSolo(5);
    expect(solo.st.day).toBe(0);
    for (let k = 0; k < 3; k++) {
      const m = bestMove(solo.st, SOLO_ME)!;
      expect("slot" in m.src || "curb" in m.src).toBe(true);
      if ("slot" in m.src) soloPlace(solo, m.src, m.x, m.y);
      else soloPlace(solo, m.src, m.x, m.y);
    }
    // three placements, at least one of them possibly from the curb: the day advances when the tray is used up
    while (solo.st.day === 0 && !soloStuck(solo)) {
      const m = bestMove(solo.st, SOLO_ME);
      if (!m) break;
      soloPlace(solo, m.src, m.x, m.y);
    }
    expect(solo.st.day).toBe(1);
    expect(stateHash(replay(solo.van, solo.events, undefined).st)).not.toBe(0);
  });
  it("plays to an end (honk or second trip) with a greedy player", () => {
    let honks = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const { solo } = newSolo(seed);
      let guard = 0;
      while (!solo.st.ended && guard++ < 200) {
        const m = bestMove(solo.st, SOLO_ME);
        if (m) soloPlace(solo, m.src, m.x, m.y);
        else if (jammed(solo.st, SOLO_ME) && !solo.st.used[SOLO_ME]?.ferdl) {
          const box = Object.values(solo.st.pieces).find((p) => PIECES[p.kind].box && !p.strapped);
          if (box) soloFerdl(solo, box.cells[0]! % 8, Math.floor(box.cells[0]! / 8));
          else soloNextDay(solo);
        } else soloNextDay(solo);
      }
      expect(solo.st.ended).not.toBeNull();
      expect(solo.st.day).toBeLessThanOrEqual(SOLO_DAYS);
      if (solo.st.ended?.kind === "honk") honks++;
      // the solo log replays to the same state
      expect(stateHash(replay(solo.van, solo.events, dayStart(solo.van, solo.st.day)).st)).toBe(stateHash(solo.st));
    }
    expect(honks).toBeGreaterThan(10);
  });
  it("notes work in solo", () => {
    const { solo } = newSolo(1);
    soloNote(solo, { cells: [[0, 0]], preset: "lure_cat" });
    expect(solo.st.notes[SOLO_ME]?.preset).toBe("lure_cat");
  });
  it("Daily Van: one seed per UTC date", () => {
    expect(dailySeed("2026-12-27")).toBe(dailySeed("2026-12-27"));
    expect(dailySeed("2026-12-27")).not.toBe(dailySeed("2026-12-28"));
    const a = newDailyVan("2026-12-27").solo, b = newDailyVan("2026-12-27").solo;
    expect(stateHash(a.st)).toBe(stateHash(b.st));
  });
});

describe("Practice Garage", () => {
  it("refills 3 boxes when all are used, scores cells and lines, ends when nothing fits", () => {
    const g = newGarage(3);
    expect(g.tray.length).toBe(3);
    expect(garagePlace(g, 0, 9, 9)).toBeNull();
    let moves = 0;
    while (!g.over && moves < 2000) {
      const slot = g.tray.findIndex((k) => k);
      let done = false;
      for (let s = 0; s < 3 && !done; s++)
        for (let y = 0; y < 8 && !done; y++)
          for (let x = 0; x < 8 && !done; x++) if (garagePlace(g, s, x, y)) { done = true; moves++; }
      expect(done || g.over).toBe(true);
      expect(slot).toBeGreaterThanOrEqual(0);
    }
    expect(g.over).toBe(true);
    expect(garageAnyFit(g)).toBe(false);
    expect(g.score).toBeGreaterThan(20);
  });
  it("is deterministic per seed", () => {
    const play = (seed: number) => {
      const g: Garage = newGarage(seed);
      for (let i = 0; i < 30 && !g.over; i++)
        outer: for (let s = 0; s < 3; s++) for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if (garagePlace(g, s, x, y)) break outer;
      return JSON.stringify(g);
    };
    expect(play(4)).toBe(play(4));
    expect(play(4)).not.toBe(play(5));
  });
  it("a full line clears and scores the line bonus", () => {
    const g = newGarage(1);
    for (let x = 0; x < 7; x++) g.grid[x] = 1;
    g.tray = ["b1", "b4", "b4"];
    const fx = garagePlace(g, 0, 7, 0)!;
    expect(fx.some((f) => f.t === "strap")).toBe(true);
    expect(g.score).toBe(1 + 10);
    expect(g.grid.slice(0, 8).every((c) => c === 0)).toBe(true);
  });
});

describe("medals and stars", () => {
  it("every medal has an icon and EN/DE names", () => {
    expect(MEDALS.map((m) => m.id)).toEqual([...MEDAL_IDS]);
    for (const m of MEDALS) expect(m.icon && m.en && m.de).toBeTruthy();
  });
  it("derives medals from the replay", () => {
    const st = blank({ crew: 2 });
    st.cat = { mode: "van", at: 7 * 8, basket: -1, lured: 0, escapes: 0 };
    curb(st, "L0", "basket", 0);
    curb(st, "L1", "teapot", 1);
    applyEvent(st, place(st.van, A, 0, { curb: "L0" }, 1, 7));
    put(st, row(7).filter((i) => ![56, 57, 58].includes(i)));
    applyEvent(st, place(st.van, A, 0, { curb: "L1" }, 0, 7));
    const m = vanMedals(st, A);
    expect(m).toEqual(expect.arrayContaining(["first_klonk", "first_strap", "cat_whisperer", "dashboard_cat"]));
    expect(m).not.toContain("honk_honk");
    expect(vanMedals(st, "@nobody:x")).toEqual([]);
    expect(vanMedals(st, A, 2)).toContain("gerda_too");
    expect(dailyStars(st, A)).toBe(3);
    expect(dailyStars(st, "@nobody:x")).toBe(0);
  });
  it("honk medals, early bird and every day", () => {
    const g = runBots({ crew: 2, days: 7, seed: 3, attendance: 1 });
    expect(g.st.ended?.kind).toBe("honk");
    const me = "@bot0:honk.test";
    const m = vanMedals(g.st, me);
    expect(m).toContain("honk_honk");
    expect(m.includes("early_bird")).toBe(g.st.ended!.day < 6);
    expect(m.includes("every_day")).toBe(g.st.players[me]!.days.length >= 5);
  });
  it("Daily Van stars and the level", () => {
    const st = blank({ crew: 1 });
    expect(dailyVanStars(st)).toBe(0);
    st.packed = st.packed.map((_, i) => i < st.packed.length / 2);
    expect(dailyVanStars(st)).toBe(1);
    st.ended = { kind: "honk", day: 3, ts: 0 };
    expect(dailyVanStars(st)).toBe(2);
    st.players[A] = { ...st.players[A]!, dashboard: 1 } as never;
    expect(dailyVanStars(st)).toBe(3);
    expect([0, 1, 5].map(levelOf)).toEqual([1, 2, 6]);
  });
});
