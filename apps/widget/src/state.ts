/**
 * The Store: everything the room knows, replayed into one van state.
 *
 * Each player writes only their own events (van, place, note, ferdl, their mover). Everything
 * shared (van, cat, Curb, tower, list, scores) is derived by `replay()` in @honkhilde/sim, sorted
 * by (origin_server_ts, event_id), so every client that has seen the same events shows the same van.
 *
 * Event sources and trust:
 *   live      room events (push or read_events): authoritative, they overwrite a stored copy of
 *             the same id (the server echo brings the real origin_server_ts)
 *   digest    a peer's copy (net/sync.ts): add-only, validated row by row like live events
 *   cache     our own copy in localStorage (honkhilde.room.<user>|<room>, digest shape): add-only
 *   pending   our optimistic events (ids "~pending-…", ts = local clock) until room.send returns
 *
 * What is saved where (localStorage, all keys per user AND room):
 *   honkhilde.room.<scope>    room log cache, restores a running van after a reload when alone
 *   honkhilde.mover.<scope>   own mover (colour, medals, garage, honked vans)
 *   honkhilde.credit.<scope>  van ids already credited (Honk credit is idempotent per van)
 *   honkhilde.seen.<scope>    when I last looked (for the "since your last visit" news strip)
 */
import {
  buildDigest, chooseVan, crewOf, dailyStars, dayOf, emptyLog, EV, ferdlContent, hash32, isPending, jammed, levelOf,
  mergeDigest, moverContent, nextVan, noteContent, parseDigest, parseGameEv, parseMover, parseVan, placeable,
  placeContent, replay, settleEnd, vanContent, vanMedals, vansToCredit,
  type DigestContent, type EndWatch, type GameEv, type LogEntry, type MedalId, type Mover, type NoteEv, type Outcome,
  type RawEvent, type Replay, type RoomLog, type Src, type VanEv,
} from "@honkhilde/sim";
import { now as clockNow, utcOffset } from "./clock";
import { CREATE, MEMBER, POWER, POWER_SEND } from "./net/capabilities";
import { canSendState, creatorsOf, openStateFor, type PowerLevels } from "./net/power";
import type { Room, RoomEvent } from "./net/room";
import { Sync } from "./net/sync";

/** What an event says, without its id and time (to match our echo with its pending copy). */
const contentKey = (e: GameEv) =>
  JSON.stringify(e.k === "place" ? placeContent(e) : e.k === "ferdl" ? ferdlContent(e) : noteContent(e));

export const LS = {
  cache: "honkhilde.room.",
  mover: "honkhilde.mover.",
  credit: "honkhilde.credit.",
  seen: "honkhilde.seen.",
};

const load = <T>(k: string, d: T): T => {
  try { const v = globalThis.localStorage?.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; }
};
const save = (k: string, v: unknown) => { try { globalThis.localStorage?.setItem(k, JSON.stringify(v)); } catch { /* full or blocked */ } };

const isMxid = (s: string) => /^@[^:]+:.+/.test(s);
export const localpart = (uid: string) => uid.replace(/^@/, "").split(":")[0] ?? uid;
/** Activity kept for the crew count (48 h window), newest last. */
const ACTIVITY_MAX = 2000;
/** How often the store re-checks the day, the end and credits. */
const TICK_MS = 1000;
/** Others played within this window (a van runs up to 10 days): "Start a van" warns before a second van. */
export const RECENT_MS = 10 * 86_400_000;
/** After that warning: how long startVan waits for an answer to the fresh hello. */
export const START_WAIT_MS = 8000;

export type Toast =
  | { k: "bounced"; by: string }
  | { k: "taken" }
  | { k: "nofit" }
  | { k: "invalid" }
  | { k: "rebound"; by: string; lost: number }
  | { k: "medal"; id: MedalId }
  | { k: "credit"; n: number }
  | { k: "sendFailed" }
  | { k: "openState"; r: "ok" | "denied" | "failed" };

/** What changed, for the renderer: new log entries to animate, or a jump to the new state. */
export type Change = { k: "anim"; entries: LogEntry[] } | { k: "jump" } | { k: "none" };

export type Why = "load" | "van" | "change" | "movers" | "names" | "power" | "toast" | "end" | "sync";

