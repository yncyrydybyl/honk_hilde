import { describe, expect, it } from "vitest";
import {
  applyEvent, BOX_KINDS, cellsAt, curbPerDay, dayOf, dayStart, deal, deliveriesOn, FURN_KINDS, fits, fitsAnywhere, furniturePool,
  hash32, idx, isBox, lastDeliveryDay, lineTp, listLength, makeList, moverOf, newVan, PIECES, replay, rollTo, Rng, stateHash,
  vanDays, type GameEv, type PieceKind,
} from "../src";
import { A, B, blank, C, col, curb, ferdl, mkVan, note, place, put, row, T0, tsOn } from "./util";

const ev1 = (st: ReturnType<typeof blank>, e: GameEv) => {
  const out = applyEvent(st, e);
  return out[out.length - 1]!;
};

describe("rng", () => {
  it("is deterministic and well spread", () => {
    const a = new Rng(7), b = new Rng(7);
    const xs = Array.from({ length: 1000 }, () => a.next());
    expect(xs).toEqual(Array.from({ length: 1000 }, () => b.next()));
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
    expect(mean).toBeGreaterThan(0.45);
    expect(mean).toBeLessThan(0.55);
  });
  it("hash32 depends on every part and on part boundaries", () => {
    expect(hash32("a", 1)).toBe(hash32("a", 1));
    expect(hash32("a", 1)).not.toBe(hash32("a", 2));
    expect(hash32("ab", "c")).not.toBe(hash32("a", "bc"));
  });
  it("weighted never picks a zero weight", () => {
    const r = new Rng(1);
    for (let i = 0; i < 500; i++) expect(r.weighted([0, 3, 0, 1])).not.toBe(0);
  });
});

describe("pieces", () => {
  it("has every kind from GAME.md with a normalised shape", () => {
    expect(BOX_KINDS.length).toBe(26);
    expect(FURN_KINDS.length).toBe(16);
    for (const k of Object.keys(PIECES) as PieceKind[]) {
      const d = PIECES[k];
      expect(Math.min(...d.cells.map((c) => c[0]))).toBe(0);
      expect(Math.min(...d.cells.map((c) => c[1]))).toBe(0);
      expect(new Set(d.cells.map((c) => c.join())).size).toBe(d.cells.length);
    }
    expect(PIECES.clock.cells.length).toBe(4);
    expect(PIECES.clock.h).toBe(4);
    expect(PIECES.basket.w).toBe(2);
    expect(PIECES.piano.cells.length).toBe(6);
    expect(isBox("b4")).toBe(true);
    expect(isBox("sofa_l")).toBe(false);
  });
  it("box orientations are all different shapes (no rotation, each orientation is its own kind)", () => {
    const sig = (k: PieceKind) => PIECES[k].cells.map((c) => c.join(",")).sort().join(";");
    expect(new Set(BOX_KINDS.map(sig)).size).toBe(BOX_KINDS.length);
  });
  it("the furniture pool grows with the generation, movers cycle", () => {
    expect(furniturePool(1)).not.toContain("piano");
    expect(furniturePool(2)).toContain("piano");
    expect(furniturePool(3)).toContain("aquarium");
    expect(furniturePool(4)).toContain("bicycle");
    expect(furniturePool(1)).not.toContain("clock");
    expect([1, 2, 3, 4, 5, 6].map(moverOf)).toEqual(["hilde", "gerda", "kurt", "mia", "hilde2", "gerda"]);
  });
  it("cellsAt refuses anchors outside the van", () => {
    expect(cellsAt("b3h", 5, 0)).toEqual([5, 6, 7]);
    expect(cellsAt("b3h", 6, 0)).toBeNull();
    expect(cellsAt("clock", 0, 5)).toBeNull();
    expect(cellsAt("b1", -1, 0)).toBeNull();
    expect(cellsAt("b1", 0.5, 0)).toBeNull();
  });
});

