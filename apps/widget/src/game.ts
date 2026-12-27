/**
 * One interface for the van screen: the room van (backed by the Store and the room events) and the
 * solo modes (Practice Move, Daily Van: the same engine, no events sent, saved per device).
 */
import {
  dailyVanStars, dayStart, jammed, moverOf, newDailyVan, newSolo, placeable, replay, rollTo, SOLO_DAYS, SOLO_ME, soloFerdl,
  soloNextDay, soloNote, soloPlace, soloStuck,
  type GameEv, type LogEntry, type MoverId, type NoteEv, type PieceKind, type Solo, type Src, type VanEv, type VanState,
} from "@honkhilde/sim";
import type { Change, Store } from "./state";

export type GameKind = "room" | "practice" | "daily";

export interface Game {
  readonly kind: GameKind;
  readonly me: string;
  van(): VanEv | null;
  st(): VanState | null;
  /** what changed last (for the renderer) */
  change(): Change;
  placeable(): { src: Src; kind: PieceKind }[];
  jammed(): boolean;
  ferdlUsed(): boolean;
  place(src: Src, x: number, y: number): void;
  ferdl(x: number, y: number): void;
  note(n: Pick<NoteEv, "cells" | "preset" | "text" | "want">): void;
  /** solo only: skip to the next day when stuck */
  nextDay?(): void;
  stuck(): boolean;
  /** the end held long enough to count (room: 4 s grace, solo: at once) */
  settled(): boolean;
  pending(): number;
  /** ms until the next day starts (room: real time; solo: none) */
  nextDayIn(): number | null;
  mover(): MoverId;
  name(uid: string): string;
  color(uid: string): number;
  on(f: (why: string) => void): () => void;
}

export class RoomGame implements Game {
  readonly kind = "room" as const;
  constructor(private s: Store) {}
  get me() { return this.s.me; }
  van() { return this.s.van; }
  st() { return this.s.rep?.st ?? null; }
  change() { return this.s.change; }
  placeable() { return this.s.placeable(); }
  jammed() { return this.s.jammed(); }
  ferdlUsed() { return !!this.st()?.used[this.me]?.ferdl; }
  place(src: Src, x: number, y: number) { void this.s.place(src, x, y); }
  ferdl(x: number, y: number) { void this.s.ferdl(x, y); }
  note(n: Pick<NoteEv, "cells" | "preset" | "text" | "want">) { void this.s.note(n); }
  stuck() { return this.placeable().length === 0; }
  settled() { return this.s.settled; }
  pending() { return this.s.pendingCount(); }
  nextDayIn() {
    const v = this.s.van, st = this.st();
    if (!v || !st || st.ended) return null;
    return Math.max(0, dayStart(v, st.day + 1) - this.s.now());
  }
  mover() { return moverOf(this.s.van?.gen ?? 1); }
  name(uid: string) { return this.s.name(uid); }
  color(uid: string) { return this.s.color(uid); }
  on(f: (why: string) => void) { return this.s.on(f); }
}

interface SoloSave { seed: number; events: GameEv[]; day: number }

/** Practice Move and Daily Van: a local van, one "day" per tray refill, saved per device. */
export class SoloGame implements Game {
  readonly me = SOLO_ME;
  private solo: Solo;
  private last: Change = { k: "jump" };
  private subs = new Set<(why: string) => void>();
  private readonly key: string;

  constructor(readonly kind: "practice" | "daily", private names: { you: string }, date = new Date().toISOString().slice(0, 10), fresh = false) {
    this.key = kind === "daily" ? `honkhilde.daily.${date}` : "honkhilde.practice";
    const saved = fresh ? null : SoloGame.load(this.key);
    const seed = saved?.seed ?? (kind === "daily" ? 0 : (Math.random() * 0x100000000) >>> 0);
    this.solo = (kind === "daily" ? newDailyVan(date) : newSolo(seed)).solo;
    if (saved?.events.length) {
      const r = replay(this.solo.van, saved.events);
      this.solo.st = r.st;
      this.solo.events = saved.events.slice();
      this.solo.seq = saved.events.length;
      rollTo(this.solo.st, saved.day);
    }
  }

  private static load(key: string): SoloSave | null {
    try {
      const v = JSON.parse(localStorage.getItem(key) ?? "null") as SoloSave | null;
      return v && Array.isArray(v.events) && Number.isInteger(v.seed) ? v : null;
    } catch { return null; }
  }

  private save() {
    const seed = this.solo.van.seed;
    try { localStorage.setItem(this.key, JSON.stringify({ seed, events: this.solo.events, day: this.solo.st.day } satisfies SoloSave)); } catch { /* full */ }
  }

  /** Start over (Practice Move: a new seed; Daily Van: the same van again). */
  reset() {
    try { localStorage.removeItem(this.key); } catch { /* blocked */ }
  }

  private push(entries: LogEntry[]) {
    this.last = entries.length ? { k: "anim", entries } : { k: "none" };
    this.save();
    this.subs.forEach((f) => f("change"));
    if (this.solo.st.ended) this.subs.forEach((f) => f("end"));
  }

  van() { return this.solo.van; }
  st() { return this.solo.st; }
  change() { return this.last; }
  placeable() { return placeable(this.solo.st, SOLO_ME); }
  jammed() { return jammed(this.solo.st, SOLO_ME); }
  ferdlUsed() { return !!this.solo.st.used[SOLO_ME]?.ferdl; }
  place(src: Src, x: number, y: number) { this.push(soloPlace(this.solo, src, x, y)); }
  ferdl(x: number, y: number) { this.push(soloFerdl(this.solo, x, y)); }
  note(n: Pick<NoteEv, "cells" | "preset" | "text" | "want">) { this.push(soloNote(this.solo, n)); }
  nextDay() { this.push(soloNextDay(this.solo)); }
  stuck() { return soloStuck(this.solo) || this.jammed(); }
  settled() { return !!this.solo.st.ended; }
  pending() { return 0; }
  nextDayIn() { return null; }
  mover(): MoverId { return "hilde"; }
  name() { return this.names.you; }
  color() { return 1; }
  on(f: (why: string) => void) { this.subs.add(f); return () => { this.subs.delete(f); }; }
  /** Daily Van stars (0..3). */
  stars() { return dailyVanStars(this.solo.st); }
  readonly days = SOLO_DAYS;
}