export interface StoreOpts {
  /** the game clock (shifted in local dev mode); default clock.now */
  now?: () => number;
  /** local wall time for rate limits; default Date.now */
  wall?: () => number;
  random?: () => number;
  /** run the 1 s ticker (off in tests, which call tick() themselves) */
  ticker?: boolean;
}

export class Store {
  log: RoomLog = emptyLog();
  /** our optimistic events, until room.send returns */
  pending = new Map<string, GameEv>();
  mover: Mover;
  power: PowerLevels | null = null;
  /** room v12+ creators (sender + additional_creators of m.room.create): above every power level */
  creators: ReadonlySet<string> = new Set();
  loaded = false;
  /** the van the room plays (chooseVan), its replay up to "now" */
  van: VanEv | null = null;
  rep: Replay | null = null;
  /** ids of vans that have ended (honk or second trip) */
  ended = new Set<string>();
  /** the end of the current van held for the grace time with nothing pending */
  settled = false;
  /** toasts waiting for the UI */
  toasts: Toast[] = [];
  /** the last change, for the renderer */
  change: Change = { k: "none" };
  readonly sync: Sync;

  private subs = new Set<(why: Why) => void>();
  private credited: string[];
  private activity: { sender: string; ts: number }[] = [];
  private joined = new Set<string>();
  /** event ids we sent whose server echo has not arrived (their ts is still the local clock) */
  private localTs = new Set<string>();
  /** confirmed id -> the pending id it replaced (keeps the animation key stable) */
  private alias = new Map<string, string>();
  private shown: string[] = [];
  private outcomes = new Map<string, Outcome>();
  private stateBlocked = false;
  /** origin_server_ts of the power levels we hold, and of each member event (older copies are ignored) */
  private powerTs = 0;
  private memberTs = new Map<string, number>();
  private moverTimer: ReturnType<typeof setTimeout> | null = null;
  private cacheTimer: ReturnType<typeof setTimeout> | null = null;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private endWatch: EndWatch | null = null;
  private settledVan = "";
  private myStarted = new Set<string>();
  private lastVanId = "";
  private pseq = 0;
  private readonly scope: string;
  readonly now: () => number;
  private readonly wall: () => number;
  private readonly random: () => number;
  /** when I last looked at this room (before this session) */
  readonly seenBefore: number;

  constructor(public room: Room, private opts: StoreOpts = {}) {
    this.now = opts.now ?? clockNow;
    this.wall = opts.wall ?? Date.now;
    this.random = opts.random ?? Math.random;
    this.scope = `${room.me}|${room.roomId}`;
    this.credited = load<string[]>(LS.credit + this.scope, []).filter((x) => typeof x === "string").slice(-100);
    this.mover = parseMover(load<unknown>(LS.mover + this.scope, null)) ?? { color: hash32(room.me) % 6, medals: [], garage: 0, vans: 0, ts: 0 };
    this.seenBefore = load<number>(LS.seen + this.scope, 0);
    this.sync = new Sync({
      me: room.me,
      enabled: room.mode === "matrix",
      send: (t, c) => room.send(t, c),
      build: (re) => this.digest(re),
      current: () => this.van?.id ?? "",
      active: () => this.recentActive(30 * 60_000),
      now: this.wall,
      random: this.random,
      setTimeout: (f, ms) => setTimeout(f, ms),
      clearTimeout: (t) => clearTimeout(t),
    });
  }

  on(f: (why: Why) => void) { this.subs.add(f); return () => { this.subs.delete(f); }; }
  private emit(why: Why) { this.subs.forEach((f) => f(why)); }

  get me() { return this.room.me; }

  /** Display name: m.room.member first, never a raw mxid when anything better is known. */
  name(uid: string): string {
    const n = this.room.names.get(uid);
    if (n && !isMxid(n)) return n;
    if (uid === this.room.me && this.room.myName && !isMxid(this.room.myName)) return this.room.myName;
    return localpart(uid);
  }

  /** A mover's colour (0..5): their saved choice, else a stable pick from the user id. */
  color(uid: string): number {
    if (uid === this.room.me) return this.mover.color;
    return this.log.movers[uid]?.color ?? hash32(uid) % 6;
  }

