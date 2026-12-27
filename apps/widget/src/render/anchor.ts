/** Piece anchors for the renderer (pure, no Pixi: unit-tested in test/anchor.test.ts). */
import { PIECES, type PieceKind } from "@honkhilde/sim";

/** The anchor (top-left of the full shape) of a piece given the cells it still has. */
export function anchorOf(kind: PieceKind, cells: number[]): [number, number] | null {
  const d = PIECES[kind];
  const set = new Set(cells);
  for (let ay = -d.h; ay < 8; ay++) for (let ax = -d.w; ax < 8; ax++) {
    let ok = true;
    for (const i of cells) {
      const rx = (i % 8) - ax, ry = Math.floor(i / 8) - ay;
      if (!d.cells.some(([x, y]) => x === rx && y === ry)) { ok = false; break; }
    }
    if (ok && set.size) return [ax, ay];
  }
  return null;
}

/** Does a cached anchor still explain these cells (same kind, every cell inside the shape)? */
export function anchorFits(a: { kind: PieceKind; at: [number, number] }, kind: PieceKind, cells: number[]): boolean {
  if (a.kind !== kind || !cells.length) return false;
  const d = PIECES[kind];
  return cells.every((i) => {
    const rx = (i % 8) - a.at[0], ry = Math.floor(i / 8) - a.at[1];
    return d.cells.some(([x, y]) => x === rx && y === ry);
  });
}
