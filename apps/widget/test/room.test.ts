import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setShift } from "../src/clock";
import { capabilitiesFor } from "../src/net/capabilities";
import { latestState, LOCAL_LOG, LOCAL_LOG_MAX, LocalRoom, MatrixRoom, toEv, wantsMatrix, type RoomEvent } from "../src/net/room";
import { installStorage, settle } from "./helpers";

const q = (s: string) => new URLSearchParams(s);
const wait = (ms = 20) => new Promise((r) => setTimeout(r, ms));

describe("connectRoom choice", () => {
  it("uses Matrix only with a widget id, embedded, and without mode=local", () => {
    expect(wantsMatrix(q("widgetId=w"), true)).toBe(true);
    expect(wantsMatrix(q("matrix_widget_id=w"), true)).toBe(true);
    expect(wantsMatrix(q("widgetId=w"), false)).toBe(false);
    expect(wantsMatrix(q("widgetId=w&mode=local"), true)).toBe(false);
    expect(wantsMatrix(q(""), true)).toBe(false);
  });
});

describe("toEv", () => {
  it("normalises widget API events and rejects junk", () => {
    expect(toEv({ type: "x", sender: "@a:b", event_id: "$1", origin_server_ts: 5, content: { a: 1 } })).toEqual({ type: "x", sender: "@a:b", event_id: "$1", ts: 5, content: { a: 1 }, state_key: undefined });
    expect(toEv({ type: "x", sender: "@a:b", content: [1, 2] })!.content).toEqual({});
    expect(toEv({ type: 3, sender: "@a:b" } as never)).toBeNull();
    expect(toEv(null as never)).toBeNull();
  });
});

describe("latestState", () => {
  it("keeps the newest event per (type, state_key) in any host order", () => {
    const ev = (type: string, key: string | undefined, ts: number, id: string): RoomEvent => ({ type, sender: "@a:x", content: { id }, event_id: id, ts, state_key: key });
    const hist = [ev("m.room.power_levels", "", 300, "$new"), ev("m.room.member", "@b:x", 250, "$bnew"), ev("m.room.power_levels", "", 100, "$old"), ev("m.room.member", "@b:x", 50, "$bold"), ev("m.room.member", "@c:x", 10, "$c"), ev("x", undefined, 999, "$tl")];
    const ids = (l: RoomEvent[]) => l.map((e) => e.event_id).sort();
    expect(ids(latestState(hist))).toEqual(["$bnew", "$c", "$new"]);
    expect(ids(latestState([...hist].reverse()))).toEqual(["$bnew", "$c", "$new"]);
  });
});

describe("LocalRoom", () => {
  let rooms: LocalRoom[] = [];
  beforeEach(() => { installStorage(); setShift(0); rooms = []; });
  afterEach(() => { rooms.forEach((r) => r.close()); setShift(0); });
  const mk = (s: string) => { const r = new LocalRoom(q(s)); rooms.push(r); return r; };

  it("derives a local user id from &name=", () => {
    const a = mk("mode=local&name=Uschi Ö");
    expect(a.me).toBe("@uschi-:local");
    expect(a.myName).toBe("Uschi Ö");
    expect(a.roomId).toBe("local");
  });

  it("delivers its own echo and the other tab's events, with names", async () => {
    const a = mk("name=A"), b = mk("name=B");
    const gotA: RoomEvent[] = [], gotB: RoomEvent[] = [];
    a.onEvent((e) => gotA.push(e));
    b.onEvent((e) => gotB.push(e));
    const r = await a.send("io.honkhilde.hello", { v: 1 });
    await settle();
    expect(gotA.map((e) => e.event_id)).toEqual([r.event_id]);
    await wait();
    expect(gotB.map((e) => e.event_id)).toEqual([r.event_id]);
    expect(b.names.get(a.me)).toBe("A");
    expect(r.event_id.startsWith("$local-")).toBe(true);
  });

  it("stamps events with the shifted dev clock", async () => {
    setShift(48 * 3600_000);
    const a = mk("name=A");
    const before = Date.now();
    await a.send("io.honkhilde.hello", { v: 1 });
    const [e] = await a.readTimeline("io.honkhilde.hello", 1);
    expect(e!.ts).toBeGreaterThanOrEqual(before + 48 * 3600_000);
  });

  it("reads the timeline newest first and state as the latest per key; keeps the last 1500", async () => {
    const a = mk("name=A");
    for (let i = 0; i < 3; i++) await a.send("t", { i });
    await a.sendState("s", a.me, { n: 1 });
    await a.sendState("s", a.me, { n: 2 });
    expect((await a.readTimeline("t", 2)).map((e) => e.content.i)).toEqual([2, 1]);
    expect((await a.readTimeline("s", 9))).toEqual([]);
    const st = await a.readState("s");
    expect(st.length).toBe(1);
    expect(st[0]!.content.n).toBe(2);
    for (let i = 0; i < LOCAL_LOG_MAX + 5; i++) await a.send("t", { i });
    expect((JSON.parse(localStorage.getItem(LOCAL_LOG)!) as unknown[]).length).toBe(LOCAL_LOG_MAX);
  });

  it("survives a corrupt log", async () => {
    localStorage.setItem(LOCAL_LOG, "{nope");
    const a = mk("name=A");
    expect(await a.readTimeline("t", 5)).toEqual([]);
    localStorage.setItem(LOCAL_LOG, JSON.stringify({ not: "an array" }));
    expect(await a.readState("s")).toEqual([]);
  });
});