  // ------------------------------------------------------------ loading

  async load() {
    // listen first: the room buffers what arrived before (Element's one update_state push)
    this.room.onEvent((e) => this.ingest(e, true));
    this.loadCache();
    // the van this device played last time (from the cache): if the room turns out to play another, say so
    const cachedVan = this.pickVan(this.now())?.id ?? "";
    const ok = await this.room.ready;
    const safe = <T>(p: Promise<T[]>) => p.catch(() => [] as T[]);
    if (ok) {
      const [mv, pl, cr, vans, places, notes, ferdls, mvTl, digests] = await Promise.all([
        safe(this.room.readState(EV.mover)),
        safe(this.room.readState(POWER, "")),
        safe(this.room.readState(CREATE, "")),
        safe(this.room.readTimeline(EV.van, 10)),
        safe(this.room.readTimeline(EV.place, 600)),
        safe(this.room.readTimeline(EV.note, 100)),
        safe(this.room.readTimeline(EV.ferdl, 100)),
        safe(this.room.readTimeline(EV.mover, 100)),
        safe(this.room.readTimeline(EV.digest, 8)),
      ]);
      for (const e of [...mv, ...pl, ...cr, ...vans, ...places, ...notes, ...ferdls, ...mvTl, ...digests]) this.ingest(e, false);
    }
    const mine = this.log.movers[this.me];
    if (mine && mine.ts > this.mover.ts) this.mover = mine;
    this.log.movers[this.me] = this.mover;
    this.loaded = true;
    this.sync.loaded();
    this.refresh(true);
    if (cachedVan && this.van && this.van.id !== cachedVan) this.rebound(cachedVan);
    this.emit("load");
    if (ok && this.needsSync()) this.sync.hello();
    if (this.opts.ticker !== false) this.tickTimer = setInterval(() => this.tick(), TICK_MS);
    save(LS.seen + this.scope, this.now());
  }

  dispose() {
    if (this.tickTimer) clearInterval(this.tickTimer);
    if (this.moverTimer) clearTimeout(this.moverTimer);
    if (this.cacheTimer) clearTimeout(this.cacheTimer);
    this.sync.dispose();
  }

  /**
   * Still missing data that only the others can tell us (re-sent hellos, net/sync.ts retry): no van
   * although others played here recently, or recent events of a van we do not know.
   */
  wantsSync(): boolean {
    if (!this.van) return this.othersRecent();
    const t = this.now();
    for (const e of Object.values(this.log.events)) if (!this.log.vans[e.van] && Math.abs(t - e.ts) <= RECENT_MS) return true;
    return false;
  }

  /**
   * Did other players show activity recently (their mover state, readable even in E2EE rooms where
   * a new device cannot decrypt the van, or a move of theirs)? Then a van probably runs.
   */
  othersRecent(): boolean {
    const t = this.now();
    for (const [u, m] of Object.entries(this.log.movers)) if (u !== this.me && m.ts && Math.abs(t - m.ts) <= RECENT_MS) return true;
    // moves we have but whose van we lack (a hello alone is no sign of a running van)
    return Object.values(this.log.events).some((e) => e.sender !== this.me && Math.abs(t - e.ts) <= RECENT_MS);
  }

  /** After loading: is anything missing that only the other players can tell us? */
  needsSync(): boolean {
    if (!this.van) return true;
    for (const e of Object.values(this.log.events)) if (!this.log.vans[e.van]) return true;
    return Object.keys(this.log.movers).every((u) => u === this.me);
  }

  private loadCache() {
    const parts = load<unknown>(LS.cache + this.scope, null);
    if (!Array.isArray(parts)) return;
    for (const p of parts.slice(0, 4)) {
      const d = parseDigest({ type: EV.digest, sender: this.me, event_id: "$cache", ts: 0, content: p });
      if (d) { mergeDigest(this.log, d, this.me); for (const e of d.events) this.act(e.sender, e.ts); }
    }
  }

  // ------------------------------------------------------------ ingest

  private act(sender: string, ts: number) {
    if (!sender) return;
    this.activity.push({ sender, ts });
    if (this.activity.length > ACTIVITY_MAX) this.activity.splice(0, this.activity.length - ACTIVITY_MAX);
  }