describe("days", () => {
  it("day index follows the starter's local midnight, not UTC", () => {
    const van = mkVan({ ts: Date.UTC(2026, 0, 5, 22, 30), off: 120 }); // 00:30 on Tuesday in UTC+2
    expect(dayOf(van, van.ts)).toBe(0);
    expect(dayOf(van, Date.UTC(2026, 0, 6, 21, 59))).toBe(0); // 23:59 local
    expect(dayOf(van, Date.UTC(2026, 0, 6, 22, 0))).toBe(1); // 00:00 local
    expect(dayOf(van, dayStart(van, 3))).toBe(3);
    expect(dayOf(van, dayStart(van, 3) - 1)).toBe(2);
  });
  it("vanDays: until next Sunday inclusive, +7 if fewer than 4 (4..10)", () => {
    // 2026-01-05 is a Monday
    const days = [0, 1, 2, 3, 4, 5, 6].map((d) => vanDays(Date.UTC(2026, 0, 5 + d, 12), 0));
    expect(days).toEqual([7, 6, 5, 4, 10, 9, 8]);
    for (let d = 0; d < 7; d++) {
      const ts = Date.UTC(2026, 0, 5 + d, 12);
      const n = vanDays(ts, 0);
      const last = new Date(dayStart({ ts, off: 0 }, n - 1));
      expect(last.getUTCDay()).toBe(0); // the last play day is a Sunday
    }
    // late Sunday evening in UTC-5 is still Sunday there
    expect(vanDays(Date.UTC(2026, 0, 12, 2), -300)).toBe(8);
  });
});

describe("deal", () => {
  it("is stable per (seed, day, mxid) and differs across days and movers", () => {
    expect(deal(5, 2, A, 3)).toEqual(deal(5, 2, A, 3));
    const byDay = new Set(Array.from({ length: 20 }, (_, d) => deal(5, d, A, 3).join()));
    expect(byDay.size).toBeGreaterThan(15);
    const byMover = new Set(Array.from({ length: 20 }, (_, i) => deal(5, 0, `@m${i}:x`, 3).join()));
    expect(byMover.size).toBeGreaterThan(15);
    for (const k of deal(9, 1, B, 8)) expect(BOX_KINDS).toContain(k);
  });
  it("bigger crews get more small boxes", () => {
    const small = (crew: number) => {
      let s = 0;
      for (let i = 0; i < 3000; i++) for (const k of deal(i, 0, A, crew)) if (PIECES[k].cells.length <= 2) s++;
      return s;
    };
    expect(small(8)).toBeGreaterThan(small(1));
  });
});

describe("list and deliveries", () => {
  it("always has the clock and the basket, basket in the first half", () => {
    for (let seed = 0; seed < 300; seed++) {
      const v = mkVan({ seed, crew: 1 + (seed % 8), gen: 1 + (seed % 5) });
      const l = makeList(v);
      expect(l.length).toBe(listLength(v.crew, v.adj));
      expect(l.filter((k) => k === "clock").length).toBe(1);
      expect(l.filter((k) => k === "basket").length).toBe(1);
      expect(l.indexOf("basket")).toBeLessThan(Math.ceil(l.length / 2));
      for (const k of l) expect(isBox(k)).toBe(false);
    }
  });
  it("list length is clamped and follows adj", () => {
    expect(listLength(1, 0)).toBe(6);
    expect(listLength(1, -10)).toBe(6);
    expect(listLength(2, 2)).toBe(listLength(2, 0) + 2);
    expect(listLength(8, 16)).toBeLessThanOrEqual(30);
  });
  it("everything is on the Curb two days before departure", () => {
    for (const days of [4, 5, 6, 7, 8, 9, 10])
      for (const n of [6, 9, 13, 22, 30]) {
        let left = n;
        for (let d = 0; d < days; d++) {
          const k = deliveriesOn(d, left, days);
          expect(k).toBeGreaterThanOrEqual(0);
          left -= k;
          if (d >= lastDeliveryDay(days)) expect(left).toBe(0);
        }
      }
  });
  it("a new van puts day 0's share on the Curb", () => {
    const { st } = newVan(mkVan());
    expect(st.delivered).toBe(deliveriesOn(0, st.list.length, 7));
    expect(st.curb.map((c) => c.id)).toEqual(st.list.slice(0, st.delivered).map((_, i) => `L${i}`));
    expect(st.cat.mode).toBe("van");
  });
});

