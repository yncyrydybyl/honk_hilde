/**
 * Pfeffer the cat. She blocks the cell she naps on (so its row and column can never be strapped),
 * moves to the snuggest empty cell every night, hops into a cat basket placed next to her, and
 * escapes (knocking a small box onto the Curb) when she is walled in.
 */
import { sizeOf } from "./pieces";
import { rngOf } from "./rng";
import { CELLS, type Fx, type Piece, type VanState } from "./types";
import { emptyCells, neighbours } from "./van";

/** TP for the mover whose basket Pfeffer hops into. */
export const LURE_TP = 15;

export function startCat(st: VanState): void {
  st.cat = { mode: "van", at: rngOf("cat0", st.van.seed).int(CELLS), basket: -1, lured: 0, escapes: 0 };
}

/** How snug a cell is: orthogonal neighbours that are filled or a wall. */
export function snugness(st: VanState, i: number): number {
  const { n, walls } = neighbours(i);
  return walls + n.filter((j) => st.grid[j] !== 0).length;
}

function snuggest(st: VanState, options: number[], day: number): number {
  let best = -1;
  let top: number[] = [];
  for (const i of options) {
    const s = snugness(st, i);
    if (s > best) {
      best = s;
      top = [i];
    } else if (s === best) top.push(i);
  }
  return rngOf("cat", st.van.seed, day).pick(top);
}

/** Does `p` touch the cell `at` orthogonally? */
const touches = (p: Piece, at: number) => neighbours(at).n.some((j) => p.cells.includes(j));

/** An unpacked basket in the van that the cat is not in (the newest one wins). */
function emptyBasket(st: VanState): Piece | null {
  let best: Piece | null = null;
  for (const p of Object.values(st.pieces))
    if (p.kind === "basket" && !p.strapped && p.cells.length && (!best || p.uid > best.uid)) best = p;
  return best;
}

/** She hops into basket `p`; its placer gets the TP and the Cat Whisperer credit. */
export function hopIn(st: VanState, p: Piece, fx: Fx[], reward: (by: string, n: number) => void): void {
  const from = st.cat.at;
  st.cat.mode = "basket";
  st.cat.at = -1;
  st.cat.basket = p.uid;
  st.cat.lured++;
  fx.push({ t: "lure", by: p.by, uid: p.uid, from });
  reward(p.by, LURE_TP);
}

/** After a basket is placed: if it touches the cat, she hops in at once. */
export function tryLure(st: VanState, p: Piece, fx: Fx[], reward: (by: string, n: number) => void): boolean {
  if (p.kind !== "basket" || st.cat.mode !== "van" || !touches(p, st.cat.at)) return false;
  hopIn(st, p, fx, reward);
  return true;
}

/**
 * The night before day `day`: she prefers an empty basket, otherwise she moves to the snuggest
 * empty cell. Walled in on all four sides, she escapes to a random empty cell and knocks the most
 * recently placed small (1-cell) box or item onto the Curb. With no empty cell she naps on the roof.
 * Returns the piece she knocked off, if any (the caller puts it on the Curb).
 */
export function catNight(st: VanState, day: number, fx: Fx[], reward: (by: string, n: number) => void): Piece | null {
  const c = st.cat;
  if (c.mode === "basket" || c.mode === "dashboard") return null;
  const basket = emptyBasket(st);
  if (basket) {
    hopIn(st, basket, fx, reward);
    return null;
  }
  const options = emptyCells(st); // never includes her own cell
  if (c.mode === "roof") {
    if (!options.length) return null;
    const to = snuggest(st, options, day);
    c.mode = "van";
    c.at = to;
    fx.push({ t: "catMove", from: -1, to, mode: "van" });
    return null;
  }
  const from = c.at;
  const walled = neighbours(from).n.every((j) => st.grid[j] !== 0);
  if (walled) {
    const to = options.length ? rngOf("escape", st.van.seed, day).pick(options) : -1;
    c.escapes++;
    c.mode = to < 0 ? "roof" : "van";
    c.at = to;
    fx.push({ t: "catEscape", from, to });
    let knocked: Piece | null = null;
    for (const p of Object.values(st.pieces))
      if (sizeOf(p.kind) === 1 && p.cells.length === 1 && !p.strapped && (!knocked || p.uid > knocked.uid)) knocked = p;
    return knocked;
  }
  if (!options.length) return null;
  const to = snuggest(st, options, day);
  c.at = to;
  fx.push({ t: "catMove", from, to, mode: "van" });
  return null;
}