  /** Users with a game event in the last `ms` of game time (me included). */
  recentActive(ms: number): string[] {
    const t = this.now();
    const s = new Set<string>([this.me]);
    for (const a of this.activity) if (t - a.ts <= ms) s.add(a.sender);
    return [...s];
  }

  /** Movers with a game event in the last 48 h, for the crew count of a new van. */
  crew() { return crewOf(this.activity, this.me, this.now()); }

  /** One room event (live = pushed after load; false = read at load time). */
  ingest(e: RoomEvent, live: boolean) {
    const raw: RawEvent = e;
    if (e.type.startsWith("io.honkhilde.")) this.act(e.sender, e.ts);
    // a peer is playing right now (never on hello/digest: two clients missing data would ping-pong)
    const peerNow = live && this.loaded && e.sender !== this.me;
    if (peerNow && e.type !== EV.hello && e.type !== EV.digest && e.type.startsWith("io.honkhilde.") && this.wantsSync()) this.sync.peer();
    switch (e.type) {
      case EV.van: {
        const v = parseVan(raw);
        if (!v) return;
        const fresh = !this.log.vans[v.id];
        this.log.vans[v.id] = v;
        this.localTs.delete(v.id);
        // somebody started a second van of our generation: they may not know ours, send them a digest
        if (peerNow && fresh) this.rivalVan(v.id, v.gen);
        break;
      }
      case EV.place: case EV.note: case EV.ferdl: {
        const g = parseGameEv(raw);
        if (!g) return;
        if (g.sender === this.me && !this.log.events[g.id]) this.matchPending(g);
        this.log.events[g.id] = g;
        this.localTs.delete(g.id);
        // a placement whose van we do not know: ask the room
        if (this.loaded && !this.log.vans[g.van]) this.sync.hello();
        // someone plays another van than ours: they may not know ours
        if (peerNow) this.rivalVan(g.van, this.log.vans[g.van]?.gen);
        break;
      }
      case EV.mover: {
        if (e.state_key !== undefined && e.state_key !== e.sender) return;
        const m = parseMover(e.content);
        if (!m) return;
        const have = this.log.movers[e.sender];
        if (have && have.ts >= m.ts) return;
        this.log.movers[e.sender] = m;
        if (e.sender === this.me && m.ts > this.mover.ts) { this.mover = m; save(LS.mover + this.scope, moverContent(m)); }
        if (this.loaded && live) this.emit("movers");
        this.saveCacheSoon();
        return;
      }
      case EV.hello:
        if (this.loaded && live) this.sync.onHello(e.sender, e.event_id);
        return;
      case EV.digest: {
        const d = parseDigest(raw);
        if (live) this.sync.onDigest(e.sender, d ? d.vans[0]?.id ?? "" : undefined);
        if (!d) return;
        for (const g of d.events) this.act(g.sender, g.ts);
        const n = mergeDigest(this.log, d, this.me);
        const mine = this.log.movers[this.me];
        if (mine && mine !== this.mover && mine.ts > this.mover.ts) this.mover = mine;
        if (n && this.loaded) { this.refresh(); this.saveCacheSoon(); }
        // the sender's copy lacks the van the room plays (ours still wins after the merge): send ours
        if (peerNow && this.van && !this.ended.has(this.van.id) && !d.vans.some((v) => v.id === this.van!.id)) this.sync.schedule();
        if (n && live && this.loaded) this.emit("sync");
        return;
      }
      case POWER:
        if ((e.state_key ?? "") !== "") return;
        // a host may hand us history (newest first): never let an older copy replace a newer one
        if (e.ts && this.powerTs && e.ts < this.powerTs) return;
        this.powerTs = Math.max(this.powerTs, e.ts);
        this.power = e.content;
        if (this.loaded) this.emit("power");
        return;
      case CREATE:
        if ((e.state_key ?? "") !== "") return;
        this.creators = new Set(creatorsOf(e));
        if (this.loaded) this.emit("power");
        return;
      case MEMBER: {
        const uid = e.state_key;
        if (!uid) return;
        const seen = this.memberTs.get(uid) ?? 0;
        if (e.ts && seen && e.ts < seen) return;
        this.memberTs.set(uid, Math.max(seen, e.ts));
        const join = e.content.membership === "join";
        const isNew = join && !this.joined.has(uid);
        if (join) this.joined.add(uid); else this.joined.delete(uid);
        if (this.loaded) this.emit("names");
        if (isNew && live && this.loaded) this.sync.onJoin(uid);
        return;
      }
      default:
        return;
    }
    if (this.loaded) { this.refresh(); this.saveCacheSoon(); }
  }