describe("placing and strapping", () => {
  it("places a curb piece, gives TP per cell, and removes it from the Curb", () => {
    const st = blank();
    curb(st, "L0", "wardrobe", 0);
    const r = ev1(st, place(st.van, A, 0, { curb: "L0" }, 2, 3));
    expect(r.outcome).toBe("ok");
    expect(st.grid[idx(2, 3)]).toBeGreaterThan(0);
    expect(st.grid[idx(3, 4)]).toBe(st.grid[idx(2, 3)]);
    expect(st.curb.length).toBe(0);
    expect(st.players[A]!.tp).toBe(4);
    expect(st.players[A]!.stars[0]).toBe(1);
  });
  it("places tray pieces from the deal and refuses a reused slot", () => {
    const st = blank();
    const tray = deal(st.van.seed, 0, A, st.van.crew);
    const [x, y] = [0, 0];
    expect(ev1(st, place(st.van, A, 0, { slot: 0 }, x, y)).outcome).toBe("ok");
    expect(st.pieces[st.grid[0]!]!.kind).toBe(tray[0]);
    expect(ev1(st, place(st.van, A, 0, { slot: 0 }, 4, 4)).outcome).toBe("invalid");
    // B's slots are B's own
    expect(ev1(st, place(st.van, B, 0, { slot: 0 }, 4, 4)).outcome).toBe("ok");
  });
  it("tray slots refresh the next day", () => {
    const st = blank();
    expect(ev1(st, place(st.van, A, 0, { slot: 1 }, 0, 0)).outcome).toBe("ok");
    expect(ev1(st, place(st.van, A, 1, { slot: 1 }, 4, 4)).outcome).toBe("ok");
  });
  it("rejects a wrong day field and a day in the future of the van", () => {
    const st = blank();
    curb(st, "L0", "teapot", 0);
    const e = place(st.van, A, 0, { curb: "L0" }, 0, 0);
    expect(ev1(st, { ...e, day: 1 } as GameEv).outcome).toBe("invalid");
    const e2 = place(st.van, A, 0, { curb: "L0" }, 0, 0, { ts: T0 - 86_400_000 });
    expect(ev1(st, e2).outcome).toBe("invalid");
  });
  it("a curb piece that is gone is 'taken', not an error, and changes nothing", () => {
    const st = blank();
    curb(st, "L0", "teapot", 0);
    expect(ev1(st, place(st.van, A, 0, { curb: "L0" }, 0, 0)).outcome).toBe("ok");
    const before = stateHash(st);
    expect(ev1(st, place(st.van, B, 0, { curb: "L0" }, 5, 5)).outcome).toBe("taken");
    expect(ev1(st, place(st.van, B, 0, { curb: "L9" }, 5, 5)).outcome).toBe("taken");
    expect(ev1(st, place(st.van, B, 0, { slot: 0 }, 0, 0)).outcome).toBe("bounced");
    st.curb = st.curb.filter((c) => !c.id.startsWith("B"));
    delete st.used[B];
    st.curbSeq--;
    expect(stateHash(st)).toBe(before);
  });
  it("limits curb placements per mover per day", () => {
    const st = blank({ crew: 2 }); // crew 2: 2 per day
    expect([1, 2, 3, 4, 8].map(curbPerDay)).toEqual([4, 2, 1, 1, 1]);
    for (let i = 0; i < 4; i++) curb(st, `L${i}`, "teapot", i);
    expect(ev1(st, place(st.van, A, 0, { curb: "L0" }, 0, 0)).outcome).toBe("ok");
    expect(ev1(st, place(st.van, A, 0, { curb: "L1" }, 1, 1)).outcome).toBe("ok");
    expect(ev1(st, place(st.van, A, 0, { curb: "L2" }, 2, 2)).outcome).toBe("invalid");
    expect(ev1(st, place(st.van, B, 0, { curb: "L2" }, 2, 2)).outcome).toBe("ok");
    expect(ev1(st, place(st.van, A, 1, { curb: "L3" }, 3, 3)).outcome).toBe("ok");
  });
  it("a curb piece that does not fit stays on the Curb and costs nothing", () => {
    const st = blank({ crew: 3 });
    put(st, [idx(0, 0)]);
    curb(st, "L0", "shelf", 0);
    expect(ev1(st, place(st.van, A, 0, { curb: "L0" }, 0, 0)).outcome).toBe("nofit");
    expect(st.curb.map((c) => c.id)).toEqual(["L0"]);
    expect(st.used[A]?.curb ?? 0).toBe(0);
  });
  it("a bounced own-tray piece lands on the Curb; nothing is lost; anyone can rescue it", () => {
    const st = blank();
    const kind = deal(st.van.seed, 0, B, st.van.crew)[2];
    // fill the whole van except one cell so no tray piece fits at (0,0) unless it is 1 cell
    put(st, [idx(0, 0)]);
    const e = place(st.van, B, 0, { slot: 2 }, 0, 0, { id: "$race" });
    const r = ev1(st, e);
    expect(r.outcome).toBe("bounced");
    expect(st.curb).toMatchObject([{ id: "B$race", kind, list: -1, from: B }]);
    expect(st.used[B]!.slots).toContain(2);
    // A rescues it: +5
    const tp0 = st.players[A]?.tp ?? 0;
    const at = [3, 3] as const;
    expect(ev1(st, place(st.van, A, 0, { curb: "B$race" }, at[0], at[1])).outcome).toBe("ok");
    expect(st.players[A]!.tp).toBe(tp0 + PIECES[kind].cells.length + 5);
    expect(st.players[A]!.rescues).toBe(1);
  });
  it("placing your own bounced piece is no rescue", () => {
    const st = blank();
    curb(st, "B$x", "b2h", -1, A);
    ev1(st, place(st.van, A, 0, { curb: "B$x" }, 0, 0));
    expect(st.players[A]!.rescues).toBe(0);
  });
  it("straps a full row, a full column and both at once; TP per line count", () => {
    expect([1, 2, 3, 4, 5].map(lineTp)).toEqual([10, 30, 60, 100, 100]);
    const st = blank({ crew: 2 });
    put(st, row(4).filter((i) => i !== idx(3, 4)));
    put(st, col(3).filter((i) => i !== idx(3, 4)));
    curb(st, "L0", "teapot", 0);
    const r = ev1(st, place(st.van, A, 0, { curb: "L0" }, 3, 4));
    expect(r.outcome).toBe("ok");
    const strap = r.fx.find((f) => f.t === "strap");
    expect(strap && strap.t === "strap" && strap.lines.sort()).toEqual(["c3", "r4"]);
    expect(st.grid.every((g) => g === 0)).toBe(true);
    expect(st.tower.length).toBe(2);
    // 1 cell + 30 for two lines + 5 for packing the teapot
    expect(st.players[A]!.tp).toBe(1 + 30 + 5);
    expect(st.players[A]!.best).toBe(2);
    expect(st.packed[0]).toBe(true);
    expect(st.players[A]!.stars[0]).toBe(3);
  });
  it("a list item counts as packed when any of its cells is strapped; the rest stays", () => {
    const st = blank({ crew: 2 });
    curb(st, "L0", "clock", 0);
    curb(st, "L1", "b1", -1);
    ev1(st, place(st.van, A, 0, { curb: "L0" }, 7, 0)); // clock in column 7, rows 0..3
    put(st, row(0).filter((i) => i !== idx(7, 0) && i !== idx(0, 0)));
    const r = ev1(st, place(st.van, B, 0, { curb: "L1" }, 0, 0));
    expect(r.fx.some((f) => f.t === "pack" && f.kind === "clock")).toBe(true);
    expect(st.packed[0]).toBe(true);
    const clock = Object.values(st.pieces).find((p) => p.kind === "clock")!;
    expect(clock.cells.length).toBe(3);
    expect(clock.strapped).toBe(true);
    expect(st.players[B]!.clock).toBe(1);
  });
  it("the cat cell blocks a piece and her row and column never strap", () => {
    const st = blank();
    st.cat = { mode: "van", at: idx(3, 4), basket: -1, lured: 0, escapes: 0 };
    expect(fits(st, "b1", 3, 4)).toBe(false);
    put(st, row(4).filter((i) => i !== idx(3, 4) && i !== idx(0, 4)));
    curb(st, "L0", "teapot", 0);
    const r = ev1(st, place(st.van, A, 0, { curb: "L0" }, 0, 4));
    expect(r.fx.some((f) => f.t === "strap")).toBe(false);
  });
});

