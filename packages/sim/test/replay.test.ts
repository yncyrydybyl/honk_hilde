import { describe, expect, it } from "vitest";
import { byTsId, deal, fitsWhere, newVan, replay, Rng, runBots, stableJson, stateHash, type GameEv, type VanEv } from "../src";
import { A, B, C, mkVan, place, tsOn } from "./util";

const game = (crew: number, seed: number) => runBots({ crew, days: 6, seed, attendance: 0.8 });

describe("determinism", () => {
  it("same seed + same events give the same state hash", () => {
    for (const seed of [1, 2, 3]) {
      const a = game(3, seed);
      const b = game(3, seed);
      expect(a.events).toEqual(b.events);
      expect(stateHash(a.st)).toBe(stateHash(b.st));
      expect(stateHash(replay(a.st.van, a.events).st)).toBe(stateHash(a.st));
    }
  });
  it("different seeds give different vans", () => {
    expect(stateHash(game(2, 1).st)).not.toBe(stateHash(game(2, 2).st));
    expect(stateHash(newVan(mkVan({ seed: 1 })).st)).not.toBe(stateHash(newVan(mkVan({ seed: 2 })).st));
  });
  it("replay is order-independent: 1000 shuffled delivery orders give the same state", () => {
    const g = game(4, 11);
    expect(g.events.length).toBeGreaterThan(40);
    const want = stateHash(replay(g.st.van, g.events).st);
    const r = new Rng(99);
    for (let i = 0; i < 1000; i++) {
      const evs = r.shuffle(g.events.slice());
      expect(stateHash(replay(g.st.van, evs).st)).toBe(want);
    }
  });
  it("every client converges: partial views that later merge give the same state", () => {
    const g = game(3, 5);
    const half = g.events.filter((_, i) => i % 2 === 0);
    const other = g.events.filter((_, i) => i % 2 === 1);
    const full = stateHash(replay(g.st.van, g.events).st);
    expect(stateHash(replay(g.st.van, [...other, ...half]).st)).toBe(full);
    expect(stateHash(replay(g.st.van, [...half, ...other, ...half]).st)).toBe(full); // duplicates
  });
  it("a late event with an earlier ts re-runs to the same result as in-order delivery", () => {
    const van = mkVan({ seed: 3 });
    const e1 = place(van, A, 0, { slot: 0 }, 0, 0);
    const e2 = place(van, B, 0, { slot: 0 }, 0, 0); // same cells: whoever is first by (ts, id) wins
    const inOrder = replay(van, [e1, e2]);
    const late = replay(van, [e2, e1]);
    expect(stateHash(late.st)).toBe(stateHash(inOrder.st));
    expect(inOrder.outcome[e1.id]).toBe("ok");
    expect(inOrder.outcome[e2.id]).toBe("bounced");
  });
  it("(ts, id) order breaks ts ties by event id", () => {
    const evs = [{ ts: 5, id: "$b" }, { ts: 5, id: "$a" }, { ts: 4, id: "$z" }].sort(byTsId);
    expect(evs.map((e) => e.id)).toEqual(["$z", "$a", "$b"]);
  });
  it("stableJson ignores key order", () => {
    expect(stableJson({ a: 1, b: [2, { d: 3, c: 4 }] })).toBe(stableJson({ b: [2, { c: 4, d: 3 }], a: 1 }));
  });
});

describe("races", () => {
  it("two movers dropping on the same cells within seconds: the later one bounces to the Curb, nothing is lost", () => {
    const van: VanEv = mkVan({ seed: 8 });
    const kA = deal(van.seed, 0, A, van.crew)[0];
    const kB = deal(van.seed, 0, B, van.crew)[1];
    const eA = place(van, A, 0, { slot: 0 }, 2, 2, { id: "$aaa", ts: tsOn(van, 0, 1000) });
    const eB = place(van, B, 0, { slot: 1 }, 2, 2, { id: "$bbb", ts: tsOn(van, 0, 3500) });
    const r = replay(van, [eB, eA]);
    expect(r.outcome.$aaa).toBe("ok");
    expect(r.outcome.$bbb).toBe("bounced");
    const bounced = r.st.curb.find((c) => c.id === "B$bbb")!;
    expect(bounced).toMatchObject({ kind: kB, from: B, list: -1 });
    // C rescues it on the same day
    const spot = fitsWhere(r.st, kB)[0]!;
    const eC = place(van, C, 0, { curb: "B$bbb" }, spot[0], spot[1], { ts: tsOn(van, 0, 9000) });
    const r2 = replay(van, [eA, eB, eC]);
    expect(r2.outcome[eC.id]).toBe("ok");
    expect(r2.st.players[C]!.rescues).toBe(1);
    expect(kA).toBeDefined();
  });
  it("two movers grabbing the same curb piece: the later one is told it is already in the van", () => {
    const van = mkVan({ seed: 4 });
    const { st } = newVan(van);
    const item = st.curb[0]!;
    const spots = fitsWhere(st, item.kind);
    const e1 = place(van, A, 0, { curb: item.id }, spots[0]![0], spots[0]![1], { ts: tsOn(van, 0, 10) });
    const e2 = place(van, B, 0, { curb: item.id }, spots[spots.length - 1]![0], spots[spots.length - 1]![1], { ts: tsOn(van, 0, 20) });
    const r = replay(van, [e2, e1]);
    expect(r.outcome[e1.id]).toBe("ok");
    expect(r.outcome[e2.id]).toBe("taken");
  });
});

describe("bot sanity", () => {
  it("random seeds never leave the grid and pieces out of sync", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const { st } = game(1 + (seed % 8), seed);
      const fromPieces = new Array(64).fill(0);
      for (const p of Object.values(st.pieces)) for (const i of p.cells) fromPieces[i] = p.uid;
      expect(fromPieces).toEqual(st.grid);
      if (st.cat.mode === "van") expect(st.grid[st.cat.at]).toBe(0);
      expect(st.packed.length).toBe(st.list.length);
      expect(st.delivered).toBeLessThanOrEqual(st.list.length);
      const curbIds = st.curb.map((c) => c.id);
      expect(new Set(curbIds).size).toBe(curbIds.length);
      expect(st.curb.filter((c) => c.list < 0).length).toBeLessThanOrEqual(10);
      // every list item is exactly one of: undelivered, on the Curb, in the van, packed
      for (let i = 0; i < st.list.length; i++) {
        const where = [
          i >= st.delivered,
          st.curb.some((c) => c.list === i),
          Object.values(st.pieces).some((p) => p.list === i && !st.packed[i]),
          st.packed[i],
        ].filter(Boolean).length;
        expect(where, `list item ${i} seed ${seed}`).toBe(1);
      }
    }
  });
  it("TP add up: each player's TP is the sum of their tp effects", () => {
    const g = game(4, 21);
    const r = replay(g.st.van, g.events);
    const sum: Record<string, number> = {};
    for (const l of r.log) for (const f of l.fx) if (f.t === "tp") sum[f.by] = (sum[f.by] ?? 0) + f.n;
    for (const [m, p] of Object.entries(r.st.players)) expect(p.tp).toBe(sum[m] ?? 0);
  });
  it("crews finish vans and the events are all accepted", () => {
    const g = runBots({ crew: 4, days: 7, seed: 3, attendance: 1 });
    const r = replay(g.st.van, g.events as GameEv[]);
    expect(Object.values(r.outcome).every((o) => o === "ok" || o === "late")).toBe(true);
    expect(g.finishedDay).toBeGreaterThanOrEqual(0);
  });
});
