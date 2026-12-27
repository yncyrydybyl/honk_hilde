import { describe, expect, it } from "vitest";
import {
  buildDigest, DIGEST_BYTES, DIGEST_ROWS, emptyLog, EV, mergeDigest, parseDigest, replay, responderDelay, runBots, stateHash,
  type DigestContent, type GameEv, type Mover, type RawEvent, type VanEv,
} from "../src";
import { A, B, mkVan, note, T0 } from "./util";

const asEvent = (c: DigestContent, sender = B): RawEvent => ({ type: EV.digest, sender, event_id: "$dg", ts: T0, content: JSON.parse(JSON.stringify(c)) });
const mover = (ts: number, vans = 1): Mover => ({ color: 1, medals: ["first_klonk"], garage: 10, vans, ts });

describe("digest", () => {
  const g = runBots({ crew: 4, days: 6, seed: 7, attendance: 1 });
  const prev: VanEv = mkVan({ id: "$prev", gen: 1, ts: T0 - 9 * 86_400_000 });
  const vans = [{ ...g.st.van, gen: 2 }, prev];

  it("round-trips: the rebuilt log replays to the same state", () => {
    const parts = buildDigest(vans, g.events, { [A]: mover(5) });
    expect(parts.length).toBe(1);
    const d = parseDigest(asEvent(parts[0]!))!;
    expect(d.vans.map((v) => v.id)).toEqual(["$van-7", "$prev"]);
    expect(d.events.length).toBe(g.events.length);
    expect(d.movers[A]).toEqual(mover(5));
    expect(stateHash(replay(vans[0]!, d.events).st)).toBe(stateHash(replay(vans[0]!, g.events).st));
  });
  it("leaves out pending events and superseded notes", () => {
    const v = vans[0]!;
    const n1 = note(v, A, 0, [[0, 0]]);
    const n2 = { ...note(v, A, 0, [[1, 1]], { text: "hi", preset: undefined, want: "tv" }), ts: n1.ts + 10 } as GameEv;
    const pending = { ...g.events[0]!, id: "~pending-1" } as GameEv;
    const d = parseDigest(asEvent(buildDigest(vans, [...g.events, n1, n2, pending], {})[0]!))!;
    expect(d.events.some((e) => e.id === "~pending-1")).toBe(false);
    expect(d.events.some((e) => e.id === n1.id)).toBe(false);
    expect(d.events.find((e) => e.id === n2.id)).toEqual(n2);
  });
  it("splits big logs into parts under 48 KB (at most 4) and caps rows", () => {
    const v = vans[0]!;
    const many: GameEv[] = Array.from({ length: 900 }, (_, i) => ({
      k: "place", id: `$${"x".repeat(80)}${String(i).padStart(4, "0")}:some.long.server.name`, sender: `@user-with-a-long-name-${i % 8}:example.org`,
      ts: T0 + i, van: v.id, day: 0, src: { curb: `B$${"y".repeat(100)}${i}` }, x: i % 8, y: (i >> 3) % 8,
    }));
    const parts = buildDigest(vans, many, {});
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.length).toBeLessThanOrEqual(4);
    let rows = 0;
    for (const p of parts) {
      expect(new TextEncoder().encode(JSON.stringify(p)).length).toBeLessThanOrEqual(DIGEST_BYTES);
      expect(p.of).toBe(parts.length);
      rows += p.evs.length;
      const d = parseDigest(asEvent(p))!;
      expect(d.events.length).toBe(p.evs.length);
    }
    expect(rows).toBeLessThanOrEqual(DIGEST_ROWS);
    expect(rows).toBeGreaterThan(100);
  });
  it("merge is add-only and idempotent", () => {
    const d = parseDigest(asEvent(buildDigest(vans, g.events, { [A]: mover(5), [B]: mover(9) })[0]!))!;
    const log = emptyLog();
    log.movers[A] = mover(7, 4); // mine, newer
    log.movers[B] = mover(1);
    const first = mergeDigest(log, d, A);
    expect(first).toBe(vans.length + g.events.length + 1);
    expect(log.movers[A]!.vans).toBe(4); // my own copy is never replaced by a peer's
    expect(log.movers[B]!.ts).toBe(9); // newer wins
    expect(mergeDigest(log, d, A)).toBe(0);
    // an older copy never overwrites
    expect(mergeDigest(log, { vans: [], events: [], movers: { [B]: mover(2) } }, A)).toBe(0);
    // my own mover is taken only when I have none
    const empty = emptyLog();
    expect(mergeDigest(empty, { vans: [], events: [], movers: { [A]: mover(1) } }, A)).toBe(1);
  });
  it("rejects malformed digests and drops bad rows one by one", () => {
    const good = buildDigest(vans, g.events.slice(0, 5), {})[0]!;
    const bad = (patch: Partial<DigestContent> | Record<string, unknown>) => parseDigest(asEvent({ ...good, ...patch } as DigestContent));
    expect(bad({ v: 2 } as never)).toBeNull();
    expect(bad({ part: 1, of: 1 })).toBeNull();
    expect(bad({ of: 5 })).toBeNull();
    expect(bad({ vans: [...good.vans, ...good.vans] })).toBeNull();
    expect(bad({ evs: Array(401).fill(good.evs[0]) })).toBeNull();
    expect(bad({ vans: [{ ...good.vans[0]!, days: 99 }] })).toBeNull();
    expect(bad({ movers: Object.fromEntries(Array.from({ length: 61 }, (_, i) => [`@m${i}:x`, {}])) })).toBeNull();
    const rows = [...good.evs, ["$x", 99, T0, 0, 0, 0, 0, 0], ["$y", 0, T0, 7], "junk", ["$z", 0, T0, 0, 0, 9, 0, 0]];
    const d = bad({ evs: rows })!;
    expect(d.events.length).toBe(good.evs.length);
    expect(parseDigest({ ...asEvent(good), type: EV.hello })).toBeNull();
  });
  it("responder delay ranks by user id; above rank 4 nobody answers", () => {
    const users = ["@a:x", "@b:x", "@c:x", "@d:x", "@e:x", "@f:x"];
    expect(responderDelay("@a:x", users, 0)).toBe(500);
    expect(responderDelay("@c:x", users, 0)).toBe(500 + 2 * 2500);
    expect(responderDelay("@f:x", users, 0)).toBeNull();
    expect(responderDelay("@b:x", [], 1)).toBe(900);
  });
});