  /** A live van or move of another van than ours: if it is a rival of the same generation, answer with our digest. */
  private rivalVan(id: string, gen: number | undefined) {
    const cur = this.van;
    if (!cur || id === cur.id || this.ended.has(cur.id)) return;
    if (gen !== undefined && gen !== cur.gen) return;
    this.sync.schedule();
  }

  // ------------------------------------------------------------ replay

  /** All events of a van, our pending ones included. */
  eventsOf(vanId: string, withPending = true): GameEv[] {
    const out: GameEv[] = [];
    for (const e of Object.values(this.log.events)) if (e.van === vanId) out.push(e);
    if (withPending) for (const e of this.pending.values()) if (e.van === vanId) out.push(e);
    return out;
  }

  /** Our own echo can arrive before room.send returns: retire the pending copy it stands for. */
  private matchPending(g: GameEv) {
    const key = contentKey(g);
    for (const [pid, p] of this.pending) {
      if (p.k !== g.k || p.van !== g.van || contentKey(p) !== key) continue;
      this.pending.delete(pid);
      this.alias.set(g.id, pid);
      return;
    }
  }

  private animKey(e: LogEntry): string {
    if (!e.id) { const d = e.fx[0]; return `d${d && d.t === "day" ? d.day : "?"}`; }
    return `${this.alias.get(e.id) ?? e.id}:${e.outcome}`;
  }

  /** Which van the room plays at `t` (chooseVan); fills `ended`. */
  private pickVan(t: number): VanEv | null {
    this.ended.clear();
    const vans = Object.values(this.log.vans);
    for (const v of vans) if (replay(v, this.eventsOf(v.id, false), t).st.ended) this.ended.add(v.id);
    return chooseVan(vans, this.ended);
  }

  /** Re-run the replay (after any change, and on every tick so the day rolls over on screen). */
  refresh(force = false) {
    const t = this.now();
    const prevId = this.van?.id ?? "";
    this.van = this.pickVan(t);
    if (!this.van) {
      this.rep = null;
      this.shown = [];
      this.change = { k: force || prevId ? "jump" : "none" };
      if (force || prevId) this.emit("change");
      return;
    }
    const rep = replay(this.van, this.eventsOf(this.van.id), t);
    const keys = rep.log.map((e) => this.animKey(e));
    let change: Change;
    if (force || this.van.id !== prevId) change = { k: "jump" };
    else if (keys.length >= this.shown.length && this.shown.every((k, i) => keys[i] === k)) {
      change = keys.length === this.shown.length ? { k: "none" } : { k: "anim", entries: rep.log.slice(this.shown.length) };
    } else change = { k: "jump" };
    this.rep = rep;
    this.shown = keys;
    this.change = change;
    if (this.van.id !== prevId) this.onVanChanged(prevId);
    this.checkOutcomes();
    if (change.k !== "none") this.emit("change");
    this.afterReplay();
  }

  private onVanChanged(prevId: string) {
    const v = this.van!;
    if (prevId) this.rebound(prevId);
    this.lastVanId = v.id;
    this.endWatch = null;
    this.settled = this.settledVan === v.id;
    this.emit("van");
  }

  /**
   * The room moved from van `prevId` to the current van (chooseVan: the earliest start of the highest
   * generation wins). If we started the losing van or placed in it, say so: those placements stay in
   * the old van and do not count. They cannot be carried over (pieces are dealt per van seed, so a
   * slot or Curb piece of one van means another piece, or none, in the other), but the player's
   * boxes and Curb picks for today are free again in the winning van.
   */
  private rebound(prevId: string) {
    const v = this.van;
    if (!v || v.id === prevId || this.ended.has(prevId)) return;
    const prev = this.log.vans[prevId];
    const lost = this.eventsOf(prevId).filter((e) => e.sender === this.me && e.k === "place").length;
    const started = this.myStarted.has(prevId) || prev?.sender === this.me;
    if (lost > 0 || (started && v.sender !== this.me)) this.toast({ k: "rebound", by: v.sender, lost });
  }

