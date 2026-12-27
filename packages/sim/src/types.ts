/**
 * Honk, Hilde! - the contract between the sim, the renderer and the room sync.
 *
 * Rules for this package: pure TypeScript, no DOM, never Math.random or Date. Everything random
 * comes from rng.ts seeded with stable inputs. All state is plain JSON (arrays and records), so a
 * snapshot is a structuredClone and a state hash is a hash of its JSON.
 */

export const W = 8;
export const H = 8;
export const CELLS = W * H;
export const DAY_MS = 86_400_000;

export type Mxid = string;

export type BoxKind =
  | "b1" | "b2h" | "b2v" | "b3h" | "b3v" | "b4"
  | "bl3a" | "bl3b" | "bl3c" | "bl3d"
  | "bl4a" | "bl4b" | "bl4c" | "bl4d" | "bl4e" | "bl4f" | "bl4g" | "bl4h"
  | "bt4a" | "bt4b" | "bt4c" | "bt4d"
  | "bs4a" | "bs4b" | "bs4c" | "bs4d";

export type FurnKind =
  | "clock" | "basket" | "sofa_l" | "sofa_r" | "wardrobe" | "teapot" | "lamp" | "table" | "chair" | "tv" | "plant"
  | "shelf" | "sewing" | "piano" | "aquarium" | "bicycle";

export type PieceKind = BoxKind | FurnKind;

/** A room event as the widget layer hands it over (normalised, untrusted content). */
export interface RawEvent {
  type: string;
  sender: string;
  event_id: string;
  /** origin_server_ts (or the LocalRoom stamp, or the local clock for a pending event) */
  ts: number;
  content: unknown;
  state_key?: string;
}

// ---------------------------------------------------------------- parsed events

/** io.honkhilde.van: the event id is the van id */
export interface VanEv {
  id: string;
  sender: Mxid;
  ts: number;
  gen: number;
  seed: number;
  /** the starter's UTC offset in minutes (local = utc + off) */
  off: number;
  days: number;
  crew: number;
  adj: number;
}

export type Slot = 0 | 1 | 2;
export type Src = { slot: Slot } | { curb: string };

export interface PlaceEv {
  k: "place";
  id: string;
  sender: Mxid;
  ts: number;
  van: string;
  day: number;
  src: Src;
  x: number;
  y: number;
}

export type NotePreset = "sofa_here" | "dont_block" | "clock_corner" | "your_turn" | "lure_cat";

export interface NoteEv {
  k: "note";
  id: string;
  sender: Mxid;
  ts: number;
  van: string;
  cells: [number, number][];
  preset?: NotePreset;
  text?: string;
  want?: PieceKind;
}

export interface FerdlEv {
  k: "ferdl";
  id: string;
  sender: Mxid;
  ts: number;
  van: string;
  day: number;
  x: number;
  y: number;
}

export type GameEv = PlaceEv | NoteEv | FerdlEv;

/** io.honkhilde.mover (per-player state) */
export interface Mover {
  color: number;
  medals: string[];
  garage: number;
  vans: number;
  ts: number;
}

// ---------------------------------------------------------------- van state

export interface Piece {
  uid: number;
  kind: PieceKind;
  /** who placed it (gets the TP for its cells and its lines) */
  by: Mxid;
  /** cell indices (y * W + x) still in the van */
  cells: number[];
  /** index into the van's list, -1 for a moving box */
  list: number;
  /** at least one of its cells was strapped */
  strapped: boolean;
  day: number;
  /** event id that placed it (or "" for a sim-made piece) */
  ev: string;
}

export interface CurbItem {
  /** L<listIndex> | K<day> | B<eventId> | F<eventId> */
  id: string;
  kind: PieceKind;
  /** list index, -1 for a moving box */
  list: number;
  /** for a bounced piece: whose tray it came from (Curb Rescue) */
  from?: Mxid;
  /** arrival order on the Curb */
  seq: number;
}

export interface Note {
  id: string;
  by: Mxid;
  ts: number;
  cells: number[];
  /** note cells that have been filled since the note was pinned (expires when all are) */
  covered: number[];
  preset?: NotePreset;
  text?: string;
  want?: PieceKind;
  kept: boolean;
}