describe("Pfeffer", () => {
  it("hops into a basket placed next to her (+15) and rides on the dashboard once it is packed", () => {
    const st = blank();
    st.cat = { mode: "van", at: idx(0, 7), basket: -1, lured: 0, escapes: 0 };
    curb(st, "L0", "basket", 0);
    const r = ev1(st, place(st.van, A, 0, { curb: "L0" }, 1, 7));
    expect(r.fx.some((f) => f.t === "lure")).toBe(true);
    expect(st.cat.mode).toBe("basket");
    expect(st.cat.at).toBe(-1);
    expect(st.players[A]!.tp).toBe(2 + 15);
    expect(st.players[A]!.lured).toBe(1);
    // now the row can be strapped: fill row 7 except (0,7), then B closes it
    put(st, row(7).filter((i) => ![idx(0, 7), idx(1, 7), idx(2, 7)].includes(i)));
    curb(st, "L1", "teapot", 1);
    const r2 = ev1(st, place(st.van, B, 0, { curb: "L1" }, 0, 7));
    expect(r2.fx.some((f) => f.t === "dashboard")).toBe(true);
    expect(st.cat.mode).toBe("dashboard");
    expect(st.players[B]!.dashboard).toBe(1);
  });
  it("a basket that does not touch her does nothing until the night, then she moves in", () => {
    const st = blank();
    st.cat = { mode: "van", at: idx(0, 0), basket: -1, lured: 0, escapes: 0 };
    curb(st, "L0", "basket", 0);
    ev1(st, place(st.van, A, 0, { curb: "L0" }, 5, 5));
    expect(st.cat.mode).toBe("van");
    rollTo(st, 1);
    expect(st.cat.mode).toBe("basket");
    expect(st.players[A]!.lured).toBe(1);
  });
  it("moves to the snuggest empty cell at night", () => {
    const st = blank();
    st.cat = { mode: "van", at: idx(4, 4), basket: -1, lured: 0, escapes: 0 };
    // make (1,0) a pocket: walls above, filled left and right and below -> snugness 4
    put(st, [idx(0, 0), idx(2, 0), idx(1, 1)]);
    rollTo(st, 1);
    expect(st.cat.at).toBe(idx(1, 0));
  });
  it("walled in: escapes to an empty cell and knocks the newest small box onto the Curb", () => {
    const st = blank();
    st.cat = { mode: "van", at: idx(0, 0), basket: -1, lured: 0, escapes: 0 };
    put(st, [idx(1, 0)], { kind: "b2h" });
    put(st, [idx(0, 1)], { kind: "b1" });
    const small = put(st, [idx(6, 6)], { kind: "teapot", list: 3 });
    const r = rollTo(st, 1);
    expect(st.cat.escapes).toBe(1);
    expect(st.cat.mode).toBe("van");
    expect(st.cat.at).not.toBe(idx(0, 0));
    expect(st.grid[idx(st.cat.at % 8, Math.floor(st.cat.at / 8))]).toBe(0);
    expect(st.pieces[small.uid]).toBeUndefined();
    expect(st.curb.some((c) => c.id === "K1" && c.kind === "teapot" && c.list === 3)).toBe(true);
    expect(r[0]!.fx.some((f) => f.t === "knock")).toBe(true);
  });
  it("naps on the roof when the van has no empty cell, and comes back when one frees up", () => {
    const st = blank();
    st.cat = { mode: "van", at: idx(0, 0), basket: -1, lured: 0, escapes: 0 };
    // fill everything but her cell, without full lines: impossible to strap (her cell is in row 0 / col 0)
    put(st, Array.from({ length: 64 }, (_, i) => i).filter((i) => i !== 0), { kind: "b4" });
    rollTo(st, 1);
    expect(st.cat.mode).toBe("roof");
    expect(st.grid[0]).toBe(0);
    st.grid[27] = 0;
    rollTo(st, 2);
    expect(st.cat.mode).toBe("van");
  });
});

