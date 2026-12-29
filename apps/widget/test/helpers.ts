/** Test helpers: an in-memory localStorage and a fake homeserver with several widget clients. */
import type { Room, RoomEvent } from "../src/net/room";

export class MemStorage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
}

export function installStorage(): MemStorage {
  const s = new MemStorage();
  Object.defineProperty(globalThis, "localStorage", { value: s, configurable: true, writable: true });
  return s;
}

/**
 * A fake homeserver. Every send gets an id and the server clock as origin_server_ts. Delivery to
 * each client is immediate unless the client is `held` (then events queue until `flush`), which
 * simulates E2EE latency and races. `window` limits what read_events returns (Element only sees
 * its loaded timeline).
 */
export class FakeServer {
  t = 1_780_000_000_000; // a Thursday, 2026-05-28
  log: RoomEvent[] = [];
  clients: FakeRoom[] = [];
  window = 1000;
  private n = 0;

  client(me: string, opts: { held?: boolean; mode?: "matrix" | "local" } = {}) {
    const c = new FakeRoom(this, me, opts.mode ?? "matrix");
    c.held = !!opts.held;
    this.clients.push(c);
    return c;
  }

  post(sender: string, type: string, content: object, stateKey?: string): RoomEvent {
    const e: RoomEvent = { type, sender, content: JSON.parse(JSON.stringify(content)) as Record<string, unknown>, event_id: `$e${String(++this.n).padStart(5, "0")}`, ts: this.t, ...(stateKey !== undefined ? { state_key: stateKey } : {}) };
    this.log.push(e);
    for (const c of this.clients) c.deliver(e);
    return e;
  }

  join(uid: string) { return this.post(uid, "m.room.member", { membership: "join", displayname: uid.slice(1, 2).toUpperCase() + uid.slice(2).split(":")[0] }, uid); }
}

export class FakeRoom implements Room {
  readonly widgetId = "w1";
  readonly clientId = "io.element.web";
  readonly roomId = "!room:test";
  myName: string;
  ready = Promise.resolve(true);
  names = new Map<string, string>();
  held = false;
  queue: RoomEvent[] = [];
  sent: RoomEvent[] = [];
  failSend = false;
  /** while set, send() waits for it (the server answer is slow) */
  gate: Promise<void> | null = null;
  stateForbidden = false;
  /** read state like next.marcade.app's rust-sdk driver: the whole history, newest first */
  stateHistory = false;
  private subs: ((e: RoomEvent) => void)[] = [];
  medals: { action: string; data: object }[] = [];

  constructor(private srv: FakeServer, readonly me: string, readonly mode: "matrix" | "local") {
    this.myName = me;
  }

  deliver(e: RoomEvent) {
    if (e.type === "m.room.member" && e.state_key && typeof e.content.displayname === "string") this.names.set(e.state_key, e.content.displayname);
    if (this.held) this.queue.push(e); else this.subs.forEach((f) => f(e));
  }
  flush(order?: (q: RoomEvent[]) => RoomEvent[]) {
    const q = order ? order(this.queue) : this.queue;
    this.queue = [];
    for (const e of q) this.subs.forEach((f) => f(e));
  }
  async readState(type: string, stateKey?: string) {
    if (this.stateHistory) return this.srv.log.filter((e) => e.type === type && e.state_key !== undefined && (stateKey === undefined || e.state_key === stateKey)).reverse();
    const latest = new Map<string, RoomEvent>();
    for (const e of this.srv.log) if (e.type === type && e.state_key !== undefined && (stateKey === undefined || e.state_key === stateKey)) latest.set(e.state_key, e);
    return [...latest.values()];
  }
  async readTimeline(type: string, limit: number) {
    return this.srv.log.slice(Math.max(0, this.srv.log.length - this.srv.window)).filter((e) => e.type === type && e.state_key === undefined).slice(-limit).reverse();
  }
  async sendState(type: string, key: string, content: object) {
    if (this.failSend || this.stateForbidden) throw new Error("M_FORBIDDEN");
    this.sent.push(this.srv.post(this.me, type, content, key));
  }
  async send(type: string, content: object) {
    if (this.gate) await this.gate;
    if (this.failSend) throw new Error("offline");
    const e = this.srv.post(this.me, type, content);
    this.sent.push(e);
    return { event_id: e.event_id };
  }
  onEvent(cb: (e: RoomEvent) => void) { this.subs.push(cb); }
  marcade = async (action: string, data: object) => { this.medals.push({ action, data }); return {}; };
}

/** Let queued microtasks and resolved promises run. */
export const settle = async (n = 5) => { for (let i = 0; i < n; i++) await Promise.resolve(); };