/** A stand-in for matrix-widget-api's WidgetApi: records calls, lets the test fire to-widget actions. */
class FakeApi {
  calls: string[] = [];
  caps: string[] = [];
  approved = new Set<string>();
  replies: unknown[] = [];
  handlers = new Map<string, ((ev: CustomEvent) => void)[]>();
  onceH = new Map<string, () => void>();
  sentActions: [string, unknown][] = [];
  transport = {
    timeoutSeconds: 10,
    reply: (req: unknown, data: unknown) => { this.replies.push({ req, data }); },
    send: async (action: string, data: unknown) => { this.sentActions.push([action, data]); return {}; },
  };
  requestCapabilities(c: string[]) { this.calls.push("requestCapabilities"); this.caps.push(...c); }
  requestCapability(c: string) { this.caps.push(c); }
  on(name: string, f: (ev: CustomEvent) => void) { const l = this.handlers.get(name) ?? []; l.push(f); this.handlers.set(name, l); }
  once(name: string, f: () => void) { this.onceH.set(name, f); }
  start() { this.calls.push("start"); }
  async sendContentLoaded() { this.calls.push("contentLoaded"); }
  hasCapability(c: string) { return this.approved.has(c); }
  async updateRequestedCapabilities() { this.calls.push("update"); }
  stateHistory: Record<string, unknown>[] | null = null;
  async readStateEvents(type: string) {
    if (this.stateHistory) return this.stateHistory.filter((e) => e.type === type);
    return type === "m.room.member" ? [{ type, sender: "@a:x", state_key: "@a:x", content: { displayname: "Anni" } }] : [];
  }
  async readRoomEvents() { return [{ type: "t", sender: "@a:x", event_id: "$1", origin_server_ts: 1, content: {} }, { type: "t", sender: "@a:x", state_key: "", content: {} }]; }
  async sendStateEvent() { this.calls.push("sendState"); }
  async sendRoomEvent() { return { event_id: "$new" }; }
  fire(action: string, data: unknown) {
    const ev = new CustomEvent(`action:${action}`, { detail: { action, data }, cancelable: true });
    for (const f of this.handlers.get(`action:${action}`) ?? []) f(ev);
    return ev;
  }
}

