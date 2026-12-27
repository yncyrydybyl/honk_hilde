/**
 * Validation of untrusted room content. Every parse* checks types, ranges and lengths and returns
 * null for anything unknown, malformed or oversized. Content with an unknown `v` is ignored.
 */
import { isKind } from "./pieces";
import type { FerdlEv, GameEv, Mover, NoteEv, NotePreset, PlaceEv, RawEvent, Src, VanEv } from "./types";

export const NS = "io.honkhilde";
export const EV = {
  van: `${NS}.van`,
  place: `${NS}.place`,
  note: `${NS}.note`,
  ferdl: `${NS}.ferdl`,
  mover: `${NS}.mover`,
  hello: `${NS}.hello`,
  digest: `${NS}.digest`,
  daily: `${NS}.daily`,
} as const;

export const NOTE_PRESETS: readonly NotePreset[] = ["sofa_here", "dont_block", "clock_corner", "your_turn", "lure_cat"];
export const NOTE_TEXT_MAX = 40;
export const MEDAL_IDS = [
  "first_klonk", "first_strap", "double_strap", "tape_master", "cat_whisperer", "dashboard_cat", "grandpas_clock",
  "curb_rescue", "kept_my_word", "ferdl_buddy", "wobbly_tower", "honk_honk", "early_bird", "gerda_too", "every_day",
  "garage_500",
] as const;
export type MedalId = (typeof MEDAL_IDS)[number];

const MAX_ID = 255;
export const CURB_ID = /^(L\d{1,2}|K\d{1,2}|[BF]\$[^\s]{1,250})$/;

const obj = (c: unknown): Record<string, unknown> | null => (c && typeof c === "object" && !Array.isArray(c) ? (c as Record<string, unknown>) : null);
const int = (v: unknown, lo: number, hi: number): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const str = (v: unknown, max = MAX_ID): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
const v1 = (o: Record<string, unknown>) => o.v === 1;
const head = (e: RawEvent) => str(e.event_id) && str(e.sender) && Number.isFinite(e.ts);

/** Strip control characters and trim; null if empty or too long. */
export function cleanText(t: unknown, max = NOTE_TEXT_MAX): string | null {
  if (typeof t !== "string" || t.length > max * 4) return null;
  // eslint-disable-next-line no-control-regex
  const s = t.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim();
  return s.length && [...s].length <= max ? s : null;
}

export function parseVan(e: RawEvent): VanEv | null {
  if (e.type !== EV.van || !head(e)) return null;
  const o = obj(e.content);
  if (!o || !v1(o)) return null;
  if (!int(o.gen, 1, 999) || !int(o.seed, 0, 0xffffffff) || !int(o.off, -720, 840) || !int(o.days, 4, 10) || !int(o.crew, 1, 8) || !int(o.adj, -16, 16))
    return null;
  return { id: e.event_id, sender: e.sender, ts: e.ts, gen: o.gen, seed: o.seed, off: o.off, days: o.days, crew: o.crew, adj: o.adj };
}

export function parseSrc(s: unknown): Src | null {
  const o = obj(s);
  if (!o) return null;
  if ("slot" in o && !("curb" in o)) return o.slot === 0 || o.slot === 1 || o.slot === 2 ? { slot: o.slot } : null;
  if ("curb" in o && !("slot" in o)) return typeof o.curb === "string" && CURB_ID.test(o.curb) ? { curb: o.curb } : null;
  return null;
}

export function parsePlace(e: RawEvent): PlaceEv | null {
  if (e.type !== EV.place || !head(e)) return null;
  const o = obj(e.content);
  if (!o || !v1(o) || !str(o.van) || !int(o.day, 0, 99) || !int(o.x, 0, 7) || !int(o.y, 0, 7)) return null;
  const src = parseSrc(o.src);
  if (!src) return null;
  return { k: "place", id: e.event_id, sender: e.sender, ts: e.ts, van: o.van, day: o.day, src, x: o.x, y: o.y };
}