describe("Ferdl", () => {
  it("only helps in a jam, only with a moving box, once per day", () => {
    const st = blank({ crew: 2 });
    put(st, [idx(0, 0)], { kind: "b1" });
    put(st, [idx(1, 0), idx(2, 0)], { kind: "tv", list: 0 });
    // not jammed: the van is nearly empty
    expect(ev1(st, ferdl(st.van, A, 0, 0, 0)).outcome).toBe("invalid");
    // jam: a checkerboard leaves only single holes; find a seed where A's tray has no 1-cell box
    let seed = 1;
    while (deal(seed, 0, A, 2).some((k) => PIECES[k].cells.length === 1)) seed++;
    const st2 = blank({ crew: 2, seed });
    for (let i = 0; i < 64; i++) if ((i + Math.floor(i / 8)) % 2 === 0) put(st2, [i], { kind: "b1" });
    expect(deal(seed, 0, A, 2).some((k) => fitsAnywhere(st2, k))).toBe(false);
    expect(ev1(st2, ferdl(st2.van, A, 0, 1, 0)).outcome).toBe("invalid"); // an empty cell
    const r = ev1(st2, ferdl(st2.van, A, 0, 0, 0));
    expect(r.outcome).toBe("ok");
    expect(st2.grid[0]).toBe(0);
    expect(st2.curb.some((c) => c.id.startsWith("F") && c.kind === "b1")).toBe(true);
    expect(st2.players[A]!.ferdl).toBe(1);
    expect(ev1(st2, ferdl(st2.van, A, 0, 2, 0)).outcome).toBe("invalid");
    // B is jammed too and has their own Ferdl call
    if (!deal(seed, 0, B, 2).some((k) => fitsAnywhere(st2, k))) expect(ev1(st2, ferdl(st2.van, B, 0, 2, 0)).outcome).toBe("ok");
  });
  it("never carries out a list item or a strapped box", () => {
    const st = blank({ crew: 2 });
    for (let i = 0; i < 64; i++) if ((i + Math.floor(i / 8)) % 2 === 0) put(st, [i], { kind: i === 0 ? "teapot" : "b1", list: i === 0 ? 0 : -1 });
    st.pieces[st.grid[2]!]!.strapped = true;
    // force a jam by using up A's tray
    st.used[A] = { slots: [0, 1, 2], curb: 0, ferdl: false };
    curb(st, "L5", "shelf", 5);
    expect(ev1(st, ferdl(st.van, A, 0, 0, 0)).outcome).toBe("invalid"); // teapot (list item)
    expect(ev1(st, ferdl(st.van, A, 0, 2, 0)).outcome).toBe("invalid"); // strapped
    expect(ev1(st, ferdl(st.van, A, 0, 4, 0)).outcome).toBe("ok");
  });
  it("with nothing left to place you are not jammed", () => {
    const st = blank({ crew: 3 });
    for (let i = 0; i < 64; i++) if ((i + Math.floor(i / 8)) % 2 === 0) put(st, [i], { kind: "b1" });
    st.used[A] = { slots: [0, 1, 2], curb: 2, ferdl: false };
    expect(ev1(st, ferdl(st.van, A, 0, 0, 0)).outcome).toBe("invalid");
  });
});

