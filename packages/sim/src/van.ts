/** Grid operations on the 8x8 van: fit, place, strap. */
import { PIECES } from "./pieces";
import { CELLS, DAY_MS, H, W, type PieceKind, type VanEv, type VanState } from "./types";

export const idx = (x: number, y: number) => y * W + x;
export const xy = (i: number): [number, number] => [i % W, Math.floor(i / W)];

/** Cells a piece of `kind` would cover with its top-left anchor at (x, y), or null if any is outside the van. */
export function cellsAt(kind: PieceKind, x: number, y: number): number[] | null {
  const d = PIECES[kind];
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x + d.w > W || y + d.h > H) return null;
  return d.cells.map(([dx, dy]) => idx(x + dx, y + dy));
}

/** The cell Pfeffer blocks right now (-1 if she is not sitting on a cell). */
export const catCell = (st: VanState) => (st.cat.mode === "van" ? st.cat.at : -1);

export const isFree = (st: VanState, i: number) => st.grid[i] === 0 && i !== catCell(st);

export function fits(st: VanState, kind: PieceKind, x: number, y: number): boolean {
  const cells = cellsAt(kind, x, y);
  return !!cells && cells.every((i) => isFree(st, i));
}

/** Every anchor where `kind` fits. */
export function fitsWhere(st: VanState, kind: PieceKind): [number, number][] {
  const out: [number, number][] = [];
  const d = PIECES[kind];
  for (let y = 0; y + d.h <= H; y++) for (let x = 0; x + d.w <= W; x++) if (fits(st, kind, x, y)) out.push([x, y]);
  return out;
}

export function fitsAnywhere(st: VanState, kind: PieceKind): boolean {
  const d = PIECES[kind];
  for (let y = 0; y + d.h <= H; y++) for (let x = 0; x + d.w <= W; x++) if (fits(st, kind, x, y)) return true;
  return false;
}

/** Cells of each line: rows r0..r7, then columns c0..c7. */
export const LINES: { name: string; cells: number[] }[] = [
  ...Array.from({ length: H }, (_, y) => ({ name: `r${y}`, cells: Array.from({ length: W }, (_, x) => idx(x, y)) })),
  ...Array.from({ length: W }, (_, x) => ({ name: `c${x}`, cells: Array.from({ length: H }, (_, y) => idx(x, y)) })),
];

/** Lines whose every cell is filled (the cat cell is never filled, so her row and column never count). */
export function fullLines(grid: readonly number[]): { name: string; cells: number[] }[] {
  return LINES.filter((l) => l.cells.every((i) => grid[i] !== 0));
}

/** Lines that would be full if `cells` were filled too (for the drag preview). */
export function linesIf(st: VanState, cells: readonly number[]): string[] {
  const g = st.grid.slice();
  for (const i of cells) g[i] = -1;
  return fullLines(g).map((l) => l.name);
}

export const emptyCells = (st: VanState): number[] => {
  const out: number[] = [];
  for (let i = 0; i < CELLS; i++) if (isFree(st, i)) out.push(i);
  return out;
};

/** Orthogonal neighbours of a cell (only those inside the van) and how many walls it touches. */
export function neighbours(i: number): { n: number[]; walls: number } {
  const [x, y] = xy(i);
  const n: number[] = [];
  let walls = 0;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const nx = x + dx, ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) walls++;
    else n.push(idx(nx, ny));
  }
  return { n, walls };
}

/** Local day number of a timestamp for a starter with UTC offset `off` (minutes). */
export const absDay = (ts: number, off: number) => Math.floor((ts + off * 60_000) / DAY_MS);

/** Day index inside a van: 0 on the day the van event was sent (in the starter's local time). */
export const dayOf = (van: Pick<VanEv, "ts" | "off">, ts: number) => absDay(ts, van.off) - absDay(van.ts, van.off);

/** The timestamp at which van day `d` starts (local midnight of the starter). */
export const dayStart = (van: Pick<VanEv, "ts" | "off">, d: number) => (absDay(van.ts, van.off) + d) * DAY_MS - van.off * 60_000;

/**
 * Van length for a van started at `ts` by someone at UTC offset `off`: days until the next Sunday
 * (inclusive, so the start day counts and Sunday is the last play day), plus 7 if that is fewer than 4.
 * Gives 4..10.
 */
export function vanDays(ts: number, off: number): number {
  // absDay 0 (1970-01-01) was a Thursday (weekday 4, Sunday = 0)
  const weekday = (((absDay(ts, off) + 4) % 7) + 7) % 7;
  const d = ((7 - weekday) % 7) + 1;
  return d < 4 ? d + 7 : d;
}