export function parseCells(c: unknown): [number, number][] | null {
  if (!Array.isArray(c) || c.length < 1 || c.length > 4) return null;
  const out: [number, number][] = [];
  for (const p of c) {
    if (!Array.isArray(p) || p.length !== 2 || !int(p[0], 0, 7) || !int(p[1], 0, 7)) return null;
    if (out.some(([x, y]) => x === p[0] && y === p[1])) return null;
    out.push([p[0], p[1]]);
  }
  return out;
}

export function parseNote(e: RawEvent): NoteEv | null {
  if (e.type !== EV.note || !head(e)) return null;
  const o = obj(e.content);
  if (!o || !v1(o) || !str(o.van)) return null;
  const cells = parseCells(o.cells);
  if (!cells) return null;
  let preset: NotePreset | undefined;
  if (o.preset !== undefined) {
    if (!NOTE_PRESETS.includes(o.preset as NotePreset)) return null;
    preset = o.preset as NotePreset;
  }
  let text: string | undefined;
  if (o.text !== undefined) {
    const t = cleanText(o.text);
    if (!t) return null;
    text = t;
  }
  if (!preset && !text) return null;
  if (o.want !== undefined && !isKind(o.want)) return null;
  return {
    k: "note", id: e.event_id, sender: e.sender, ts: e.ts, van: o.van, cells,
    ...(preset ? { preset } : {}), ...(text ? { text } : {}), ...(o.want !== undefined ? { want: o.want as NoteEv["want"] } : {}),
  };
}

export function parseFerdl(e: RawEvent): FerdlEv | null {
  if (e.type !== EV.ferdl || !head(e)) return null;
  const o = obj(e.content);
  if (!o || !v1(o) || !str(o.van) || !int(o.day, 0, 99) || !int(o.x, 0, 7) || !int(o.y, 0, 7)) return null;
  return { k: "ferdl", id: e.event_id, sender: e.sender, ts: e.ts, van: o.van, day: o.day, x: o.x, y: o.y };
}

export function parseGameEv(e: RawEvent): GameEv | null {
  if (e.type === EV.place) return parsePlace(e);
  if (e.type === EV.note) return parseNote(e);
  if (e.type === EV.ferdl) return parseFerdl(e);
  return null;
}

export function parseMover(content: unknown): Mover | null {
  const o = obj(content);
  if (!o || !v1(o)) return null;
  if (!int(o.color, 0, 5) || !int(o.garage, 0, 999_999) || !int(o.vans, 0, 9999) || !Number.isFinite(o.ts) || (o.ts as number) < 0) return null;
  if (!Array.isArray(o.medals) || o.medals.length > 32) return null;
  const medals = [...new Set(o.medals.filter((m): m is string => (MEDAL_IDS as readonly unknown[]).includes(m)))];
  return { color: o.color, medals, garage: o.garage, vans: o.vans, ts: o.ts as number };
}

// ---------------------------------------------------------------- outgoing content

export const vanContent = (v: Omit<VanEv, "id" | "sender" | "ts">) =>
  ({ v: 1, gen: v.gen, seed: v.seed, off: v.off, days: v.days, crew: v.crew, adj: v.adj });
export const placeContent = (p: Pick<PlaceEv, "van" | "day" | "src" | "x" | "y">) =>
  ({ v: 1, van: p.van, day: p.day, src: p.src, x: p.x, y: p.y });
export const ferdlContent = (f: Pick<FerdlEv, "van" | "day" | "x" | "y">) => ({ v: 1, van: f.van, day: f.day, x: f.x, y: f.y });
export const noteContent = (n: Pick<NoteEv, "van" | "cells" | "preset" | "text" | "want">) => ({
  v: 1, van: n.van, cells: n.cells,
  ...(n.preset ? { preset: n.preset } : {}), ...(n.text ? { text: n.text } : {}), ...(n.want ? { want: n.want } : {}),
});
export const moverContent = (m: Mover) => ({ v: 1, color: m.color, medals: m.medals, garage: m.garage, vans: m.vans, ts: m.ts });
