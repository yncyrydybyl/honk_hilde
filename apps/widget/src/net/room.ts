/**
 * The room: Matrix (widget API) or local (BroadcastChannel + localStorage, for dev, tests and
 * opening the URL outside a Matrix client).
 *
 * Room data model (GAME.md §6.1, all custom types under io.honkhilde.*):
 *   io.honkhilde.van     timeline  a van starts {gen, seed, off, days, crew, adj}; event id = van id
 *   io.honkhilde.place   timeline  a placement {van, day, src, x, y}
 *   io.honkhilde.note    timeline  a sticky note {van, cells, preset?, text?, want?}
 *   io.honkhilde.ferdl   timeline  Neighbour Ferdl carries a box out {van, day, x, y}
 *   io.honkhilde.mover   state, state_key = own mxid (timeline fallback): colour, medals, garage, vans
 *   io.honkhilde.hello   timeline  "I just opened the game and miss data, please send a digest"
 *   io.honkhilde.digest  timeline  a peer's compact copy of the room log (net/sync.ts)
 *
 * Read only: m.room.member (names, new members), m.room.power_levels (state or timeline for the
 * mover), m.room.create (room v12+: the creators outrank power_levels.users). Plus, only in Element Web/Desktop: io.element.widgets.layout (ui/fullscreen.ts).
 */
import { WidgetApi, WidgetApiToWidgetAction, type IWidgetApiRequest, type IRoomEvent } from "matrix-widget-api";
import { now } from "../clock";
import { capabilitiesFor, MEMBER } from "./capabilities";

export interface RoomEvent {
  type: string;
  sender: string;
  content: Record<string, unknown>;
  event_id: string;
  ts: number;
  state_key?: string;
}

export interface Room {
  readonly mode: "matrix" | "local";
  readonly me: string;
  /** widget id in the room (Matrix mode), the key in Element's layout event */
  readonly widgetId: string;
  /** MSC2873 client id: io.element.web, io.element.marcade, io.element.android.x, or "" */
  readonly clientId: string;
  /** room id from the URL ("" if missing; "local" offline); keys the per-room save */
  readonly roomId: string;
  myName: string;
  /** resolves true once the client approved the capabilities, false after 60 s without a handshake */
  ready: Promise<boolean>;
  /** whether the client ever started the capability handshake (Matrix only) */
  handshake?: () => boolean;
  readState(type: string, stateKey?: string): Promise<RoomEvent[]>;
  readTimeline(type: string, limit: number): Promise<RoomEvent[]>;
  sendState(type: string, key: string, content: object): Promise<void>;
  send(type: string, content: object): Promise<{ event_id: string }>;
  onEvent(cb: (e: RoomEvent) => void): void;
  names: Map<string, string>;
  onLanguage?: (cb: (lang?: string) => void) => void;
  /** Matrix only: whether the client approved a capability */
  has?: (cap: string) => boolean;
  /** Matrix only: ask for more capabilities later (MSC2974); resolves true when approved */
  requestMore?: (caps: string[]) => Promise<boolean>;
  /** Matrix only: a Marcade host action such as io.marcade.medal (net/marcade.ts); other hosts refuse it */
  marcade?: (action: string, data: object) => Promise<unknown>;
}

/**
 * The first of several URL parameter names that is set. Hosts use different names: the game's own
 * template (userId, roomId, …) or the Marcade Player's catalog template (matrix_user_id,
 * matrix_room_id, …). A placeholder a host did not substitute ("$matrix_user_id") counts as unset.
 */
export function param(q: URLSearchParams, ...names: string[]): string | null {
  for (const n of names) {
    const v = q.get(n);
    if (v && !v.startsWith("$")) return v;
  }
  return null;
}

/** The client that hosts the widget, from the MSC2873 `clientId` URL template variable. */
export const clientIdOf = (q: URLSearchParams) => param(q, "clientId", "client_id", "matrix_client_id") ?? "";