describe("sticky notes", () => {
  it("one live note per mover, newest wins; a wish kept gives +5 to the author", () => {
    const st = blank();
    ev1(st, note(st.van, A, 0, [[0, 0]], { preset: "dont_block" }));
    ev1(st, note(st.van, A, 0, [[4, 4], [5, 4]], { preset: "sofa_here", want: "tv" }));
    expect(Object.keys(st.notes)).toEqual([A]);
    expect(st.notes[A]!.cells).toEqual([idx(4, 4), idx(5, 4)]);
    curb(st, "L0", "tv", 0);
    const r = ev1(st, place(st.van, B, 0, { curb: "L0" }, 4, 4));
    expect(r.fx.some((f) => f.t === "kept")).toBe(true);
    expect(st.players[A]!.tp).toBe(5);
    expect(st.players[A]!.kept).toBe(1);
    // all its cells are covered: the note expires
    expect(st.notes[A]).toBeUndefined();
  });
  it("notes never block placement", () => {
    const st = blank();
    ev1(st, note(st.van, A, 0, [[0, 0]]));
    curb(st, "L0", "teapot", 0);
    expect(ev1(st, place(st.van, B, 0, { curb: "L0" }, 0, 0)).outcome).toBe("ok");
  });
});

describe("the end", () => {
  it("honks as soon as the last list item is packed; later events are 'late'", () => {
    const st = blank({ crew: 1 });
    st.list[0] = "teapot";
    st.packed = st.packed.map((_, i) => i > 0);
    put(st, row(0).slice(1));
    curb(st, "L0", "teapot", 0);
    const r = ev1(st, place(st.van, A, 0, { curb: "L0" }, 0, 0));
    expect(r.outcome).toBe("ok");
    expect(r.fx.some((f) => f.t === "end" && f.kind === "honk")).toBe(true);
    expect(st.ended).toMatchObject({ kind: "honk", by: A, day: 0 });
    expect(st.cat.mode).toBe("dashboard");
    curb(st, "L9", "teapot", -1);
    expect(ev1(st, place(st.van, B, 0, { curb: "L9" }, 5, 5)).outcome).toBe("late");
    expect(rollTo(st, 9)).toEqual([]);
  });
  it("second trip when the rollover past the last day comes first", () => {
    const van = mkVan({ days: 4 });
    const { st } = replay(van, [], dayStart(van, 4) + 10);
    expect(st.ended?.kind).toBe("trip");
    expect(st.ended?.ts).toBe(dayStart(van, 4));
    const { st: st2 } = replay(van, [], dayStart(van, 4) - 10);
    expect(st2.ended).toBeNull();
    expect(st2.day).toBe(3);
    // an event on the day after the last day is late
    const r = replay(van, [place(van, A, 4, { slot: 0 }, 0, 0)]);
    expect(Object.values(r.outcome)).toEqual(["late"]);
  });
});

describe("replay", () => {
  it("ignores events of other vans and duplicates", () => {
    const van = mkVan();
    const e = place(van, A, 0, { slot: 0 }, 0, 0);
    const r = replay(van, [e, e, { ...e, id: "$other", van: "$nope" } as GameEv]);
    expect(r.st.players[A]!.placed).toBe(1);
    expect(r.outcome.$other).toBeUndefined();
  });
  it("applies rollovers between events (cat moves, deliveries)", () => {
    const van = mkVan({ days: 6 });
    const r = replay(van, [place(van, A, 0, { slot: 0 }, 0, 0), place(van, B, 2, { slot: 0 }, 4, 4)]);
    expect(r.st.day).toBe(2);
    expect(r.log.filter((l) => l.id === "" && l.fx.some((f) => f.t === "day")).length).toBe(3);
    expect(r.st.delivered).toBeGreaterThan(newVan(van).st.delivered);
  });
  it("tsOn helper stays inside the day", () => {
    const van = mkVan();
    for (let d = 0; d < 7; d++) expect(dayOf(van, tsOn(van, d, 5000))).toBe(d);
    expect(C).toBeDefined();
  });
});