  /** Toasts for our own events whose outcome changed (raced to the Curb, already taken, ...). */
  private checkOutcomes() {
    if (!this.rep) return;
    for (const [id, o] of Object.entries(this.rep.outcome)) {
      if (isPending({ id })) continue;
      const e = this.log.events[id];
      if (!e || e.sender !== this.me) continue;
      const before = this.outcomes.get(id);
      this.outcomes.set(id, o);
      if (before === o || !this.loaded) continue;
      // a fresh event of ours (not one read at load) or one that changed after a late arrival
      if (before === undefined && !this.alias.has(id)) continue;
      if (o === "bounced") this.toast({ k: "bounced", by: this.fasterThan(e) });
      else if (o === "taken") this.toast({ k: "taken" });
      else if (o === "nofit") this.toast({ k: "nofit" });
    }
  }

  /** Who most likely got there first: the latest placement by someone else at or before ours. */
  private fasterThan(mine: GameEv): string {
    let best: GameEv | null = null;
    for (const e of Object.values(this.log.events)) {
      if (e.van !== mine.van || e.sender === this.me || e.k !== "place" || this.rep?.outcome[e.id] !== "ok") continue;
      if (e.ts > mine.ts || (e.ts === mine.ts && e.id > mine.id)) continue;
      if (!best || e.ts > best.ts) best = e;
    }
    return best?.sender ?? "";
  }

  private toast(t: Toast) {
    this.toasts.push(t);
    if (this.toasts.length > 8) this.toasts.shift();
    this.emit("toast");
  }

  /** Medals, stars and the settled end, after every replay. */
  private afterReplay() {
    const rep = this.rep;
    if (!rep || this.pending.size) return;
    const st = rep.st;
    const honkedNow = st.ended?.kind === "honk" && (st.players[this.me]?.placed ?? 0) > 0 && !this.credited.includes(st.van.id) ? 1 : 0;
    const got = vanMedals(st, this.me, this.mover.vans + honkedNow);
    const fresh = got.filter((m) => !this.mover.medals.includes(m));
    if (fresh.length) {
      this.mover = { ...this.mover, medals: [...this.mover.medals, ...fresh].slice(0, 32) };
      this.saveMoverSoon();
      for (const id of fresh) this.toast({ k: "medal", id });
    }
  }

  /** Daily stars for today (0..3) and the Marcade level (honked vans + 1). */
  stars(): number { return this.rep ? dailyStars(this.rep.st, this.me) : 0; }
  level(): number { return levelOf(this.mover.vans); }

  /** Every second: roll the day on screen, settle the end, credit finished vans. */
  tick() {
    if (!this.loaded) return;
    const v = this.van;
    if (v && this.rep && dayOf(v, this.now()) !== this.rep.st.day && !this.rep.st.ended) this.refresh();
    const st = this.rep?.st;
    if (st?.ended && !this.settled) {
      const r = settleEnd(st, this.pending.size, this.endWatch, this.wall());
      this.endWatch = r.watch;
      if (r.end) { this.settled = true; this.settledVan = st.van.id; this.emit("end"); }
    }
    this.credit();
    if (this.wantsSync()) this.sync.retry();
  }

  /** Honk credit for every fully packed van I placed in (idempotent per van id). */
  credit(grace?: number): number {
    const ids = vansToCredit(Object.values(this.log.vans), Object.values(this.log.events), this.me, this.credited, this.now(), grace);
    if (!ids.length) return 0;
    this.credited = [...this.credited, ...ids].slice(-100);
    save(LS.credit + this.scope, this.credited);
    this.mover = { ...this.mover, vans: Math.min(9999, this.mover.vans + ids.length) };
    this.saveMoverSoon();
    this.toast({ k: "credit", n: ids.length });
    this.refresh();
    return ids.length;
  }

  // ------------------------------------------------------------ actions