describe("MatrixRoom", () => {
  beforeEach(() => { installStorage(); vi.useRealTimers(); });
  const mk = (clientId = "io.element.web") => {
    const api = new FakeApi();
    const room = new MatrixRoom(api as never, q(`widgetId=w1&userId=@me:x&roomId=!r:x&displayName=@me:x&clientId=${clientId}`));
    return { api, room };
  };

  it("requests the final capability list synchronously, before start()", () => {
    const { api } = mk();
    expect(api.calls.slice(0, 2)).toEqual(["requestCapabilities", "start"]);
    expect(api.caps).toEqual(capabilitiesFor("io.element.web"));
    expect(mk("io.element.marcade").api.caps).toEqual(capabilitiesFor("io.element.marcade"));
  });

  it("acks send_event and update_state, and buffers them until the first listener", () => {
    const { api, room } = mk();
    const e1 = api.fire("send_event", { type: "io.honkhilde.hello", sender: "@b:x", event_id: "$h", origin_server_ts: 9, content: { v: 1 } });
    api.fire("update_state", { state: [{ type: "m.room.member", sender: "@b:x", state_key: "@b:x", event_id: "$m", content: { membership: "join", displayname: "Bea" } }] });
    expect(e1.defaultPrevented).toBe(true);
    expect(api.replies.length).toBe(2);
    const got: RoomEvent[] = [];
    room.onEvent((e) => got.push(e));
    expect(got.map((e) => e.event_id)).toEqual(["$h", "$m"]);
    expect(room.names.get("@b:x")).toBe("Bea");
    api.fire("send_event", { type: "x", sender: "@b:x", event_id: "$2", content: {} });
    expect(got.length).toBe(3);
  });

  it("acks theme, config and language actions and forwards the language", () => {
    const { api, room } = mk();
    const langs: (string | undefined)[] = [];
    room.onLanguage((l) => langs.push(l));
    api.fire("theme_change", {});
    api.fire("widget_config", {});
    api.fire("language_change", { lang: "de" });
    expect(api.replies.length).toBe(3);
    expect(langs).toEqual(["de"]);
  });

  it("takes names from m.room.member once ready, never the raw mxid from the URL", async () => {
    const { api, room } = mk();
    expect(room.myName).toBe("@me:x");
    api.onceH.get("ready")!();
    expect(await room.ready).toBe(true);
    await settle(10);
    expect(room.names.get("@a:x")).toBe("Anni");
    expect(room.handshake()).toBe(true);
  });

  it("drops state events from timeline reads, and sends Marcade actions through the transport", async () => {
    const { api, room } = mk();
    expect((await room.readTimeline("t", 5)).map((e) => e.event_id)).toEqual(["$1"]);
    expect(await room.send("t", {})).toEqual({ event_id: "$new" });
    await room.marcade("io.marcade.medal", { id: "first_klonk" });
    expect(api.sentActions).toEqual([["io.marcade.medal", { id: "first_klonk" }]]);
  });

  it("reads state as the newest copy per key when the host returns history newest first", async () => {
    const { api, room } = mk();
    api.stateHistory = [
      { type: "m.room.power_levels", sender: "@a:x", state_key: "", event_id: "$p2", origin_server_ts: 200, content: { users_default: 0, events: { x: 0 } } },
      { type: "m.room.member", sender: "@b:x", state_key: "@b:x", event_id: "$m2", origin_server_ts: 150, content: { membership: "join", displayname: "Bea neu" } },
      { type: "m.room.power_levels", sender: "@a:x", state_key: "", event_id: "$p1", origin_server_ts: 100, content: { users_default: 0 } },
      { type: "m.room.member", sender: "@b:x", state_key: "@b:x", event_id: "$m1", origin_server_ts: 50, content: { membership: "join", displayname: "Bea alt" } },
    ];
    expect((await room.readState("m.room.power_levels", "")).map((e) => e.event_id)).toEqual(["$p2"]);
    api.onceH.get("ready")!();
    await room.ready;
    await settle(10);
    expect(room.names.get("@b:x")).toBe("Bea neu");
    // an older member event pushed later does not overwrite the newer name
    api.fire("update_state", { state: [api.stateHistory[3]] });
    expect(room.names.get("@b:x")).toBe("Bea neu");
  });

  it("reads the Marcade Player's catalog template too (matrix_user_id, …), and ignores unsubstituted placeholders", () => {
    const api = new FakeApi();
    // regression: with the Player's template the game had no user id (me = "")
    const room = new MatrixRoom(api as never, q("widgetId=w1&matrix_user_id=@mira:m&matrix_room_id=!r:m&matrix_display_name=mira&matrix_client_id=io.element.marcade&userId=$matrix_user_id"));
    expect(room.me).toBe("@mira:m");
    expect(room.roomId).toBe("!r:m");
    expect(room.myName).toBe("mira");
    expect(room.clientId).toBe("io.element.marcade");
    expect(api.caps).toEqual(capabilitiesFor("io.element.marcade"));
    expect(wantsMatrix(q("matrix_widget_id=$matrix_widget_id"), true)).toBe(false);
  });

  it("asks for more capabilities later and resolves when approved", async () => {
    const { api, room } = mk();
    const p = room.requestMore(["cap.x"]);
    api.approved.add("cap.x");
    expect(await p).toBe(true);
    expect(api.calls).toContain("update");
  });
});
