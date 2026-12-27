import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setShift } from "../src/clock";
import { capabilitiesFor } from "../src/net/capabilities";
import { LOCAL_LOG, LOCAL_LOG_MAX, LocalRoom, MatrixRoom, toEv, wantsMatrix, type RoomEvent } from "../src/net/room";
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
  async readStateEvents(type: string) { return type === "m.room.member" ? [{ type, sender: "@a:x", state_key: "@a:x", content: { displayname: "Anni" } }] : []; }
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

  it("asks for more capabilities later and resolves when approved", async () => {
    const { api, room } = mk();
    const p = room.requestMore(["cap.x"]);
    api.approved.add("cap.x");
    expect(await p).toBe(true);
    expect(api.calls).toContain("update");
  });
});
