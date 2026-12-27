/**
 * The replay: every client sorts the accepted events of a van by (origin_server_ts, event_id) and
 * runs them through this engine. Before each event the day rollovers up to its day are applied
 * (cat move, deliveries, tray expiry, the second trip after the last day). The result is the same
 * on every client that has seen the same events, whatever order they arrived in.
 */
import { catNight, startCat, tryLure } from "./cat";
import { deal, TRAY } from "./deal";
import { curbPerDay, deliveriesOn, makeList } from "./list";
import { isBox } from "./pieces";
import { hash32 } from "./rng";
import {
  CELLS, type CurbItem, type DayUse, type FerdlEv, type Fx, type GameEv, type LogEntry, type Mxid, type NoteEv,
  type Outcome, type Piece, type PieceKind, type PlaceEv, type PlayerStats, type TpWhy, type VanEv, type VanState,
} from "./types";
import { cellsAt, dayOf, dayStart, fits, fitsAnywhere, fullLines, idx } from "./van";

/** Moving boxes kept on the Curb; above this the oldest are dropped (list items never are). */
export const CURB_BOXES = 10;
export const LINE_TP = [0, 10, 30, 60, 100] as const;
export const PACK_TP = 5;
export const RESCUE_TP = 5;
export const KEPT_TP = 5;

export const lineTp = (n: number) => LINE_TP[Math.min(4, n)]!;

/** (ts, id) order: the one order every client agrees on. */
export const byTsId = <T extends { ts: number; id: string }>(a: T, b: T) =>
  a.ts - b.ts || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function newStats(): PlayerStats {
  return { tp: 0, placed: 0, days: [], lines: 0, best: 0, packed: 0, lured: 0, dashboard: 0, clock: 0, rescues: 0, kept: 0, ferdl: 0, stars: {} };
}

const pl = (st: VanState, m: Mxid): PlayerStats => (st.players[m] ??= newStats());
const useOf = (st: VanState, m: Mxid): DayUse => (st.used[m] ??= { slots: [], curb: 0, ferdl: false });

function star(st: VanState, m: Mxid, n: number) {
  const s = pl(st, m).stars;
  s[st.day] = Math.max(s[st.day] ?? 0, n);
}

function tp(st: VanState, m: Mxid, n: number, why: TpWhy, fx: Fx[]) {
  pl(st, m).tp += n;
  fx.push({ t: "tp", by: m, n, why });
}

function addCurb(st: VanState, item: Omit<CurbItem, "seq">, fx: Fx[]) {
  st.curb.push({ ...item, seq: st.curbSeq++ });
  let boxes = st.curb.filter((c) => c.list < 0);
  while (boxes.length > CURB_BOXES) {
    const old = boxes.reduce((a, b) => (b.seq < a.seq ? b : a));
    st.curb = st.curb.filter((c) => c !== old);
    fx.push({ t: "drop", curb: old.id });
    boxes = st.curb.filter((c) => c.list < 0);
  }
}

function removePiece(st: VanState, p: Piece) {
  for (const i of p.cells) if (st.grid[i] === p.uid) st.grid[i] = 0;
  delete st.pieces[p.uid];
}

function deliver(st: VanState, fx: Fx[]) {
  const n = deliveriesOn(st.day, st.list.length - st.delivered, st.van.days);
  if (!n) return;
  const ids: string[] = [];
  for (let k = 0; k < n; k++) {
    const i = st.delivered++;
    const id = `L${i}`;
    addCurb(st, { id, kind: st.list[i]!, list: i }, fx);
    ids.push(id);
  }
  fx.push({ t: "deliver", ids });
}

// ---------------------------------------------------------------- start and rollovers

/** A fresh van on day 0: list made, cat on her start cell, the first deliveries on the Curb. */
export function newVan(van: VanEv): { st: VanState; entry: LogEntry } {
  const list = makeList(van);
  const st: VanState = {
    van, list, delivered: 0, packed: list.map(() => false), grid: new Array<number>(CELLS).fill(0), pieces: {}, nextUid: 1,
    cat: { mode: "van", at: 0, basket: -1, lured: 0, escapes: 0 }, curb: [], curbSeq: 0, notes: {}, tower: [], day: 0,
    used: {}, players: {}, ended: null,
  };
  startCat(st);
  const fx: Fx[] = [{ t: "day", day: 0 }];
  deliver(st, fx);
  return { st, entry: { id: "", outcome: "ok", fx } };
}

