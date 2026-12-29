/**
 * hello + digest (GAME.md §6, playbook A6). Element answers read_events only from its loaded
 * timeline (about 20 events), and new members of an E2EE room cannot decrypt older events. So a
 * client that misses data sends io.honkhilde.hello; one peer (ranked by user id, the others back
 * off) answers with io.honkhilde.digest. Peers also send one when they see a new member join, so
 * E2EE newcomers get a copy encrypted after they joined.
 *
 * Rules: hello at most once per 20 s; while data is still missing the store re-sends it with a
 * backoff (20 s, 40 s, 80 s … at most every 5 min, 12 tries), starting over when a peer shows
 * game activity (never on a hello or digest, so two clients that both miss data do not ping-pong); at most one digest of ours per 10 s; a pending answer is cancelled
 * when someone else's digest for the same current van shows up first (a digest for another van, or
 * none, leaves it: the asker may only hear about our van from us); nobody above rank 4 answers.
 *
 * Pure scheduling: all I/O and time come in through `SyncDeps`, so the rules are unit tested.
 */
import { EV, responderDelay, type DigestContent } from "@honkhilde/sim";

export const HELLO_EVERY_MS = 20_000;
export const DIGEST_EVERY_MS = 10_000;
export const SYNC_WAIT_MS = 4000;
/** Longest gap between re-sent hellos, and how many go out before only peer activity restarts them. */
export const HELLO_MAX_MS = 5 * 60_000;
export const HELLO_TRIES = 12;
/** A join seen in the first seconds after load is the room's history, not a new member. */
export const JOIN_QUIET_MS = 8000;

type Timer = ReturnType<typeof setTimeout>;

export interface SyncDeps {
  me: string;
  /** false: never send anything (local mode: the tabs share one log) */
  enabled: boolean;
  send(type: string, content: object): Promise<unknown>;
  /** the digest to send (pending events never go in), split into 1..4 parts */
  build(re?: string): DigestContent[];
  /** id of the van this client plays ("" or undefined: none) */
  current?(): string | undefined;
  /** users active recently (ranking for the responder delay) */
  active(): string[];
  /** local wall time for rate limits (never the shifted game clock) */
  now(): number;
  random(): number;
  setTimeout(f: () => void, ms: number): Timer;
  clearTimeout(t: Timer): void;
}

export class Sync {
  private lastHello = 0;
  private lastDigest = 0;
  private timer: Timer | null = null;
  private gotSinceHello = false;
  private waiters: (() => void)[] = [];
  private loadedAt = 0;
  /** hellos since the last peer activity (backoff) */
  private tries = 0;
  sentHellos = 0;
  sentDigests = 0;

  constructor(private d: SyncDeps) {}

  /** The store finished loading (joins after this + 8 s are new members). */
  loaded() { this.loadedAt = this.d.now(); }

  /** Ask the room for a digest (rate limited). Returns whether a hello went out. */
  hello(): boolean {
    if (!this.d.enabled) return false;
    const t = this.d.now();
    if (this.lastHello && t - this.lastHello < HELLO_EVERY_MS) return false;
    this.lastHello = t;
    this.gotSinceHello = false;
    this.tries++;
    this.sentHellos++;
    void this.d.send(EV.hello, { v: 1 }).catch(() => undefined);
    return true;
  }

  /**
   * The store still misses data (no van although others played, or events of an unknown van):
   * ask again, 20 s, 40 s, 80 s … apart (at most 5 min), up to HELLO_TRIES times.
   */
  retry(): boolean {
    if (!this.d.enabled || this.tries >= HELLO_TRIES) return false;
    const gap = Math.min(HELLO_MAX_MS, HELLO_EVERY_MS * 2 ** Math.max(0, this.tries - 1));
    if (this.lastHello && this.d.now() - this.lastHello < gap) return false;
    return this.hello();
  }

  /** Someone else is active right now (a live event of theirs) while we miss data: restart the backoff and ask. */
  peer(): boolean {
    this.tries = 0;
    return this.retry();
  }

  /** A hello of ours is still waiting for its first digest. */
  syncing(ms = SYNC_WAIT_MS) {
    return !!this.lastHello && this.d.now() - this.lastHello < ms && !this.gotSinceHello;
  }

  /** Right after our hello: wait (at most `ms`) for the first digest, so we do not start a second van. */
  syncWait(ms = SYNC_WAIT_MS): Promise<void> {
    if (!this.syncing(ms)) return Promise.resolve();
    return new Promise((resolve) => {
      const t = this.d.setTimeout(resolve, Math.max(0, ms - (this.d.now() - this.lastHello)));
      this.waiters.push(() => { this.d.clearTimeout(t); resolve(); });
    });
  }

  /** Someone else's hello arrived. */
  onHello(sender: string, eventId: string) {
    if (sender !== this.d.me) this.schedule(eventId);
  }

  /** A member joined (m.room.member membership=join, not seen before). */
  onJoin(uid: string) {
    if (uid === this.d.me || !this.loadedAt || this.d.now() - this.loadedAt < JOIN_QUIET_MS) return;
    this.schedule();
  }

  /**
   * A digest arrived (ours: the echo; someone else's: wake syncWait). `van` is the digest's current
   * van ("" none, undefined: not a valid digest). Our pending answer is cancelled only when that is
   * our van too: a digest that lacks our van does not tell the asker about it.
   */
  onDigest(sender: string, van?: string) {
    if (sender === this.d.me) { this.lastDigest = this.d.now(); return; }
    if (this.timer && van !== undefined && van === (this.d.current?.() ?? "")) { this.d.clearTimeout(this.timer); this.timer = null; }
    this.gotSinceHello = true;
    const w = this.waiters;
    this.waiters = [];
    w.forEach((f) => f());
  }

  /** Is an answer of ours scheduled? */
  pending() { return !!this.timer; }

  /** Answer a hello / a new member with a digest, unless a better-ranked peer does it first. */
  schedule(re?: string) {
    if (!this.d.enabled || this.timer) return;
    if (this.lastDigest && this.d.now() - this.lastDigest < DIGEST_EVERY_MS) return;
    const delay = responderDelay(this.d.me, this.d.active(), this.d.random());
    if (delay === null) return;
    this.timer = this.d.setTimeout(() => {
      this.timer = null;
      this.lastDigest = this.d.now();
      void this.sendDigest(re);
    }, delay);
  }

  /** Send every part, one after the other. */
  async sendDigest(re?: string) {
    this.sentDigests++;
    for (const part of this.d.build(re)) {
      try { await this.d.send(EV.digest, part); } catch { return; }
    }
  }

  dispose() { if (this.timer) this.d.clearTimeout(this.timer); this.timer = null; }
}
