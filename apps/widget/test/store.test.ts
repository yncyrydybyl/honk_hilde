import { cellsAt, DAY_MS, EV, fitsWhere, stateHash, type Src } from "@honkhilde/sim";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetReported } from "../src/net/marcade";
import { LS, Store, type Toast } from "../src/state";
import { FakeServer, installStorage, settle, type FakeRoom } from "./helpers";

let srv: FakeServer;
const stores: Store[] = [];

function mk(room: FakeRoom) {
  const s = new Store(room, { now: () => srv.t, ticker: false, random: () => 0.5 });
  stores.push(s);
  return s;
}

/** First tray piece of `s` that fits, and where. */
function spot(s: Store, skip = 0): { src: Src; x: number; y: number } {
  const opts = s.placeable().filter((p) => "slot" in p.src);
  let n = 0;
  for (const p of opts) for (const [x, y] of fitsWhere(s.rep!.st, p.kind)) if (n++ >= skip) return { src: p.src, x, y };
  throw new Error("nothing fits");
}

/** startVan waits up to 4 s for a digest after our hello: let the fake clock run. */
async function start(s: Store) {
  const p = s.startVan();
  await vi.advanceTimersByTimeAsync(4100);
  return p;
}

const toastsOf = (s: Store, k: Toast["k"]) => s.toasts.filter((t) => t.k === k);

beforeEach(() => {
  installStorage();
  resetReported();
  vi.useFakeTimers();
  srv = new FakeServer();
});
afterEach(() => { stores.splice(0).forEach((s) => s.dispose()); vi.useRealTimers(); });

