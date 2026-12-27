/**
 * Which van the room plays, how the next van is set up, when the end is final and which vans a
 * player gets credit for. Never the local clock for decisions that must agree across clients.
 */
import { LIST_MIN, listLength } from "./list";
import { replay } from "./replay";
import type { GameEv, Mxid, VanEv, VanState } from "./types";
import { vanDays } from "./van";

/** How long an end must hold with no pending local events before it counts (E2EE delivery takes seconds). */
export const END_GRACE_MS = 4000;
/** Crew = 1 + other movers active in this window before the van start. */
export const CREW_WINDOW_MS = 48 * 3600_000;
export const CREW_MAX = 8;

const earlier = (a: VanEv, b: VanEv) => a.ts < b.ts || (a.ts === b.ts && a.id < b.id);

/**
 * The van the room plays: the highest generation, then the earliest (ts, event_id). A van whose
 * gen is not above the gen of a van that already ended is ignored (a stale "start" after an ending),
 * unless it is itself one of the ended vans.
 */
export function chooseVan(vans: readonly VanEv[], ended: ReadonlySet<string> = new Set()): VanEv | null {
  let g = 0;
  for (const v of vans) if (ended.has(v.id)) g = Math.max(g, v.gen);
  let best: VanEv | null = null;
  for (const v of vans) {
    if (!ended.has(v.id) && v.gen <= g) continue;
    if (!best || v.gen > best.gen || (v.gen === best.gen && earlier(v, best))) best = v;
  }
  return best;
}

/** Crew for a new van: 1 (the starter) + distinct other senders of game events in the last 48 h, capped at 8. */
export function crewOf(activity: readonly { sender: Mxid; ts: number }[], starter: Mxid, now: number): number {
  const s = new Set<string>();
  for (const a of activity) if (a.sender !== starter && a.ts <= now && now - a.ts <= CREW_WINDOW_MS) s.add(a.sender);
  return Math.min(CREW_MAX, 1 + s.size);
}

export interface PrevVan {
  gen: number;
  adj: number;
  ended: "honk" | "trip";
}

/**
 * Content for a new van started at `now` by someone at UTC offset `off` (minutes). After a full
 * departure the list grows by 2, after a second trip it shrinks by 2 (never below the minimum).
 */
export function nextVan(prev: PrevVan | null, now: number, off: number, crew: number, seed: number):
  Omit<VanEv, "id" | "sender" | "ts"> {
  const gen = prev ? Math.min(999, prev.gen + 1) : 1;
  let adj = prev ? prev.adj + (prev.ended === "honk" ? 2 : -2) : 0;
  // never below the minimum list length for this crew, and inside the event's −16..16 range
  adj = Math.max(-16, LIST_MIN - listLength(crew, 0), Math.min(16, adj));
  return { gen, seed: seed >>> 0, off: Math.max(-720, Math.min(840, Math.round(off))), days: vanDays(now, off), crew: Math.max(1, Math.min(CREW_MAX, crew)), adj };
}

/** Pending local events (no server echo yet) have ids starting with "~". */
export const isPending = (e: { id: string }) => e.id.startsWith("~");

export interface EndWatch {
  key: string;
  since: number;
}

/**
 * The end only counts when the van has ended, no event of ours is pending, and the same end (same
 * finishing event) has held for `grace` ms of local time: a rival event with a smaller
 * (origin_server_ts, event_id) can still arrive and change who packed the last item, or whether.
 */
export function settleEnd(st: VanState, pending: number, watch: EndWatch | null, now: number, grace = END_GRACE_MS):
  { watch: EndWatch | null; end: boolean } {
  if (!st.ended || pending > 0) return { watch: null, end: false };
  const key = `${st.ended.kind}:${st.ended.ev ?? ""}`;
  if (!watch || watch.key !== key) return { watch: { key, since: now }, end: grace <= 0 };
  return { watch, end: now - watch.since >= grace };
}

/**
 * Vans `me` gets the honk credit for: fully packed, with at least one placement of mine, ended at
 * least `grace` ms ago by server time, and not in `credited`. Idempotent per van id.
 */
export function vansToCredit(vans: readonly VanEv[], events: readonly GameEv[], me: Mxid, credited: readonly string[], now: number, grace = END_GRACE_MS): string[] {
  const out: string[] = [];
  for (const v of vans) {
    if (credited.includes(v.id)) continue;
    const evs = events.filter((e) => e.van === v.id && !isPending(e));
    if (!evs.some((e) => e.sender === me && e.k === "place")) continue;
    const { st } = replay(v, evs);
    if (st.ended?.kind !== "honk" || !(st.players[me]?.placed ?? 0)) continue;
    if (now - st.ended.ts < grace) continue;
    out.push(v.id);
  }
  return out;
}