  /** What I may still place today, and whether I am jammed (Ferdl). */
  placeable() { return this.rep ? placeable(this.rep.st, this.me) : []; }
  jammed() { return !!this.rep && jammed(this.rep.st, this.me); }
  pendingCount() { return this.pending.size; }

  private async sendGame(e: GameEv, type: string, content: object): Promise<boolean> {
    this.pending.set(e.id, e);
    this.refresh();
    try {
      const r = await this.room.send(type, content);
      this.pending.delete(e.id);
      if (r.event_id && !this.alias.has(r.event_id)) this.alias.set(r.event_id, e.id);
      if (r.event_id && !this.log.events[r.event_id]) {
        this.log.events[r.event_id] = { ...e, id: r.event_id };
        this.localTs.add(r.event_id);
      }
      this.refresh();
      this.saveCacheSoon();
      return true;
    } catch {
      this.pending.delete(e.id);
      this.refresh();
      this.toast({ k: "sendFailed" });
      return false;
    }
  }

  private pid() { return `~pending-${this.now()}-${this.pseq++}`; }

  /** Drop a piece: optimistic at once, confirmed when the room returns the event id. */
  place(src: Src, x: number, y: number): Promise<boolean> {
    const v = this.van;
    if (!v || !this.rep || this.rep.st.ended) return Promise.resolve(false);
    const t = this.now();
    const day = dayOf(v, t);
    const e: GameEv = { k: "place", id: this.pid(), sender: this.me, ts: t, van: v.id, day, src, x, y };
    return this.sendGame(e, EV.place, placeContent(e));
  }

  ferdl(x: number, y: number): Promise<boolean> {
    const v = this.van;
    if (!v || !this.rep || this.rep.st.ended) return Promise.resolve(false);
    const t = this.now();
    const e: GameEv = { k: "ferdl", id: this.pid(), sender: this.me, ts: t, van: v.id, day: dayOf(v, t), x, y };
    return this.sendGame(e, EV.ferdl, ferdlContent(e));
  }

  note(n: Pick<NoteEv, "cells" | "preset" | "text" | "want">): Promise<boolean> {
    const v = this.van;
    if (!v) return Promise.resolve(false);
    const e: NoteEv = { k: "note", id: this.pid(), sender: this.me, ts: this.now(), van: v.id, ...n };
    return this.sendGame(e, EV.note, noteContent(e));
  }

  /** Can a new van be started (none running, or the last one ended)? */
  canStart() { return !this.van || this.ended.has(this.van.id); }

  /**
   * Start a van. Waits for a digest first if our hello is still out, so we do not start a second
   * van next to a running one. With no van known but recent activity by others it asks once more
   * and answers "busy" (the UI then offers "Start a new van anyway" = force). Double starts settle
   * by chooseVan (the loser re-binds with a toast).
   */
  async startVan(force = false): Promise<"ok" | "exists" | "busy" | "failed"> {
    await this.sync.syncWait();
    this.refresh();
    if (!this.canStart()) return "exists";
    // others played here recently but no van reached us (E2EE: a new device cannot decrypt it):
    // ask again, wait a little longer, and only start on a second, explicit tap ("busy")
    if (!force && !this.van && this.othersRecent()) {
      this.sync.peer();
      await this.sync.syncWait(START_WAIT_MS);
      this.refresh();
      return this.canStart() ? "busy" : "exists";
    }
    const cur = this.van;
    const end = cur && this.rep?.st.ended;
    const prev = cur && end ? { gen: cur.gen, adj: cur.adj, ended: end.kind } : null;
    const t = this.now();
    const seed = (Math.floor(this.random() * 0x100000000) ^ hash32(this.me, t)) >>> 0;
    const c = nextVan(prev, t, utcOffset(t), this.crew(), seed);
    try {
      const r = await this.room.send(EV.van, vanContent(c));
      if (!r.event_id) return "failed";
      this.myStarted.add(r.event_id);
      if (!this.log.vans[r.event_id]) { this.log.vans[r.event_id] = { ...c, id: r.event_id, sender: this.me, ts: t }; this.localTs.add(r.event_id); }
      this.act(this.me, t);
      this.refresh();
      this.saveCacheSoon();
      return "ok";
    } catch { return "failed"; }
  }

