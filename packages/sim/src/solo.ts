/**
 * Solo modes on the same engine. No events are sent.
 *
 * Practice Move: a local van (crew 1, 7 days). One "day" is one tray refill: the day rolls over
 * when all 3 tray pieces are used (or the player asks for the next day when stuck).
 * Daily Van: the same with one seed for everyone, from the UTC date.
 * Practice Garage: endless score attack, 3 boxes refill when all are used, over when none fits.
 */
import { BOX_KINDS } from "./pieces";
import { boxWeights, TRAY } from "./deal";
import { lineTp, applyEvent, newVan, placeable, rollTo } from "./replay";
import { hash32, Rng } from "./rng";
import { CELLS, type BoxKind, type Fx, type GameEv, type LogEntry, type NoteEv, type Src, type VanEv, type VanState } from "./types";
import { cellsAt, dayStart, fullLines } from "./van";

export const SOLO_DAYS = 7;
export const SOLO_ME = "@me:solo";
/** a fixed midnight (UTC) so solo days are stable */
const SOLO_T0 = 1_767_225_600_000; // 2026-01-01T00:00:00Z

export interface Solo {
  van: VanEv;
  st: VanState;
  events: GameEv[];
  seq: number;
}

export function newSolo(seed: number, id = "$practice"): { solo: Solo; log: LogEntry[] } {
  const van: VanEv = { id, sender: SOLO_ME, ts: SOLO_T0 + 3600_000, gen: 1, seed: seed >>> 0, off: 0, days: SOLO_DAYS, crew: 1, adj: 0 };
  const { st, entry } = newVan(van);
  return { solo: { van, st, events: [], seq: 0 }, log: [entry] };
}

/** One seed for everyone on a UTC date ("YYYY-MM-DD"). */
export const dailySeed = (date: string) => hash32("daily-van", date);
export const newDailyVan = (date: string) => newSolo(dailySeed(date), `$daily-${date}`);

function push(solo: Solo, e: GameEv): LogEntry[] {
  solo.events.push(e);
  return applyEvent(solo.st, e);
}

const nextTs = (solo: Solo) => dayStart(solo.van, solo.st.day) + 60_000 + ++solo.seq;
const nextId = (solo: Solo) => `$solo-${String(solo.seq).padStart(6, "0")}`;

/** Place a piece; rolls to the next day when the tray is used up. */
export function soloPlace(solo: Solo, src: Src, x: number, y: number): LogEntry[] {
  if (solo.st.ended) return [];
  const ts = nextTs(solo);
  const out = push(solo, { k: "place", id: nextId(solo), sender: SOLO_ME, ts, van: solo.van.id, day: solo.st.day, src, x, y });
  if (!solo.st.ended && (solo.st.used[SOLO_ME]?.slots.length ?? 0) >= TRAY) out.push(...soloNextDay(solo));
  return out;
}

export function soloFerdl(solo: Solo, x: number, y: number): LogEntry[] {
  if (solo.st.ended) return [];
  const ts = nextTs(solo);
  return push(solo, { k: "ferdl", id: nextId(solo), sender: SOLO_ME, ts, van: solo.van.id, day: solo.st.day, x, y });
}

export function soloNote(solo: Solo, note: Pick<NoteEv, "cells" | "preset" | "text" | "want">): LogEntry[] {
  if (solo.st.ended) return [];
  const ts = nextTs(solo);
  return push(solo, { k: "note", id: nextId(solo), sender: SOLO_ME, ts, van: solo.van.id, ...note });
}

/** Skip to the next day (the button when nothing fits any more). */
export function soloNextDay(solo: Solo): LogEntry[] {
  return rollTo(solo.st, solo.st.day + 1);
}

/** Can the solo player still do anything today? */
export const soloStuck = (solo: Solo) => placeable(solo.st, SOLO_ME).length === 0;

// ---------------------------------------------------------------- Practice Garage

export interface Garage {
  /** 0 empty, 1 filled */
  grid: number[];
  tray: (BoxKind | null)[];
  rng: number;
  score: number;
  lines: number;
  over: boolean;
}

function refill(g: Garage) {
  const r = new Rng(g.rng);
  const w = boxWeights(1);
  const weights = BOX_KINDS.map((k) => w[k]);
  g.tray = [0, 1, 2].map(() => BOX_KINDS[r.weighted(weights)]!);
  g.rng = r.state;
}

const gFits = (g: Garage, k: BoxKind, x: number, y: number) => {
  const c = cellsAt(k, x, y);
  return !!c && c.every((i) => g.grid[i] === 0);
};

export function garageAnyFit(g: Garage): boolean {
  for (const k of g.tray) if (k) for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if (gFits(g, k, x, y)) return true;
  return false;
}

export function newGarage(seed: number): Garage {
  const g: Garage = { grid: new Array<number>(CELLS).fill(0), tray: [], rng: hash32("garage", seed) | 0, score: 0, lines: 0, over: false };
  refill(g);
  return g;
}

/** Place tray slot `slot` at (x, y). Returns null if it is not allowed, else the effects. */
export function garagePlace(g: Garage, slot: number, x: number, y: number): Fx[] | null {
  const k = g.tray[slot];
  if (g.over || !k || !gFits(g, k, x, y)) return null;
  const cells = cellsAt(k, x, y)!;
  for (const i of cells) g.grid[i] = 1;
  g.tray[slot] = null;
  const fx: Fx[] = [{ t: "place", uid: 0, kind: k, by: SOLO_ME, cells, from: "tray" }];
  let pts = cells.length;
  const lines = fullLines(g.grid);
  if (lines.length) {
    const strapped = [...new Set(lines.flatMap((l) => l.cells))];
    for (const i of strapped) g.grid[i] = 0;
    fx.push({ t: "strap", by: SOLO_ME, lines: lines.map((l) => l.name), cells: strapped });
    pts += lineTp(lines.length);
    g.lines += lines.length;
  }
  g.score += pts;
  fx.push({ t: "tp", by: SOLO_ME, n: pts, why: lines.length ? "lines" : "cells" });
  if (g.tray.every((t) => !t)) refill(g);
  if (!garageAnyFit(g)) {
    g.over = true;
    fx.push({ t: "end", kind: "trip" });
  }
  return fx;
}
