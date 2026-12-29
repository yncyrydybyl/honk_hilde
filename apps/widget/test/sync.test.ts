import { describe, expect, it } from "vitest";
import { DIGEST_EVERY_MS, HELLO_EVERY_MS, HELLO_MAX_MS, HELLO_TRIES, JOIN_QUIET_MS, Sync, type SyncDeps } from "../src/net/sync";

/** Deterministic timers driven by the test. */
function harness(me: string, active: string[] = [], enabled = true, current = "") {
  let t = 1000;
  let id = 0;
  const timers = new Map<number, { at: number; f: () => void }>();
  const sent: [string, object][] = [];
  const deps: SyncDeps = {
    me, enabled,
    send: async (type, c) => { sent.push([type, c]); },
    build: (re) => [{ v: 1, part: 0, of: 2, vans: [], who: [], evs: [], movers: {}, ...(re ? { re } : {}) }, { v: 1, part: 1, of: 2, vans: [], who: [], evs: [], movers: {} }],
    active: () => active,
    current: () => current,
    now: () => t,
    random: () => 0,
    setTimeout: (f, ms) => { timers.set(++id, { at: t + ms, f }); return id as never; },
    clearTimeout: (x) => { timers.delete(x as unknown as number); },
  };
  const advance = async (ms: number) => {
    const end = t + ms;
    for (;;) {
      const next = [...timers.entries()].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      timers.delete(next[0]);
      t = next[1].at;
      next[1].f();
      await Promise.resolve();
    }
    t = end;
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  return { s: new Sync(deps), sent, advance, timers };
}

describe("hello + digest scheduling", () => {
  it("rate-limits hello to once per 20 s", async () => {
    const h = harness("@a:x");
    expect(h.s.hello()).toBe(true);
    expect(h.s.hello()).toBe(false);
    await h.advance(HELLO_EVERY_MS);
    expect(h.s.hello()).toBe(true);
    expect(h.sent.filter(([t]) => t === "io.honkhilde.hello").length).toBe(2);
  });

  it("sends nothing in local mode", async () => {
    const h = harness("@a:x", [], false);
    expect(h.s.hello()).toBe(false);
    h.s.onHello("@b:x", "$h");
    await h.advance(60_000);
    expect(h.sent).toEqual([]);
  });

  it("answers a hello after the ranked delay with every digest part, re = the hello id", async () => {
    const h = harness("@b:x", ["@a:x", "@b:x"]);
    h.s.onHello("@c:x", "$hello");
    await h.advance(500 + 2500 - 1);
    expect(h.sent).toEqual([]);
    await h.advance(1);
    expect(h.sent.map(([t]) => t)).toEqual(["io.honkhilde.digest", "io.honkhilde.digest"]);
    expect((h.sent[0]![1] as { re?: string }).re).toBe("$hello");
  });

  it("cancels its answer when someone else's digest arrives first", async () => {
    const h = harness("@b:x", ["@a:x"]);
    h.s.onHello("@c:x", "$h");
    expect(h.s.pending()).toBe(true);
    h.s.onDigest("@a:x", "");
    expect(h.s.pending()).toBe(false);
    await h.advance(10_000);
    expect(h.sent).toEqual([]);
  });

  it("ignores its own hello and sends at most one digest per 10 s", async () => {
    const h = harness("@a:x");
    h.s.onHello("@a:x", "$own");
    expect(h.s.pending()).toBe(false);
    h.s.onHello("@b:x", "$1");
    await h.advance(1000);
    expect(h.sent.length).toBe(2);
    h.s.onDigest("@a:x"); // our echo
    h.s.onHello("@c:x", "$2");
    expect(h.s.pending()).toBe(false);
    await h.advance(DIGEST_EVERY_MS);
    h.s.onHello("@c:x", "$3");
    expect(h.s.pending()).toBe(true);
  });

  it("does not answer above rank 4", () => {
    const h = harness("@z:x", ["@a:x", "@b:x", "@c:x", "@d:x", "@e:x"]);
    h.s.onHello("@q:x", "$h");
    expect(h.s.pending()).toBe(false);
  });

  it("sends a digest for a new member only after the quiet time following load", async () => {
    const h = harness("@a:x");
    h.s.onJoin("@new:x");
    expect(h.s.pending()).toBe(false);
    h.s.loaded();
    h.s.onJoin("@new:x");
    expect(h.s.pending()).toBe(false);
    await h.advance(JOIN_QUIET_MS);
    h.s.onJoin("@a:x");
    expect(h.s.pending()).toBe(false);
    h.s.onJoin("@new:x");
    expect(h.s.pending()).toBe(true);
  });

  it("syncWait resolves on the first digest, or after the timeout", async () => {
    const h = harness("@a:x");
    let done = false;
    await h.s.syncWait().then(() => { done = true; });
    expect(done).toBe(true); // no hello out: no wait
    h.s.hello();
    done = false;
    void h.s.syncWait().then(() => { done = true; });
    await h.advance(1000);
    expect(done).toBe(false);
    h.s.onDigest("@b:x");
    await h.advance(0);
    expect(done).toBe(true);
    expect(h.s.syncing()).toBe(false);
    await h.advance(HELLO_EVERY_MS);
    h.s.hello();
    done = false;
    void h.s.syncWait().then(() => { done = true; });
    await h.advance(4000);
    expect(done).toBe(true);
  });

  it("re-sends hello while data is missing, with a backoff, and starts over on peer activity", async () => {
    const h = harness("@a:x");
    const hellos = () => h.sent.filter(([t]) => t === "io.honkhilde.hello").length;
    expect(h.s.retry()).toBe(true); // the first one goes at once
    await h.advance(HELLO_EVERY_MS - 1);
    expect(h.s.retry()).toBe(false);
    await h.advance(1);
    expect(h.s.retry()).toBe(true); // 20 s
    await h.advance(2 * HELLO_EVERY_MS - 1);
    expect(h.s.retry()).toBe(false);
    await h.advance(1);
    expect(h.s.retry()).toBe(true); // 40 s
    for (let i = 0; i < 40; i++) { await h.advance(HELLO_MAX_MS); h.s.retry(); }
    expect(hellos()).toBe(HELLO_TRIES); // gives up after HELLO_TRIES
    await h.advance(HELLO_MAX_MS);
    expect(h.s.retry()).toBe(false);
    // a peer plays: start over, ask now
    expect(h.s.peer()).toBe(true);
    expect(hellos()).toBe(HELLO_TRIES + 1);
    // but never more than once per 20 s, however busy the peers are
    expect(h.s.peer()).toBe(false);
  });

  it("keeps its answer when the other digest lacks our van (regression: van split in E2EE rooms)", async () => {
    const h = harness("@b:x", ["@a:x"], true, "$ours");
    h.s.onHello("@c:x", "$h");
    h.s.onDigest("@a:x", "$theirs"); // another van: the asker would never hear of ours
    expect(h.s.pending()).toBe(true);
    h.s.onDigest("@a:x", ""); // a digest without any van
    expect(h.s.pending()).toBe(true);
    h.s.onDigest("@a:x", undefined); // not a valid digest
    expect(h.s.pending()).toBe(true);
    await h.advance(10_000);
    expect(h.sent.map(([t]) => t)).toContain("io.honkhilde.digest");
    h.s.onHello("@d:x", "$h2");
    await h.advance(DIGEST_EVERY_MS);
    h.s.onHello("@d:x", "$h3");
    expect(h.s.pending()).toBe(true);
    h.s.onDigest("@a:x", "$ours"); // the same van: someone else told them
    expect(h.s.pending()).toBe(false);
  });
});
