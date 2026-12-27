/**
 * hello + digest: late joiners, reloads and new E2EE members catch up from a peer's compact copy
 * of the room log. Digests are untrusted: every row is parsed like a live event, and merging only
 * ever adds (events by id, a mover only when its ts is newer, your own mover only when you have none).
 */
import { EV, moverContent, parseFerdl, parseMover, parseNote, parsePlace, parseVan, vanContent } from "./parse";
import { byTsId } from "./replay";
import type { GameEv, Mover, Mxid, RawEvent, VanEv } from "./types";

export const DIGEST_VANS = 3;
export const DIGEST_ROWS = 400;
export const DIGEST_MOVERS = 60;
export const DIGEST_BYTES = 48 * 1024;
export const DIGEST_PARTS = 4;

/** Everything a client knows about the room's game (also the shape of the per-room localStorage cache). */
export interface RoomLog {
  vans: Record<string, VanEv>;
  events: Record<string, GameEv>;
  movers: Record<Mxid, Mover>;
}

export const emptyLog = (): RoomLog => ({ vans: {}, events: {}, movers: {} });

type VanRow = { id: string; sender: string; ts: number } & ReturnType<typeof vanContent>;
/** [id, senderIdx, ts, typeCode, ...fields]  0 place: day, slot|curbId, x, y  1 note: cells (flat), preset|0, text|0, want|0  2 ferdl: day, x, y */
export type Row = (string | number | number[])[];

export interface DigestContent {
  v: 1;
  re?: string;
  part: number;
  of: number;
  vans: VanRow[];
  /** sender table for the rows */
  who: string[];
  evs: Row[];
  movers: Record<Mxid, ReturnType<typeof moverContent>>;
}

export interface Digest {
  re?: string;
  part: number;
  of: number;
  vans: VanEv[];
  events: GameEv[];
  movers: Record<Mxid, Mover>;
}

const utf8 = (s: string) => new TextEncoder().encode(s).length;

/** Drop notes that a newer note of the same sender replaced (only the newest note per sender matters). */
function liveEvents(events: readonly GameEv[]): GameEv[] {
  const newest = new Map<string, GameEv>();
  for (const e of events) if (e.k === "note") {
    const o = newest.get(e.sender);
    if (!o || byTsId(o, e) < 0) newest.set(e.sender, e);
  }
  return events.filter((e) => e.k !== "note" || newest.get(e.sender) === e);
}

function toRow(e: GameEv, si: number): Row {
  if (e.k === "place") return [e.id, si, e.ts, 0, e.day, "slot" in e.src ? e.src.slot : e.src.curb, e.x, e.y];
  if (e.k === "ferdl") return [e.id, si, e.ts, 2, e.day, e.x, e.y];
  return [e.id, si, e.ts, 1, e.cells.flat(), e.preset ?? 0, e.text ?? 0, e.want ?? 0];
}

/**
 * Build the digest for the current van (`vans[0]`) and up to two predecessors. Pending events
 * (ids starting with "~") never go in. Returns 1..4 parts, each at most 48 KB.
 */
export function buildDigest(vans: readonly VanEv[], events: readonly GameEv[], movers: Record<Mxid, Mover>, re?: string): DigestContent[] {
  const vs = vans.slice(0, DIGEST_VANS);
  const cur = vs[0];
  const evs = cur
    ? liveEvents(events.filter((e) => e.van === cur.id && !e.id.startsWith("~"))).sort(byTsId).slice(0, DIGEST_ROWS)
    : [];
  const vanRows: VanRow[] = vs.map((v) => ({ id: v.id, sender: v.sender, ts: v.ts, ...vanContent(v) }));
  const mv: DigestContent["movers"] = {};
  for (const k of Object.keys(movers).sort().slice(0, DIGEST_MOVERS)) mv[k] = moverContent(movers[k]!);
  const make = (chunk: GameEv[], part: number, of: number): DigestContent => {
    const who: string[] = [];
    const rows = chunk.map((e) => {
      let si = who.indexOf(e.sender);
      if (si < 0) si = who.push(e.sender) - 1;
      return toRow(e, si);
    });
    return { v: 1, ...(re ? { re } : {}), part, of, vans: vanRows, who, evs: rows, movers: part === 0 ? mv : {} };
  };
  for (let of = 1; of <= DIGEST_PARTS; of++) {
    const size = Math.ceil(evs.length / of);
    const parts = Array.from({ length: of }, (_, p) => make(evs.slice(p * size, (p + 1) * size), p, of));
    if (parts.every((p) => utf8(JSON.stringify(p)) <= DIGEST_BYTES)) return parts;
  }
  // still too big: trim the newest rows until 4 parts fit
  let keep = evs.length;
  while (keep > 0) {
    keep = Math.floor(keep * 0.9);
    const size = Math.ceil(keep / DIGEST_PARTS);
    const parts = Array.from({ length: DIGEST_PARTS }, (_, p) => make(evs.slice(p * size, Math.min(keep, (p + 1) * size)), p, DIGEST_PARTS));
    if (parts.every((p) => utf8(JSON.stringify(p)) <= DIGEST_BYTES)) return parts;
  }
  return [make([], 0, 1)];
}