  // ------------------------------------------------------------ mover (own per-player state)

  setColor(c: number) {
    this.mover = { ...this.mover, color: Math.max(0, Math.min(5, Math.floor(c))) };
    this.saveMoverSoon(0);
    this.emit("movers");
  }

  /** Best Practice Garage score (the medal comes from the widget at 500). */
  setGarage(score: number) {
    if (score <= this.mover.garage) return;
    this.mover = { ...this.mover, garage: Math.min(999_999, Math.floor(score)) };
    this.saveMoverSoon();
  }

  /** A medal earned outside a room van (Garage Ace). */
  addMedal(id: MedalId) {
    if (this.mover.medals.includes(id)) return;
    this.mover = { ...this.mover, medals: [...this.mover.medals, id] };
    this.saveMoverSoon();
    this.toast({ k: "medal", id });
  }

  private saveMoverSoon(ms = 1500) {
    if (this.moverTimer) clearTimeout(this.moverTimer);
    this.moverTimer = setTimeout(() => { this.moverTimer = null; void this.saveMover(); }, ms);
  }

  /** null = unknown, try state first */
  canSaveState(): boolean | null { return canSendState(this.power, this.me, EV.mover, this.creators); }

  async saveMover() {
    this.mover = { ...this.mover, ts: Math.max(this.now(), this.mover.ts + 1) };
    this.log.movers[this.me] = this.mover;
    const content = moverContent(this.mover);
    save(LS.mover + this.scope, content);
    this.saveCacheSoon();
    this.emit("movers");
    if (!this.stateBlocked && this.canSaveState() !== false) {
      try { await this.room.sendState(EV.mover, this.me, content); return "state"; } catch { this.stateBlocked = true; }
    }
    try { await this.room.send(EV.mover, content); return "timeline"; } catch { return "local"; }
  }

  isStateBlocked() { return this.stateBlocked || this.canSaveState() === false; }

  /** Can I let every member save their mover as room state (I may change power levels, they may not)? */
  canOpenMoverState(): boolean {
    if (this.room.mode !== "matrix" || !this.power || !this.room.requestMore) return false;
    return canSendState(this.power, this.me, POWER, this.creators) === true && openStateFor(this.power, EV.mover) !== null;
  }

  /** Lower io.honkhilde.mover to level 0. Asks for the power-levels capability only now (MSC2974). */
  async openMoverState(): Promise<"ok" | "denied" | "failed"> {
    const next = this.power && openStateFor(this.power, EV.mover);
    if (!next || !this.room.requestMore) return "failed";
    if (!this.room.has?.(POWER_SEND) && !(await this.room.requestMore([POWER_SEND]))) return "denied";
    try {
      await this.room.sendState(POWER, "", next);
      this.power = next;
      this.stateBlocked = false;
      void this.saveMover();
      this.emit("power");
      return "ok";
    } catch { return "failed"; }
  }

  // ------------------------------------------------------------ digests and cache

  /** Vans for a digest: the current one first, then up to two predecessors (newest first). */
  private digestVans(): VanEv[] {
    const cur = this.van;
    const rest = Object.values(this.log.vans).filter((v) => v.id !== cur?.id).sort((a, b) => b.gen - a.gen || b.ts - a.ts);
    return cur ? [cur, ...rest] : rest;
  }

  /** The digest for the room: pending events and events without their server echo stay out. */
  digest(re?: string): DigestContent[] {
    const evs = Object.values(this.log.events).filter((e) => !this.localTs.has(e.id) && !isPending(e));
    const vans = this.digestVans().filter((v) => !this.localTs.has(v.id));
    return buildDigest(vans, evs, this.log.movers, re);
  }

  private saveCacheSoon() {
    if (this.cacheTimer || !this.loaded) return;
    this.cacheTimer = setTimeout(() => { this.cacheTimer = null; this.saveCache(); }, 1500);
  }

  saveCache() {
    const evs = Object.values(this.log.events).filter((e) => !isPending(e));
    save(LS.cache + this.scope, buildDigest(this.digestVans(), evs, this.log.movers));
  }

  /** Remember that I looked at the room now (news strip). */
  markSeen() { save(LS.seen + this.scope, this.now()); }
}