/** Normalise a raw event (from the widget API or the local log); null if it is not one. */
export function toEv(e: IRoomEvent | Record<string, unknown>): RoomEvent | null {
  const o = e as Record<string, unknown>;
  if (!o || typeof o.type !== "string" || typeof o.sender !== "string") return null;
  const c = o.content;
  return {
    type: o.type,
    sender: o.sender,
    content: (c && typeof c === "object" && !Array.isArray(c) ? c : {}) as Record<string, unknown>,
    event_id: typeof o.event_id === "string" ? o.event_id : "",
    ts: Number(o.origin_server_ts ?? o.ts ?? 0) || 0,
    state_key: typeof o.state_key === "string" ? o.state_key : undefined,
  };
}

/**
 * Only the newest event per (type, state_key), by origin_server_ts. Hosts disagree on what
 * read_events with a state key returns: Element gives the current state, next.marcade.app (rust-sdk
 * driver) gives history from /messages, newest first, old m.room.power_levels and m.room.member
 * included. Taking the last one read would pick the oldest. Ties keep the one seen first.
 */
export function latestState(events: readonly RoomEvent[]): RoomEvent[] {
  const best = new Map<string, RoomEvent>();
  for (const e of events) {
    if (e.state_key === undefined) continue;
    const k = JSON.stringify([e.type, e.state_key]);
    const o = best.get(k);
    if (!o || e.ts > o.ts) best.set(k, e);
  }
  return [...best.values()];
}

// ---------------------------------------------------------------- Matrix

/** Events buffered before anybody listens (Element pushes the room state once, right after approval). */
const BUF_MAX = 2000;

export class MatrixRoom implements Room {
  readonly mode = "matrix" as const;
  readonly me: string;
  readonly widgetId: string;
  readonly clientId: string;
  readonly roomId: string;
  myName: string;
  ready: Promise<boolean>;
  names = new Map<string, string>();
  private subs: ((e: RoomEvent) => void)[] = [];
  private buf: RoomEvent[] | null = [];
  private langSubs: ((l?: string) => void)[] = [];
  private shook = false;
  private nameTs = new Map<string, number>();