describe("Store: one van for the whole room", () => {
  it("a van started by A shows up at B, and both replay the same state after placements", async () => {
    const a = mk(srv.client("@a:x")), b = mk(srv.client("@b:x"));
    await a.load(); await b.load();
    expect(await start(a)).toBe("ok");
    expect(b.van?.id).toBe(a.van!.id);
    srv.t += 60_000;
    const p = spot(a);
    expect(await a.place(p.src, p.x, p.y)).toBe(true);
    srv.t += 60_000;
    const q = spot(b);
    await b.place(q.src, q.x, q.y);
    expect(stateHash(a.rep!.st)).toBe(stateHash(b.rep!.st));
    expect(a.rep!.st.players["@a:x"]!.placed).toBe(1);
    expect(b.rep!.st.players["@b:x"]!.placed).toBe(1);
  });

  it("puts our placement on screen at once (pending) and animates it, then confirms it", async () => {
    const room = srv.client("@a:x");
    const a = mk(room);
    await a.load();
    await start(a);
    const changes: string[] = [];
    a.on((w) => { if (w === "change") changes.push(a.change.k); });
    const p = spot(a);
    let open!: () => void;
    room.gate = new Promise((r) => { open = r; });
    const done = a.place(p.src, p.x, p.y);
    expect(a.pendingCount()).toBe(1);
    expect(a.change.k).toBe("anim");
    expect(Object.values(a.rep!.st.pieces).length).toBe(1);
    open();
    await done;
    expect(a.pendingCount()).toBe(0);
    expect(Object.keys(a.log.events).length).toBe(1);
    expect(changes[0]).toBe("anim");
    expect(changes.slice(1).every((k) => k !== "jump")).toBe(true);
  });

  it("a race on the same cells bounces the later piece to the Curb, converges, and tells its owner who was faster", async () => {
    const ra = srv.client("@a:x", { held: true }), rb = srv.client("@b:x", { held: true });
    const a = mk(ra), b = mk(rb);
    await a.load(); await b.load();
    ra.held = false; rb.held = false;
    await start(a);
    ra.held = true; rb.held = true;
    srv.t += 60_000;
    // both drop a piece covering the same cell (neither has seen the other's yet)
    const pa = spot(a);
    const aCells = cellsAt(a.placeable().find((p) => JSON.stringify(p.src) === JSON.stringify(pa.src))!.kind, pa.x, pa.y)!;
    const pb = (() => {
      for (const p of b.placeable().filter((x) => "slot" in x.src))
        for (const [x, y] of fitsWhere(b.rep!.st, p.kind))
          if (cellsAt(p.kind, x, y)!.some((i) => aCells.includes(i))) return { src: p.src, x, y };
      throw new Error("no overlap");
    })();
    await a.place(pa.src, pa.x, pa.y);
    srv.t += 1000;
    await b.place(pb.src, pb.x, pb.y);
    // deliver in opposite orders
    ra.flush(); rb.flush((q) => [...q].reverse());
    await settle();
    expect(stateHash(a.rep!.st)).toBe(stateHash(b.rep!.st));
    expect(Object.values(a.rep!.outcome).sort()).toEqual(["bounced", "ok"]);
    expect(a.rep!.st.curb.some((c) => c.id.startsWith("B$") && c.from === "@b:x")).toBe(true);
    const t = toastsOf(b, "bounced");
    expect(t.length).toBe(1);
    expect((t[0] as { by: string }).by).toBe("@a:x");
    expect(toastsOf(a, "bounced").length).toBe(0);
  });

  it("two starts at once settle on the earliest; the loser re-binds with a toast", async () => {
    const ra = srv.client("@a:x", { held: true }), rb = srv.client("@b:x", { held: true });
    const a = mk(ra), b = mk(rb);
    await a.load(); await b.load();
    await start(a);
    await start(b);
    ra.flush(); rb.flush();
    await settle();
    expect(a.van!.id).toBe(b.van!.id);
    expect(a.van!.sender).toBe("@a:x");
    expect(toastsOf(b, "rebound").length).toBe(1);
    expect(toastsOf(a, "rebound").length).toBe(0);
    expect(await start(b)).toBe("exists");
  });

  it("E2EE split (regression): a rival van gets our digest, the loser re-binds and is told its pieces do not count", async () => {
    // A plays van A, then closes the game
    const ra = srv.client("@a:x");
    const a = mk(ra);
    await a.load();
    await start(a);
    srv.t += 60_000;
    const p0 = spot(a);
    await a.place(p0.src, p0.x, p0.y);
    a.saveCache();
    const vanA = a.van!.id;
    a.dispose();
    srv.clients = srv.clients.filter((c) => c !== ra);
    // C: a new device that cannot decrypt anything older; nobody answers its hello, it starts van B
    srv.window = 0;
    srv.t += 60_000;
    const rc = srv.client("@c:x");
    const c = mk(rc);
    await c.load();
    const pStart = c.startVan(true);
    await vi.advanceTimersByTimeAsync(4100);
    expect(await pStart).toBe("ok");
    expect(c.van!.id).not.toBe(vanA);
    srv.t += 60_000;
    const q = spot(c);
    expect(await c.place(q.src, q.x, q.y)).toBe(true);
    // A opens the game again (its cache knows van A; van B is out of its window). Its hello gets
    // C's digest with van B only; A must answer with van A, which wins (earlier start)
    const a2 = mk(srv.client("@a:x"));
    await a2.load();
    expect(a2.van!.id).toBe(vanA);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(a2.van!.id).toBe(vanA);
    expect(c.van!.id).toBe(vanA); // no split
    const rb = toastsOf(c, "rebound");
    expect(rb.length).toBe(1);
    expect(rb[0]).toMatchObject({ by: "@a:x", lost: 1 });
    // today's boxes are free again in van A
    const r = spot(c);
    expect(await c.place(r.src, r.x, r.y)).toBe(true);
    expect(c.rep!.st.players["@c:x"]!.placed).toBe(1);
  });

  it("E2EE (regression): no van known but others played recently: Start warns (busy), hello is re-sent until a peer answers", async () => {
    const ra = srv.client("@a:x");
    const a = mk(ra);
    await a.load();
    await start(a);
    srv.t += 60_000;
    const p0 = spot(a);
    await a.place(p0.src, p0.x, p0.y);
    await a.saveMover(); // mover state: readable by every member, even a new E2EE device
    a.saveCache();
    const vanA = a.van!.id;
    a.dispose();
    srv.clients = srv.clients.filter((x) => x !== ra);
    srv.window = 0;
    srv.t += 60_000;
    const rc = srv.client("@c:x");
    const c = mk(rc);
    await c.load();
    expect(c.van).toBeNull();
    expect(c.othersRecent()).toBe(true);
    const ps = c.startVan();
    await vi.advanceTimersByTimeAsync(4100 + 8100);
    expect(await ps).toBe("busy");
    expect(rc.sent.filter((e) => e.type === EV.van).length).toBe(0);
    await c.saveMover(); // A will know C's mover, so A itself sends no hello at load
    // A opens the game later, without playing; only C's re-sent hello can reach it
    const a2 = mk(srv.client("@a:x"));
    await a2.load();
    for (let i = 0; i < 60 && !c.van; i++) { await vi.advanceTimersByTimeAsync(1000); c.tick(); }
    expect(c.van?.id).toBe(vanA);
    expect(rc.sent.filter((e) => e.type === EV.hello).length).toBeGreaterThanOrEqual(2);
    expect(await start(c)).toBe("exists");
  });

  it("answers a rival van of the same generation (or a move in one) with a digest, without being asked", async () => {
    const a = mk(srv.client("@a:x"));
    await a.load();
    await start(a);
    await vi.advanceTimersByTimeAsync(11_000);
    expect(a.sync.pending()).toBe(false);
    const v = a.van!;
    srv.t += 60_000;
    const b = srv.post("@c:x", EV.van, { v: 1, gen: v.gen, seed: 7, off: v.off, days: v.days, crew: 1, adj: 0 });
    expect(a.van!.id).toBe(v.id);
    expect(a.sync.pending()).toBe(true);
    await vi.advanceTimersByTimeAsync(11_000);
    expect(srv.log.filter((e) => e.type === EV.digest && e.sender === "@a:x").length).toBe(1);
    await vi.advanceTimersByTimeAsync(11_000);
    srv.post("@c:x", EV.place, { v: 1, van: b.event_id, day: 0, src: { slot: 0 }, x: 0, y: 0 });
    expect(a.sync.pending()).toBe(true);
  });

  it("a forced start skips the warning", async () => {
    srv.post("@b:x", EV.mover, { v: 1, color: 1, medals: [], garage: 0, vans: 0, ts: srv.t }, "@b:x");
    const c = mk(srv.client("@c:x"));
    await c.load();
    expect(c.othersRecent()).toBe(true);
    const p = c.startVan();
    await vi.advanceTimersByTimeAsync(13_000);
    expect(await p).toBe("busy");
    const p2 = c.startVan(true);
    await vi.advanceTimersByTimeAsync(4100);
    expect(await p2).toBe("ok");
  });

  it("a late joiner who cannot read history catches up through hello + digest", async () => {
    const a = mk(srv.client("@a:x"));
    await a.load();
    await start(a);
    for (let i = 0; i < 3; i++) { srv.t += 60_000; const p = spot(a); await a.place(p.src, p.x, p.y); }
    srv.window = 0; // Element has nothing of it loaded
    const rc = srv.client("@c:x");
    const c = mk(rc);
    await c.load();
    expect(c.van).toBeNull();
    expect(rc.sent.map((e) => e.type)).toEqual([EV.hello]);
    await vi.advanceTimersByTimeAsync(4000);
    expect(c.van?.id).toBe(a.van!.id);
    expect(stateHash(c.rep!.st)).toBe(stateHash(a.rep!.st));
  });

  it("a placement for an unknown van asks the room (hello)", async () => {
    const rc = srv.client("@c:x");
    const c = mk(rc);
    await c.load();
    await vi.advanceTimersByTimeAsync(25_000);
    rc.sent.length = 0;
    srv.post("@a:x", EV.place, { v: 1, van: "$unknown", day: 0, src: { slot: 0 }, x: 0, y: 0 });
    expect(rc.sent.map((e) => e.type)).toEqual([EV.hello]);
  });

  it("never puts pending events into a digest, and rejects forged digest rows", async () => {
    const ra = srv.client("@a:x");
    const a = mk(ra);
    await a.load();
    await start(a);
    ra.failSend = true;
    const p = spot(a);
    void a.place(p.src, p.x, p.y);
    expect(a.pendingCount()).toBe(1);
    for (const part of a.digest()) expect(JSON.stringify(part)).not.toContain("~pending");
    await settle();
    expect(toastsOf(a, "sendFailed").length).toBe(1);
    expect(a.pendingCount()).toBe(0);
    // a forged digest: an oversized note and a slot 7 are dropped, the van stays the same
    const before = stateHash(a.rep!.st);
    srv.post("@evil:x", EV.digest, { v: 1, part: 0, of: 1, vans: [{ id: a.van!.id, sender: "@a:x", ts: a.van!.ts, v: 1, gen: a.van!.gen, seed: a.van!.seed, off: a.van!.off, days: a.van!.days, crew: a.van!.crew, adj: a.van!.adj }], who: ["@evil:x"], evs: [["$f1", 0, srv.t, 0, 0, 7, 0, 0], ["$f2", 0, srv.t, 1, [0, 0], 0, "x".repeat(400), 0]], movers: {} });
    expect(stateHash(a.rep!.st)).toBe(before);
    expect(a.log.events.$f1).toBeUndefined();
  });

  it("restores a running van from the local cache after a reload when nobody else is online", async () => {
    const a = mk(srv.client("@a:x"));
    await a.load();
    await start(a);
    srv.t += 60_000;
    const p = spot(a);
    await a.place(p.src, p.x, p.y);
    a.saveCache();
    const hash = stateHash(a.rep!.st);
    srv.window = 0;
    const a2 = mk(srv.client("@a:x"));
    await a2.load();
    expect(a2.van?.id).toBe(a.van!.id);
    expect(stateHash(a2.rep!.st)).toBe(hash);
  });
});