const isObj = (c: unknown): c is Record<string, unknown> => !!c && typeof c === "object" && !Array.isArray(c);

function rowToEvent(r: unknown, who: string[], van: string): GameEv | null {
  if (!Array.isArray(r) || r.length < 4 || r.length > 8) return null;
  const [id, si, ts, code] = r;
  if (typeof id !== "string" || !Number.isInteger(si) || !Number.isFinite(ts)) return null;
  const sender = who[si as number];
  if (typeof sender !== "string") return null;
  const raw = (type: string, content: Record<string, unknown>): RawEvent => ({ type, sender, event_id: id, ts: ts as number, content: { v: 1, van, ...content } });
  if (code === 0 && r.length === 8) {
    const [, , , , day, src, x, y] = r;
    return parsePlace(raw(EV.place, { day, src: typeof src === "string" ? { curb: src } : { slot: src }, x, y }));
  }
  if (code === 2 && r.length === 7) {
    const [, , , , day, x, y] = r;
    return parseFerdl(raw(EV.ferdl, { day, x, y }));
  }
  if (code === 1 && r.length === 8) {
    const [, , , , flat, preset, text, want] = r;
    if (!Array.isArray(flat) || flat.length > 8 || flat.length % 2) return null;
    const cells: unknown[] = [];
    for (let i = 0; i < flat.length; i += 2) cells.push([flat[i], flat[i + 1]]);
    return parseNote(raw(EV.note, {
      cells, ...(preset !== 0 ? { preset } : {}), ...(text !== 0 ? { text } : {}), ...(want !== 0 ? { want } : {}),
    }));
  }
  return null;
}

/** Validate a digest event. Returns null if anything at the top level is off; bad rows are dropped one by one. */
export function parseDigest(e: RawEvent): Digest | null {
  if (e.type !== EV.digest) return null;
  const c = e.content;
  if (!isObj(c) || c.v !== 1) return null;
  if (!Number.isInteger(c.part) || !Number.isInteger(c.of) || (c.of as number) < 1 || (c.of as number) > DIGEST_PARTS) return null;
  if ((c.part as number) < 0 || (c.part as number) >= (c.of as number)) return null;
  if (c.re !== undefined && (typeof c.re !== "string" || c.re.length > 255)) return null;
  if (!Array.isArray(c.vans) || c.vans.length > DIGEST_VANS) return null;
  if (!Array.isArray(c.evs) || c.evs.length > DIGEST_ROWS) return null;
  if (!Array.isArray(c.who) || c.who.length > DIGEST_ROWS || !c.who.every((w) => typeof w === "string" && w.length <= 255)) return null;
  if (!isObj(c.movers) || Object.keys(c.movers).length > DIGEST_MOVERS) return null;
  const vans: VanEv[] = [];
  for (const v of c.vans) {
    if (!isObj(v)) return null;
    const { id, sender, ts, ...content } = v;
    const pv = parseVan({ type: EV.van, event_id: id as string, sender: sender as string, ts: ts as number, content });
    if (!pv) return null;
    vans.push(pv);
  }
  const events: GameEv[] = [];
  const cur = vans[0];
  if (cur) for (const r of c.evs) {
    const ev = rowToEvent(r, c.who as string[], cur.id);
    if (ev) events.push(ev);
  }
  const movers: Record<Mxid, Mover> = {};
  for (const [k, m] of Object.entries(c.movers)) {
    if (k.length > 255) continue;
    const pm = parseMover(m);
    if (pm) movers[k] = pm;
  }
  return { ...(c.re ? { re: c.re as string } : {}), part: c.part as number, of: c.of as number, vans, events, movers };
}

/** Add-only merge. Returns how many things were new (0 = nothing changed, so merging is idempotent). */
export function mergeDigest(log: RoomLog, d: Pick<Digest, "vans" | "events" | "movers">, me: Mxid): number {
  let n = 0;
  for (const v of d.vans) if (!log.vans[v.id]) { log.vans[v.id] = v; n++; }
  for (const e of d.events) if (!log.events[e.id]) { log.events[e.id] = e; n++; }
  for (const [k, m] of Object.entries(d.movers)) {
    const have = log.movers[k];
    if (k === me ? !have : !have || m.ts > have.ts) { log.movers[k] = m; n++; }
  }
  return n;
}

/**
 * Responder delay for a hello: users active recently are ranked by user id; rank r waits
 * 500 + r * 2500 ms + jitter. Above rank 4 nobody answers (null).
 */
export function responderDelay(me: Mxid, active: readonly Mxid[], jitter: number): number | null {
  const ranked = [...new Set([...active, me])].sort();
  const r = ranked.indexOf(me);
  if (r > 4) return null;
  return 500 + r * 2500 + Math.max(0, Math.min(1, jitter)) * 400;
}
