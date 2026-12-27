import { describe, expect, it } from "vitest";
import {
  chooseVan, crewOf, dayStart, END_GRACE_MS, listLength, nextVan, replay, Rng, runBots, settleEnd, vansToCredit,
  type VanEv,
} from "../src";
import { A, B, C, mkVan, T0 } from "./util";

describe("chooseVan", () => {
  const vans: VanEv[] = [
    mkVan({ id: "$a", gen: 1, ts: T0 }),
    mkVan({ id: "$b", gen: 2, ts: T0 + 5000 }),
    mkVan({ id: "$c", gen: 2, ts: T0 + 3000 }),
    mkVan({ id: "$d", gen: 2, ts: T0 + 3000 }),
    mkVan({ id: "$e", gen: 1, ts: T0 + 9000 }),
  ];
  it("highest gen, then earliest (ts, id), for any arrival order", () => {
    const r = new Rng(1);
    for (let i = 0; i < 200; i++) expect(chooseVan(r.shuffle(vans.slice()))?.id).toBe("$c");
    expect(chooseVan([])).toBeNull();
  });
  it("ignores a stale start whose gen is not above an ended van", () => {
    const a = mkVan({ id: "$a", gen: 1, ts: T0 });
    const late = mkVan({ id: "$late", gen: 1, ts: T0 + 86_400_000 });
    expect(chooseVan([a, late], new Set(["$a"]))?.id).toBe("$a");
    const next = mkVan({ id: "$n", gen: 2, ts: T0 + 2 * 86_400_000 });
    expect(chooseVan([late, next, a], new Set(["$a"]))?.id).toBe("$n");
  });
});

describe("crew and the next van", () => {
  it("crew = 1 + other movers active in the last 48 h, capped at 8", () => {
    const now = T0;
    const act = [
      { sender: A, ts: now - 1000 }, // the starter
      { sender: B, ts: now - 47 * 3600_000 },
      { sender: C, ts: now - 49 * 3600_000 }, // too old
      { sender: B, ts: now - 10 },
    ];
    expect(crewOf(act, A, now)).toBe(2);
    expect(crewOf([], A, now)).toBe(1);
    const many = Array.from({ length: 20 }, (_, i) => ({ sender: `@m${i}:x`, ts: now - 5 }));
    expect(crewOf(many, A, now)).toBe(8);
  });
  it("after a honk the list grows by 2, after a second trip it shrinks by 2 (never below the minimum)", () => {
    const first = nextVan(null, T0, 60, 3, 123);
    expect(first).toMatchObject({ gen: 1, adj: 0, off: 60, crew: 3, seed: 123 });
    expect(first.days).toBeGreaterThanOrEqual(4);
    const up = nextVan({ gen: 1, adj: 0, ended: "honk" }, T0, 0, 3, 1);
    expect(up).toMatchObject({ gen: 2, adj: 2 });
    const down = nextVan({ gen: 4, adj: 0, ended: "trip" }, T0, 0, 1, 1);
    expect(down.gen).toBe(5);
    expect(listLength(1, down.adj)).toBe(6);
    expect(down.adj).toBeGreaterThanOrEqual(-16);
    expect(nextVan({ gen: 9, adj: 16, ended: "honk" }, T0, 0, 8, 1).adj).toBe(16);
  });
});

describe("settleEnd", () => {
  const ended = () => {
    const g = runBots({ crew: 4, days: 7, seed: 3, attendance: 1 });
    expect(g.st.ended?.kind).toBe("honk");
    return g.st;
  };
  it("waits 4 s with no pending events and the same end", () => {
    const st = ended();
    let w = settleEnd(st, 0, null, 1000);
    expect(w.end).toBe(false);
    w = settleEnd(st, 0, w.watch, 1000 + END_GRACE_MS - 1);
    expect(w.end).toBe(false);
    w = settleEnd(st, 0, w.watch, 1000 + END_GRACE_MS);
    expect(w.end).toBe(true);
  });
  it("a pending event resets the watch", () => {
    const st = ended();
    let w = settleEnd(st, 0, null, 0);
    w = settleEnd(st, 1, w.watch, 3000);
    expect(w).toEqual({ watch: null, end: false });
    w = settleEnd(st, 0, w.watch, 5000);
    expect(w.end).toBe(false);
    expect(settleEnd(st, 0, w.watch, 9000).end).toBe(true);
  });
  it("a different finishing event restarts the grace", () => {
    const st = ended();
    const w = settleEnd(st, 0, null, 0);
    const other = { ...st, ended: { ...st.ended!, ev: "$other" } };
    const w2 = settleEnd(other, 0, w.watch, 3999);
    expect(w2.end).toBe(false);
    expect(w2.watch?.since).toBe(3999);
  });
  it("no end, no watch", () => {
    const { st } = replay(mkVan(), []);
    expect(settleEnd(st, 0, { key: "x", since: 0 }, 99999)).toEqual({ watch: null, end: false });
  });
});

describe("vansToCredit", () => {
  it("credits honked vans I placed in, once, after the grace", () => {
    const g = runBots({ crew: 2, days: 7, seed: 3, attendance: 1 });
    expect(g.st.ended?.kind).toBe("honk");
    const v = g.st.van;
    const me = "@bot1:honk.test";
    const after = g.st.ended!.ts + END_GRACE_MS;
    expect(vansToCredit([v], g.events, me, [], after)).toEqual([v.id]);
    expect(vansToCredit([v], g.events, me, [v.id], after)).toEqual([]);
    expect(vansToCredit([v], g.events, me, [], after - 1)).toEqual([]);
    expect(vansToCredit([v], g.events, "@nobody:x", [], after)).toEqual([]);
  });
  it("no credit for a second trip", () => {
    let seed = 1;
    let g = runBots({ crew: 1, days: 4, seed, attendance: 0.5 });
    while (g.finishedDay >= 0 || !g.events.length) g = runBots({ crew: 1, days: 4, seed: ++seed, attendance: 0.5 });
    const v = g.st.van;
    const { st } = replay(v, g.events, dayStart(v, 10));
    expect(st.ended?.kind).toBe("trip");
    expect(vansToCredit([v], g.events, "@bot0:honk.test", [], dayStart(v, 10))).toEqual([]);
  });
});