describe("Store: own mover state", () => {
  it("saves as state when allowed, else falls back to the timeline (and remembers)", async () => {
    const ra = srv.client("@a:x");
    const a = mk(ra);
    await a.load();
    expect(await a.saveMover()).toBe("state");
    ra.stateForbidden = true;
    expect(await a.saveMover()).toBe("timeline");
    expect(a.isStateBlocked()).toBe(true);
    expect(await a.saveMover()).toBe("timeline");
    expect(ra.sent.filter((e) => e.type === EV.mover && e.state_key === undefined).length).toBe(2);
  });

  it("goes straight to the timeline when the power levels say members may not send it", async () => {
    srv.post("@admin:x", "m.room.power_levels", { users: { "@admin:x": 100 }, state_default: 50 }, "");
    const ra = srv.client("@a:x");
    const a = mk(ra);
    await a.load();
    expect(a.canSaveState()).toBe(false);
    expect(await a.saveMover()).toBe("timeline");
    expect(ra.sent.every((e) => e.state_key === undefined)).toBe(true);
    expect(a.canOpenMoverState()).toBe(false); // no requestMore on the fake, not an admin
  });

  it("room v12: the creator may save state and open the mover type, though not in power_levels.users", async () => {
    srv.post("@a:x", "m.room.create", { room_version: "12" }, "");
    srv.post("@a:x", "m.room.power_levels", { users: {}, users_default: 0, state_default: 50, events: { "m.room.power_levels": 100 } }, "");
    const ra = srv.client("@a:x");
    const a = mk(ra);
    (ra as unknown as { requestMore: () => Promise<boolean> }).requestMore = async () => true;
    await a.load();
    expect(a.canSaveState()).toBe(true);
    expect(a.canOpenMoverState()).toBe(true);
    const b = mk(srv.client("@b:x"));
    await b.load();
    expect(b.canSaveState()).toBe(false);
  });

  it("keeps the newest power levels when the host returns state history newest first (next.marcade.app)", async () => {
    srv.post("@admin:x", "m.room.power_levels", { users: { "@admin:x": 100 }, state_default: 50 }, "");
    srv.t += 60_000;
    srv.post("@admin:x", "m.room.power_levels", { users: { "@admin:x": 100 }, state_default: 50, events: { [EV.mover]: 0 } }, "");
    const ra = srv.client("@a:x");
    ra.stateHistory = true;
    const a = mk(ra);
    await a.load();
    expect(a.canSaveState()).toBe(true);
    expect(await a.saveMover()).toBe("state");
    // an old copy pushed later does not win either
    ra.deliver({ ...srv.log[0]!, event_id: "$old-again" });
    expect(a.canSaveState()).toBe(true);
  });

  it("takes other movers only when newer, and never someone else's state under my key", async () => {
    const a = mk(srv.client("@a:x"));
    await a.load();
    srv.post("@b:x", EV.mover, { v: 1, color: 3, medals: ["first_klonk", "nope"], garage: 10, vans: 1, ts: 100 }, "@b:x");
    expect(a.log.movers["@b:x"]!.medals).toEqual(["first_klonk"]);
    srv.post("@b:x", EV.mover, { v: 1, color: 1, medals: [], garage: 0, vans: 0, ts: 50 }, "@b:x");
    expect(a.color("@b:x")).toBe(3);
    srv.post("@evil:x", EV.mover, { v: 1, color: 0, medals: [], garage: 0, vans: 0, ts: 999 }, "@b:x");
    expect(a.color("@b:x")).toBe(3);
  });

  it("names come from m.room.member, never a raw mxid", async () => {
    const ra = srv.client("@anna:x");
    const a = mk(ra);
    await a.load();
    expect(a.name("@bob:x")).toBe("bob");
    srv.join("@bob:x");
    expect(a.name("@bob:x")).toBe("Bob");
  });
});

