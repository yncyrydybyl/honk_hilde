import {
  DAY_MS, dayStart, newVan, type GameEv, type NoteEv, type Piece, type PieceKind, type Src, type VanEv, type VanState,
} from "../src";

/** Monday 2026-01-05 09:00 UTC */
export const T0 = Date.UTC(2026, 0, 5, 9);
export const A = "@anna:honk.test";
export const B = "@ben:honk.test";
export const C = "@cleo:honk.test";

export function mkVan(o: Partial<VanEv> = {}): VanEv {
  return { id: "$van1", sender: A, ts: T0, gen: 1, seed: 42, off: 0, days: 7, crew: 2, adj: 0, ...o };
}

let n = 0;
/** ts inside van day `day` (09:00 local + offset ms) */
export const tsOn = (van: VanEv, day: number, ms = 0) => dayStart(van, day) + 9 * 3600_000 + ms;

export function place(van: VanEv, sender: string, day: number, src: Src, x: number, y: number, o: { id?: string; ts?: number } = {}): GameEv {
  n++;
  return { k: "place", id: o.id ?? `$p${String(n).padStart(5, "0")}`, sender, ts: o.ts ?? tsOn(van, day, n), van: van.id, day, src, x, y };
}

export function ferdl(van: VanEv, sender: string, day: number, x: number, y: number, o: { id?: string; ts?: number } = {}): GameEv {
  n++;
  return { k: "ferdl", id: o.id ?? `$f${String(n).padStart(5, "0")}`, sender, ts: o.ts ?? tsOn(van, day, n), van: van.id, day, x, y };
}

export function note(van: VanEv, sender: string, day: number, cells: [number, number][], extra: Partial<NoteEv> = {}): GameEv {
  n++;
  return { k: "note", id: `$n${String(n).padStart(5, "0")}`, sender, ts: tsOn(van, day, n), van: van.id, cells, preset: "sofa_here", ...extra };
}

/** A fresh van state with the cat parked on the roof (out of the way) and an empty Curb. */
export function blank(o: Partial<VanEv> = {}): VanState {
  const { st } = newVan(mkVan(o));
  st.cat = { mode: "roof", at: -1, basket: -1, lured: 0, escapes: 0 };
  st.curb = [];
  return st;
}

/** Put a piece straight into the grid (test setup only). */
export function put(st: VanState, cells: number[], o: { kind?: PieceKind; by?: string; list?: number } = {}): Piece {
  const p: Piece = { uid: st.nextUid++, kind: o.kind ?? "b1", by: o.by ?? C, cells: cells.slice(), list: o.list ?? -1, strapped: false, day: st.day, ev: "" };
  st.pieces[p.uid] = p;
  for (const i of cells) st.grid[i] = p.uid;
  return p;
}

export function curb(st: VanState, id: string, kind: PieceKind, list = -1, from?: string) {
  st.curb.push({ id, kind, list, seq: st.curbSeq++, ...(from ? { from } : {}) });
}

export const row = (y: number, xs = [0, 1, 2, 3, 4, 5, 6, 7]) => xs.map((x) => y * 8 + x);
export const col = (x: number, ys = [0, 1, 2, 3, 4, 5, 6, 7]) => ys.map((y) => y * 8 + x);
export { DAY_MS };