  /** Must run synchronously at module load: Element sends its capabilities request once, on iframe load. */
  constructor(private api: WidgetApi, q: URLSearchParams) {
    this.me = param(q, "userId", "matrix_user_id") ?? "";
    // only a first guess: names come from m.room.member (the Player may hand over the raw mxid)
    this.myName = param(q, "displayName", "matrix_display_name") ?? this.me;
    this.widgetId = param(q, "widgetId", "matrix_widget_id") ?? "";
    this.clientId = clientIdOf(q);
    this.roomId = param(q, "roomId", "matrix_room_id") ?? "";
    api.requestCapabilities(capabilitiesFor(this.clientId));
    const ack = (ev: CustomEvent<IWidgetApiRequest>) => { ev.preventDefault(); api.transport.reply(ev.detail, {}); };
    api.on(`action:${WidgetApiToWidgetAction.SendEvent}`, (ev: CustomEvent<IWidgetApiRequest>) => {
      ack(ev);
      const e = toEv(ev.detail.data as unknown as Record<string, unknown>);
      if (e) this.emit(e);
    });
    api.on(`action:${WidgetApiToWidgetAction.UpdateState}`, (ev: CustomEvent<IWidgetApiRequest>) => {
      ack(ev);
      const st = (ev.detail.data as { state?: unknown[] }).state ?? [];
      for (const raw of st) { const e = toEv(raw as Record<string, unknown>); if (e) this.emit(e); }
    });
    api.on(`action:${WidgetApiToWidgetAction.Capabilities}`, () => { this.shook = true; });
    api.on(`action:${WidgetApiToWidgetAction.ThemeChange}`, ack);
    api.on(`action:${WidgetApiToWidgetAction.WidgetConfig}`, ack);
    api.on(`action:${WidgetApiToWidgetAction.LanguageChange}`, (ev: CustomEvent<IWidgetApiRequest>) => {
      ack(ev);
      const l = (ev.detail.data as { lang?: string }).lang;
      this.langSubs.forEach((f) => f(l));
    });
    api.transport.timeoutSeconds = 30;
    api.start();
    api.sendContentLoaded?.()?.catch?.(() => undefined);
    this.ready = new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), 60_000);
      api.once("ready", () => { clearTimeout(timer); this.shook = true; resolve(true); });
    });
    void this.ready.then((ok) => { if (ok) void this.loadNames(); });
  }

  handshake() { return this.shook; }

  /** A Marcade host action (net/marcade.ts): answered by the Marcade app, refused by other hosts. */
  marcade(action: string, data: object): Promise<unknown> {
    return this.api.transport.send(action, data as Record<string, unknown>);
  }

  private emit(e: RoomEvent) {
    if (e.type === MEMBER && e.state_key) this.noteName(e.state_key, e.content.displayname, e.ts);
    if (this.buf) { if (this.buf.length < BUF_MAX) this.buf.push(e); return; }
    this.subs.forEach((f) => f(e));
  }

  private noteName(uid: string, n: unknown, ts = 0) {
    const seen = this.nameTs.get(uid) ?? 0;
    if (ts && seen && ts < seen) return; // an older member event than the one we have
    this.nameTs.set(uid, Math.max(seen, ts));
    if (typeof n !== "string" || !n.trim()) return;
    const name = n.trim().slice(0, 64);
    this.names.set(uid, name);
    if (uid === this.me) this.myName = name;
  }

  private async loadNames() {
    try {
      for (const e of await this.readState(MEMBER)) if (e.state_key) this.noteName(e.state_key, e.content.displayname, e.ts);
    } catch { /* names are cosmetic */ }
  }

  onLanguage(cb: (l?: string) => void) { this.langSubs.push(cb); }

  // never pass a room id: Element would treat it as cross-room access (playbook B2.1)
  async readState(type: string, stateKey?: string) {
    const r = await this.api.readStateEvents(type, 200, stateKey);
    return latestState(r.map(toEv).filter((e): e is RoomEvent => !!e && e.type === type));
  }
  async readTimeline(type: string, limit: number) {
    const r = await this.api.readRoomEvents(type, limit);
    return r.map(toEv).filter((e): e is RoomEvent => !!e && e.state_key === undefined);
  }
  async sendState(type: string, key: string, content: object) {
    await this.api.sendStateEvent(type, key, content);
  }
  async send(type: string, content: object) {
    const r = await this.api.sendRoomEvent(type, content);
    return { event_id: r.event_id ?? "" };
  }
  onEvent(cb: (e: RoomEvent) => void) {
    this.subs.push(cb);
    const b = this.buf;
    if (b) { this.buf = null; for (const e of b) this.subs.forEach((f) => f(e)); }
  }
  has(cap: string) { return this.api.hasCapability(cap); }
  async requestMore(caps: string[]) {
    try {
      this.api.requestCapabilities(caps);
      await this.api.updateRequestedCapabilities();
    } catch { return false; }
    for (let i = 0; i < 240; i++) {
      if (caps.every((c) => this.api.hasCapability(c))) return true;
      await new Promise((r) => setTimeout(r, 500));
    }
    return false;
  }
}

// ---------------------------------------------------------------- local

export const LOCAL_LOG = "honkhilde.local.log";
export const LOCAL_LOG_MAX = 1500;
export const LOCAL_CHANNEL = "honk-hilde";

type Logged = RoomEvent & { sender_name?: string };