describe("Store: medals, stars, the end", () => {
  it("earns First Klonk with the first placement and today's first star", async () => {
    const a = mk(srv.client("@a:x"));
    await a.load();
    await start(a);
    srv.t += 60_000;
    const p = spot(a);
    await a.place(p.src, p.x, p.y);
    expect(a.mover.medals).toContain("first_klonk");
    expect(toastsOf(a, "medal").length).toBeGreaterThanOrEqual(1);
    expect(a.stars()).toBeGreaterThanOrEqual(1);
    expect(a.level()).toBe(1);
  });

  it("a van whose last day passed ends as a second trip; the end settles after the grace; a new van can start", async () => {
    const a = mk(srv.client("@a:x"));
    await a.load();
    await start(a);
    const days = a.van!.days;
    srv.t += (days + 1) * DAY_MS;
    a.tick();
    expect(a.rep!.st.ended?.kind).toBe("trip");
    expect(a.settled).toBe(false);
    vi.advanceTimersByTime(4100);
    a.tick();
    expect(a.settled).toBe(true);
    expect(a.canStart()).toBe(true);
    const gen = a.van!.gen;
    expect(await start(a)).toBe("ok");
    expect(a.van!.gen).toBe(gen + 1);
    expect(a.ended.size).toBe(1);
  });

  it("keeps the credit list per user and room", async () => {
    const a = mk(srv.client("@a:x"));
    await a.load();
    expect(a.credit()).toBe(0);
    expect(localStorage.getItem(LS.credit + "@a:x|!room:test")).toBeNull();
  });
});