function endVan(st: VanState, kind: "honk" | "trip", ts: number, fx: Fx[], ev?: string, by?: Mxid) {
  st.ended = { kind, day: st.day, ts, ...(ev ? { ev } : {}), ...(by ? { by } : {}) };
  if (kind === "honk" && st.cat.mode !== "dashboard") {
    // she was never packed in her basket: she jumps onto the dashboard at the last second anyway
    st.cat.mode = "dashboard";
    st.cat.at = -1;
  }
  fx.push({ t: "end", kind });
}

/** Apply every rollover up to day `d` (capped at `days`, the second trip). Returns one log entry per rollover. */
export function rollTo(st: VanState, d: number): LogEntry[] {
  const out: LogEntry[] = [];
  const target = Math.min(d, st.van.days);
  while (!st.ended && st.day < target) {
    st.day++;
    st.used = {};
    const fx: Fx[] = [{ t: "day", day: st.day }];
    if (st.day >= st.van.days) {
      endVan(st, "trip", dayStart(st.van, st.van.days), fx);
    } else {
      const knocked = catNight(st, st.day, fx, (by, n) => {
        tp(st, by, n, "cat", fx);
        pl(st, by).lured++;
      });
      if (knocked) {
        removePiece(st, knocked);
        const curb = `K${st.day}`;
        addCurb(st, { id: curb, kind: knocked.kind, list: knocked.list }, fx);
        fx.push({ t: "knock", curb, kind: knocked.kind });
      }
      deliver(st, fx);
    }
    out.push({ id: "", outcome: "ok", fx });
  }
  return out;
}

// ---------------------------------------------------------------- strapping

/** Strap every full row and column at once; pack the list items they touch. */
function strap(st: VanState, by: Mxid, ev: string, fx: Fx[]): number {
  const lines = fullLines(st.grid);
  if (!lines.length) return 0;
  const cells = [...new Set(lines.flatMap((l) => l.cells))].sort((a, b) => a - b);
  const touched = new Set<Piece>();
  for (const i of cells) {
    const p = st.pieces[st.grid[i]!];
    st.grid[i] = 0;
    if (!p) continue;
    p.cells = p.cells.filter((c) => c !== i);
    p.strapped = true;
    touched.add(p);
  }
  fx.push({ t: "strap", by, lines: lines.map((l) => l.name), cells });
  for (const l of lines) st.tower.push({ day: st.day, by, line: l.name, ev });
  const s = pl(st, by);
  s.lines += lines.length;
  s.best = Math.max(s.best, lines.length);
  star(st, by, 2);
  tp(st, by, lineTp(lines.length), "lines", fx);
  for (const p of [...touched].sort((a, b) => a.uid - b.uid)) {
    if (p.list >= 0 && !st.packed[p.list]) {
      st.packed[p.list] = true;
      s.packed++;
      star(st, by, 3);
      if (p.kind === "clock") s.clock++;
      fx.push({ t: "pack", by, list: p.list, kind: p.kind });
      tp(st, by, PACK_TP, "packed", fx);
    }
    if (st.cat.mode === "basket" && st.cat.basket === p.uid) {
      st.cat.mode = "dashboard";
      st.cat.basket = -1;
      s.dashboard++;
      fx.push({ t: "dashboard", by });
    }
    if (!p.cells.length) delete st.pieces[p.uid];
  }
  return lines.length;
}

// ---------------------------------------------------------------- events

/** Is `m` jammed: they have something left to place today, and none of it fits anywhere? */
export function jammed(st: VanState, m: Mxid): boolean {
  const kinds = placeable(st, m).map((c) => c.kind);
  return kinds.length > 0 && !kinds.some((k) => fitsAnywhere(st, k));
}

/** What `m` may still place today: unused tray slots, plus the Curb while their curb allowance lasts. */
export function placeable(st: VanState, m: Mxid): { src: { slot: 0 | 1 | 2 } | { curb: string }; kind: PieceKind }[] {
  if (st.ended || st.day >= st.van.days) return [];
  const use = st.used[m];
  const tray = deal(st.van.seed, st.day, m, st.van.crew);
  const out: { src: { slot: 0 | 1 | 2 } | { curb: string }; kind: PieceKind }[] = [];
  for (let s = 0; s < TRAY; s++) if (!use?.slots.includes(s)) out.push({ src: { slot: s as 0 | 1 | 2 }, kind: tray[s]! });
  if ((use?.curb ?? 0) < curbPerDay(st.van.crew)) for (const c of st.curb) out.push({ src: { curb: c.id }, kind: c.kind });
  return out;
}

