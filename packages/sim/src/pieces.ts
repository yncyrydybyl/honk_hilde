/**
 * Piece shapes. Pieces never rotate: every orientation is its own kind. A shape is a list of
 * [dx, dy] offsets from the piece's top-left anchor (the minimum x and y of the shape are 0).
 */
import type { BoxKind, FurnKind, PieceKind } from "./types";

export interface PieceDef {
  kind: PieceKind;
  /** moving box (personal tray) or one of Hilde's furniture items (list, Curb) */
  box: boolean;
  cells: readonly (readonly [number, number])[];
  w: number;
  h: number;
}

const parse = (rows: string[]): [number, number][] => {
  const out: [number, number][] = [];
  rows.forEach((r, y) => [...r].forEach((ch, x) => ch === "#" && out.push([x, y])));
  return out;
};

const SHAPES: Record<PieceKind, string[]> = {
  // moving boxes
  b1: ["#"],
  b2h: ["##"],
  b2v: ["#", "#"],
  b3h: ["###"],
  b3v: ["#", "#", "#"],
  b4: ["##", "##"],
  bl3a: ["#.", "##"],
  bl3b: [".#", "##"],
  bl3c: ["##", "#."],
  bl3d: ["##", ".#"],
  bl4a: ["#.", "#.", "##"],
  bl4b: [".#", ".#", "##"],
  bl4c: ["##", "#.", "#."],
  bl4d: ["##", ".#", ".#"],
  bl4e: ["###", "#.."],
  bl4f: ["###", "..#"],
  bl4g: ["#..", "###"],
  bl4h: ["..#", "###"],
  bt4a: ["###", ".#."],
  bt4b: [".#.", "###"],
  bt4c: ["#.", "##", "#."],
  bt4d: [".#", "##", ".#"],
  bs4a: [".##", "##."],
  bs4b: ["##.", ".##"],
  bs4c: ["#.", "##", ".#"],
  bs4d: [".#", "##", "#."],
  // Hilde's furniture
  clock: ["#", "#", "#", "#"],
  basket: ["##"],
  sofa_l: ["#..", "###"],
  sofa_r: ["..#", "###"],
  wardrobe: ["##", "##"],
  teapot: ["#"],
  lamp: ["#", "#", "#"],
  table: ["###"],
  chair: ["##", "#."],
  tv: ["##"],
  plant: ["#", "#"],
  shelf: ["####"],
  sewing: ["#"],
  piano: ["###", "###"],
  aquarium: ["###"],
  bicycle: ["###", ".#."],
};

export const BOX_KINDS: readonly BoxKind[] = [
  "b1", "b2h", "b2v", "b3h", "b3v", "b4",
  "bl3a", "bl3b", "bl3c", "bl3d",
  "bl4a", "bl4b", "bl4c", "bl4d", "bl4e", "bl4f", "bl4g", "bl4h",
  "bt4a", "bt4b", "bt4c", "bt4d",
  "bs4a", "bs4b", "bs4c", "bs4d",
];

export const FURN_KINDS: readonly FurnKind[] = [
  "clock", "basket", "sofa_l", "sofa_r", "wardrobe", "teapot", "lamp", "table", "chair", "tv", "plant", "shelf", "sewing",
  "piano", "aquarium", "bicycle",
];

export const PIECES: Record<PieceKind, PieceDef> = Object.fromEntries(
  (Object.keys(SHAPES) as PieceKind[]).map((kind) => {
    const cells = parse(SHAPES[kind]);
    const w = Math.max(...cells.map((c) => c[0])) + 1;
    const h = Math.max(...cells.map((c) => c[1])) + 1;
    return [kind, { kind, box: (BOX_KINDS as readonly string[]).includes(kind), cells, w, h }];
  }),
) as unknown as Record<PieceKind, PieceDef>;

export const isKind = (k: unknown): k is PieceKind => typeof k === "string" && Object.prototype.hasOwnProperty.call(PIECES, k);
export const isBox = (k: PieceKind) => PIECES[k].box;
export const sizeOf = (k: PieceKind) => PIECES[k].cells.length;

/** Furniture that can be on Hilde's list in a van of generation `gen` (clock and basket are always on it, so they are not in the pool). */
export function furniturePool(gen: number): FurnKind[] {
  const pool: FurnKind[] = ["sofa_l", "sofa_r", "wardrobe", "teapot", "lamp", "table", "chair", "tv", "plant", "shelf", "sewing"];
  const g = Math.max(1, gen);
  if (g >= 2) pool.push("piano");
  if (g >= 3) pool.push("aquarium");
  if (g >= 4) pool.push("bicycle");
  return pool;
}

/** Who moves in van generation `gen`: Hilde, Gerda, Kurt, Mia, then "Hilde again" forever after. */
export type MoverId = "hilde" | "gerda" | "kurt" | "mia" | "hilde2";
export function moverOf(gen: number): MoverId {
  if (gen <= 1) return "hilde";
  const i = (gen - 1) % 4;
  if (i === 0) return "hilde2";
  return (["hilde", "gerda", "kurt", "mia"] as const)[i]!;
}