export type CatMode = "van" | "basket" | "dashboard" | "roof";

export interface Cat {
  mode: CatMode;
  /** cell index while mode is "van", else -1 */
  at: number;
  /** piece uid of the basket she sits in while mode is "basket", else -1 */
  basket: number;
  /** times she hopped into a basket */
  lured: number;
  /** times she escaped after being walled in */
  escapes: number;
}

export interface Bundle {
  day: number;
  by: Mxid;
  /** "r0".."r7" | "c0".."c7" */
  line: string;
  ev: string;
}

export interface PlayerStats {
  tp: number;
  placed: number;
  /** distinct days with a placement */
  days: number[];
  lines: number;
  /** most lines strapped by one placement */
  best: number;
  /** list items packed by this player's lines */
  packed: number;
  lured: number;
  dashboard: number;
  clock: number;
  rescues: number;
  kept: number;
  ferdl: number;
  /** daily stars (0..3) per van day: 1 placed, 2 strapped a line, 3 packed a list item or lured the cat */
  stars: Record<number, number>;
}

export interface DayUse {
  slots: number[];
  curb: number;
  ferdl: boolean;
}

export type EndKind = "honk" | "trip";

export interface VanEnd {
  kind: EndKind;
  day: number;
  ts: number;
  /** the event that packed the last list item (honk) */
  ev?: string;
  by?: Mxid;
}

export interface VanState {
  van: VanEv;
  /** Hilde's list (kinds in delivery order) */
  list: PieceKind[];
  /** how many list items have been put on the Curb so far */
  delivered: number;
  packed: boolean[];
  /** cell -> piece uid (0 = empty) */
  grid: number[];
  pieces: Record<number, Piece>;
  nextUid: number;
  cat: Cat;
  curb: CurbItem[];
  curbSeq: number;
  notes: Record<Mxid, Note>;
  tower: Bundle[];
  /** current day (0 = start day) */
  day: number;
  /** per-mover use of today's tray, curb allowance and Ferdl */
  used: Record<Mxid, DayUse>;
  players: Record<Mxid, PlayerStats>;
  ended: VanEnd | null;
}

// ---------------------------------------------------------------- effects (for the renderer and the news strip)

export type Fx =
  | { t: "day"; day: number }
  | { t: "deliver"; ids: string[] }
  | { t: "place"; uid: number; kind: PieceKind; by: Mxid; cells: number[]; from: "tray" | "curb" }
  | { t: "bounce"; kind: PieceKind; by: Mxid; curb: string }
  | { t: "lure"; by: Mxid; uid: number; from: number }
  | { t: "strap"; by: Mxid; lines: string[]; cells: number[] }
  | { t: "pack"; by: Mxid; list: number; kind: PieceKind }
  | { t: "dashboard"; by: Mxid }
  | { t: "tp"; by: Mxid; n: number; why: TpWhy }
  | { t: "rescue"; by: Mxid; from: Mxid }
  | { t: "kept"; by: Mxid; note: string }
  | { t: "note"; by: Mxid; id: string }
  | { t: "noteGone"; by: Mxid; id: string }
  | { t: "catMove"; from: number; to: number; mode: CatMode }
  | { t: "catEscape"; from: number; to: number }
  | { t: "knock"; curb: string; kind: PieceKind }
  | { t: "drop"; curb: string }
  | { t: "ferdl"; by: Mxid; curb: string; kind: PieceKind; cells: number[] }
  | { t: "end"; kind: EndKind };

export type TpWhy = "cells" | "lines" | "packed" | "cat" | "rescue" | "kept";

/**
 * What happened to one event in the replay:
 * ok        applied
 * bounced   an own-tray piece that did not fit: it is now on the Curb
 * taken     a curb piece someone else had already placed (not an error)
 * nofit     a curb piece that did not fit (it stays on the Curb)
 * late      the van had already ended
 * invalid   failed validation (forged slot, wrong day, no jam for Ferdl, ...)
 * other     belongs to another van
 */
export type Outcome = "ok" | "bounced" | "taken" | "nofit" | "late" | "invalid" | "other";

export interface LogEntry {
  /** event id, or "" for a day rollover */
  id: string;
  outcome: Outcome;
  fx: Fx[];
}