let seq = 0;
const newId = () => `$local-${now().toString(36)}-${(seq++).toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

/** Two tabs with `?mode=local&name=A` / `&name=B` play together through a BroadcastChannel and a shared log. */
export class LocalRoom implements Room {
  readonly mode = "local" as const;
  readonly me: string;
  readonly widgetId = "";
  readonly roomId = "local";
  readonly clientId: string;
  myName: string;
  ready = Promise.resolve(true);
  names = new Map<string, string>();
  private ch: BroadcastChannel | null = null;
  private subs: ((e: RoomEvent) => void)[] = [];

  constructor(q: URLSearchParams) {
    this.clientId = clientIdOf(q);
    let name = (q.get("name") ?? "").trim().slice(0, 32);
    if (!name) {
      name = localStorage.getItem("honkhilde.local.name") ?? "";
      if (!name) {
        name = `Mover ${Math.floor(Math.random() * 900 + 100)}`;
        localStorage.setItem("honkhilde.local.name", name);
      }
    }
    this.myName = name;
    this.me = `@${name.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "mover"}:local`;
    this.names.set(this.me, name);
    for (const e of this.log()) if (e.sender_name) this.names.set(e.sender, e.sender_name);
    try {
      this.ch = new BroadcastChannel(LOCAL_CHANNEL);
      this.ch.onmessage = (m: MessageEvent) => {
        const e = toEv(m.data as Record<string, unknown>);
        if (!e) return;
        const n = (m.data as Logged).sender_name;
        if (typeof n === "string" && e.sender !== this.me) this.names.set(e.sender, n.slice(0, 32));
        this.subs.forEach((f) => f(e));
      };
    } catch { /* single tab */ }
  }

  close() { this.ch?.close(); this.ch = null; }

  /** Local mode stands in for a Marcade host: medals and progress are only recorded (e2e reads them). */
  readonly reported: { action: string; data: object }[] = [];
  marcade(action: string, data: object): Promise<unknown> {
    this.reported.push({ action, data });
    return Promise.resolve({});
  }

  private log(): Logged[] {
    try {
      const l = JSON.parse(localStorage.getItem(LOCAL_LOG) ?? "[]") as unknown;
      return Array.isArray(l) ? (l as Logged[]) : [];
    } catch { return []; }
  }

  private append(e: RoomEvent) {
    const le: Logged = { ...e, sender_name: this.myName };
    const l = this.log();
    l.push(le);
    try { localStorage.setItem(LOCAL_LOG, JSON.stringify(l.slice(-LOCAL_LOG_MAX))); } catch { /* full */ }
    this.ch?.postMessage(le);
    // own echo, like a Matrix client delivers the remote echo
    queueMicrotask(() => this.subs.forEach((f) => f(e)));
  }

  async readState(type: string, stateKey?: string) {
    const latest = new Map<string, RoomEvent>();
    for (const e of this.log()) if (e.type === type && e.state_key !== undefined && (stateKey === undefined || e.state_key === stateKey)) latest.set(e.state_key, e);
    return [...latest.values()];
  }
  async readTimeline(type: string, limit: number) {
    return this.log().filter((e) => e.type === type && e.state_key === undefined).slice(-limit).reverse();
  }
  async sendState(type: string, key: string, content: object) {
    this.append({ type, sender: this.me, content: { ...content } as Record<string, unknown>, event_id: newId(), ts: now(), state_key: key });
  }
  async send(type: string, content: object) {
    const e: RoomEvent = { type, sender: this.me, content: { ...content } as Record<string, unknown>, event_id: newId(), ts: now() };
    this.append(e);
    return { event_id: e.event_id };
  }
  onEvent(cb: (e: RoomEvent) => void) { this.subs.push(cb); }
}

// ---------------------------------------------------------------- boot

/** Matrix mode when a widget id is set, mode != local and the page is embedded; else local. */
export function wantsMatrix(q: URLSearchParams, embedded: boolean): boolean {
  const widgetId = param(q, "widgetId", "matrix_widget_id");
  return q.get("mode") !== "local" && !!widgetId && embedded;
}

export function connectRoom(q: URLSearchParams): Room {
  if (wantsMatrix(q, window.parent !== window)) {
    const widgetId = param(q, "widgetId", "matrix_widget_id")!;
    let origin: string | null = null;
    try { const p = q.get("parentUrl"); if (p) { const o = new URL(p).origin; origin = o !== "null" ? o : null; } } catch { /* keep null */ }
    return new MatrixRoom(new WidgetApi(widgetId, origin ?? undefined), q);
  }
  return new LocalRoom(q);
}