function checkDay(st: VanState, e: { ts: number; day: number }): boolean {
  const d = dayOf(st.van, e.ts);
  return d === e.day && d >= 0 && d === st.day && d < st.van.days;
}

function applyPlace(st: VanState, e: PlaceEv): LogEntry {
  const fx: Fx[] = [];
  const res = (outcome: Outcome): LogEntry => ({ id: e.id, outcome, fx });
  if (!checkDay(st, e)) return res("invalid");
  const use: DayUse = st.used[e.sender] ?? { slots: [], curb: 0, ferdl: false };
  let kind: PieceKind;
  let item: CurbItem | undefined;
  if ("slot" in e.src) {
    if (use.slots.includes(e.src.slot)) return res("invalid");
    kind = deal(st.van.seed, st.day, e.sender, st.van.crew)[e.src.slot];
  } else {
    const id = e.src.curb;
    item = st.curb.find((c) => c.id === id);
    if (!item) return res("taken");
    if (use.curb >= curbPerDay(st.van.crew)) return res("invalid");
    kind = item.kind;
  }
  if (!fits(st, kind, e.x, e.y)) {
    if (!("slot" in e.src)) return res("nofit");
    st.used[e.sender] = use;
    use.slots.push(e.src.slot);
    const curb = `B${e.id}`;
    addCurb(st, { id: curb, kind, list: -1, from: e.sender }, fx);
    fx.push({ t: "bounce", kind, by: e.sender, curb });
    return res("bounced");
  }
  // place it
  const cells = cellsAt(kind, e.x, e.y)!;
  const p: Piece = { uid: st.nextUid++, kind, by: e.sender, cells, list: item ? item.list : -1, strapped: false, day: st.day, ev: e.id };
  st.pieces[p.uid] = p;
  for (const i of cells) st.grid[i] = p.uid;
  st.used[e.sender] = use;
  if (item) {
    st.curb = st.curb.filter((c) => c !== item);
    use.curb++;
  } else use.slots.push((e.src as { slot: number }).slot);
  const s = pl(st, e.sender);
  s.placed++;
  if (!s.days.includes(st.day)) s.days.push(st.day);
  star(st, e.sender, 1);
  fx.push({ t: "place", uid: p.uid, kind, by: e.sender, cells, from: item ? "curb" : "tray" });
  tp(st, e.sender, cells.length, "cells", fx);
  if (item?.from && item.from !== e.sender) {
    s.rescues++;
    fx.push({ t: "rescue", by: e.sender, from: item.from });
    tp(st, e.sender, RESCUE_TP, "rescue", fx);
  }
  // sticky notes: a wish kept, cells covered
  for (const n of Object.values(st.notes).sort((a, b) => (a.by < b.by ? -1 : 1))) {
    const hit = cells.filter((i) => n.cells.includes(i));
    if (!hit.length) continue;
    for (const i of hit) if (!n.covered.includes(i)) n.covered.push(i);
    if (n.want === kind && !n.kept) {
      n.kept = true;
      pl(st, n.by).kept++;
      fx.push({ t: "kept", by: n.by, note: n.id });
      tp(st, n.by, KEPT_TP, "kept", fx);
    }
  }
  // the cat basket next to Pfeffer
  tryLure(st, p, fx, (by, n) => {
    tp(st, by, n, "cat", fx);
    pl(st, by).lured++;
    star(st, by, 3);
  });
  strap(st, e.sender, e.id, fx);
  for (const n of Object.values(st.notes))
    if (n.covered.length >= n.cells.length) {
      delete st.notes[n.by];
      fx.push({ t: "noteGone", by: n.by, id: n.id });
    }
  if (st.packed.every(Boolean)) endVan(st, "honk", e.ts, fx, e.id, e.sender);
  return res("ok");
}

function applyFerdl(st: VanState, e: FerdlEv): LogEntry {
  const fx: Fx[] = [];
  const res = (outcome: Outcome): LogEntry => ({ id: e.id, outcome, fx });
  if (!checkDay(st, e)) return res("invalid");
  if (st.used[e.sender]?.ferdl) return res("invalid");
  const p = st.pieces[st.grid[idx(e.x, e.y)] ?? 0];
  if (!p || !isBox(p.kind) || p.strapped) return res("invalid");
  if (!jammed(st, e.sender)) return res("invalid");
  const cells = p.cells.slice();
  removePiece(st, p);
  const curb = `F${e.id}`;
  addCurb(st, { id: curb, kind: p.kind, list: -1 }, fx);
  useOf(st, e.sender).ferdl = true;
  pl(st, e.sender).ferdl++;
  fx.push({ t: "ferdl", by: e.sender, curb, kind: p.kind, cells });
  return res("ok");
}

function applyNote(st: VanState, e: NoteEv): LogEntry {
  const fx: Fx[] = [];
  if (dayOf(st.van, e.ts) < 0) return { id: e.id, outcome: "invalid", fx };
  const cells = e.cells.map(([x, y]) => idx(x, y));
  const old = st.notes[e.sender];
  if (old) fx.push({ t: "noteGone", by: e.sender, id: old.id });
  const covered = cells.filter((i) => st.grid[i] !== 0);
  st.notes[e.sender] = {
    id: e.id, by: e.sender, ts: e.ts, cells, covered, kept: false,
    ...(e.preset ? { preset: e.preset } : {}), ...(e.text ? { text: e.text } : {}), ...(e.want ? { want: e.want } : {}),
  };
  fx.push({ t: "note", by: e.sender, id: e.id });
  if (covered.length >= cells.length) {
    delete st.notes[e.sender];
    fx.push({ t: "noteGone", by: e.sender, id: e.id });
  }
  return { id: e.id, outcome: "ok", fx };
}

/**
 * Apply one event (mutates `st`). Rollovers up to the event's day are applied first; their log
 * entries come before the event's own entry. Only for events that come after every event already
 * applied in (ts, id) order (a live echo, a bot, solo play). A late event with an earlier (ts, id)
 * needs a full `replay()`.
 */
export function applyEvent(st: VanState, e: GameEv): LogEntry[] {
  if (e.van !== st.van.id) return [{ id: e.id, outcome: "other", fx: [] }];
  const d = dayOf(st.van, e.ts);
  const out = d > st.day ? rollTo(st, d) : [];
  if (st.ended) out.push({ id: e.id, outcome: "late", fx: [] });
  else if (e.k === "place") out.push(applyPlace(st, e));
  else if (e.k === "ferdl") out.push(applyFerdl(st, e));
  else out.push(applyNote(st, e));
  return out;
}

export interface Replay {
  st: VanState;
  log: LogEntry[];
  /** outcome per event id */
  outcome: Record<string, Outcome>;
}

/**
 * Replay a van: sort the events by (ts, id), apply them, then roll over to `until` (a timestamp,
 * usually the widget's "now"; only for display: it advances days, moves the cat, ends a van whose
 * last day has passed). Events of other vans are ignored. Duplicate event ids count once.
 */
export function replay(van: VanEv, events: readonly GameEv[], until?: number): Replay {
  const { st, entry } = newVan(van);
  const log: LogEntry[] = [entry];
  const outcome: Record<string, Outcome> = {};
  const seen = new Set<string>();
  const evs = events.filter((e) => e.van === van.id && !seen.has(e.id) && seen.add(e.id)).sort(byTsId);
  for (const e of evs) {
    const entries = applyEvent(st, e);
    log.push(...entries);
    outcome[e.id] = entries[entries.length - 1]!.outcome;
  }
  if (until !== undefined) log.push(...rollTo(st, dayOf(van, until)));
  return { st, log, outcome };
}

/** A stable hash of a van state (same events + same seed => same hash on every client). */
export function stateHash(st: VanState): number {
  return hash32(stableJson(st));
}

export function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  if (v && typeof v === "object")
    return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stableJson((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v) ?? "null";
}

/** How many list items are packed. */
export const packedCount = (st: VanState) => st.packed.filter(Boolean).length;

/** For the renderer: kind of piece at a cell (or null). */
export const kindAt = (st: VanState, i: number): PieceKind | null => st.pieces[st.grid[i] ?? 0]?.kind ?? null;
