/**
 * Greedy bot crews for the balance tests: each attending mover places everything they may place
 * today (tray first or curb first, whatever scores best), calls Ferdl when jammed, and pins no notes.
 * The bots play through the real event model (place/ferdl events through applyEvent).
 */
import { TRAY } from "./deal";
import { curbPerDay } from "./list";
import { PIECES } from "./pieces";
import { applyEvent, newVan, placeable, jammed, rollTo } from "./replay";
import { Rng, hash32 } from "./rng";
import { H, W, type GameEv, type Mxid, type PieceKind, type Src, type VanEv, type VanState } from "./types";
import { dayStart, idx, neighbours } from "./van";

/** bot heuristic weights (mutable for the balance tools) */
export const BOT = { progress: 3 };

export interface Candidate {
  src: Src;
  kind: PieceKind;
  x: number;
  y: number;
  score: number;
}

const NB: number[][] = [];
const WL: number[] = [];
for (let i = 0; i < W * H; i++) {
  const { n, walls } = neighbours(i);
  NB.push(n);
  WL.push(walls);
}
const ROWS = Array.from({ length: H }, (_, r) => Array.from({ length: W }, (_, k) => idx(k, r)));
const COLS = Array.from({ length: W }, (_, c) => Array.from({ length: H }, (_, k) => idx(c, k)));
const mark = new Uint8Array(W * H);
const seenLine = new Uint8Array(W + H);

/** Heuristic value of placing `kind` at (x, y); null if it does not fit. */
export function evalMove(st: VanState, kind: PieceKind, x: number, y: number, listItem: boolean): number | null {
  const d = PIECES[kind];
  if (x < 0 || y < 0 || x + d.w > W || y + d.h > H) return null;
  const g = st.grid;
  const cat = st.cat.mode === "van" ? st.cat.at : -1;
  const cells: number[] = [];
  for (const [dx, dy] of d.cells) {
    const i = (y + dy) * W + x + dx;
    if (g[i] !== 0 || i === cat) return null;
    cells.push(i);
  }
  for (const i of cells) mark[i] = 1;
  // lines it would close, nearly full lines it builds on, and list items closed lines would pack
  let lines = 0;
  let progress = 0;
  let packedHere: number[] | null = null;
  seenLine.fill(0);
  for (const ci of cells) {
    for (let side = 0; side < 2; side++) {
      const li = side === 0 ? Math.floor(ci / W) : H + (ci % W);
      if (seenLine[li]) continue;
      seenLine[li] = 1;
      const line = side === 0 ? ROWS[li]! : COLS[li - H]!;
      let f = 0;
      let hasCat = false;
      for (const i of line) {
        if (g[i] !== 0 || mark[i] === 1) f++;
        if (i === cat) hasCat = true;
      }
      if (f < line.length) {
        if (!hasCat) progress += (f * f) / 8;
        continue;
      }
      lines++;
      for (const i of line) {
        const p = st.pieces[g[i]!];
        if (p && p.list >= 0 && !st.packed[p.list]) {
          packedHere ??= [];
          if (!packedHere.includes(p.list)) packedHere.push(p.list);
        }
      }
    }
  }
  const packs = ((packedHere as number[] | null)?.length ?? 0) + (listItem && lines ? 1 : 0);
  // snug: edges touching walls or filled cells; holes: empty neighbours that would be fully enclosed
  let snug = 0;
  let holes = 0;
  for (const i of cells) {
    snug += WL[i]!;
    for (const j of NB[i]!) {
      if (mark[j]) continue;
      if (g[j] !== 0) snug++;
      else if (j !== cat) {
        let enclosed = true;
        for (const q of NB[j]!) if (g[q] === 0 && mark[q] === 0 && q !== cat) { enclosed = false; break; }
        if (enclosed) holes++;
      }
    }
  }
  let lure = 0;
  if (kind === "basket" && cat >= 0) for (const i of cells) if (NB[cat]!.includes(i)) lure = 1;
  for (const i of cells) mark[i] = 0;
  return lines * 40 + packs * 60 + lure * 80 + snug * 2 - holes * 6 + cells.length + progress * BOT.progress;
}

/** The best placement for `m` right now, or null. */
export function bestMove(st: VanState, m: Mxid): Candidate | null {
  let best: Candidate | null = null;
  const seen = new Set<string>();
  for (const { src, kind } of placeable(st, m)) {
    const isCurb = "curb" in src;
    const item = isCurb ? st.curb.find((c) => c.id === src.curb) : undefined;
    const key = `${isCurb ? "c" : "t"}${kind}${item && item.list >= 0 ? "L" : ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const d = PIECES[kind];
    // list items on the Curb are worth placing: bonus so curb allowance goes to Hilde's things
    const bonus = item ? (item.list >= 0 ? 25 : 5) : 0;
    for (let y = 0; y + d.h <= H; y++)
      for (let x = 0; x + d.w <= W; x++) {
        const s = evalMove(st, kind, x, y, !!item && item.list >= 0);
        if (s === null) continue;
        const score = s + bonus;
        if (!best || score > best.score) best = { src, kind, x, y, score };
      }
  }
  return best;
}

export interface BotRun {
  st: VanState;
  events: GameEv[];
  /** day the list was finished, or -1 */
  finishedDay: number;
  /** longest run of consecutive days where somebody attended but nobody could place anything */
  stuckRun: number;
}

export interface BotOptions {
  crew: number;
  days: number;
  seed: number;
  /** chance a mover plays on a given day */
  attendance: number;
  /** the van's list adjustment */
  adj?: number;
  gen?: number;
}

export const botMxid = (i: number) => `@bot${i}:honk.test`;

/** Play a whole van with a greedy bot crew. */
export function runBots(o: BotOptions): BotRun {
  const t0 = 1_767_225_600_000 + 9 * 3600_000;
  const van: VanEv = { id: `$van-${o.seed}`, sender: botMxid(0), ts: t0, gen: o.gen ?? 1, seed: o.seed >>> 0, off: 0, days: o.days, crew: o.crew, adj: o.adj ?? 0 };
  const { st } = newVan(van);
  const r = new Rng(hash32("bots", o.seed, o.crew));
  const events: GameEv[] = [];
  let seq = 0;
  let stuck = 0;
  let stuckRun = 0;
  const send = (e: Omit<GameEv, "id" | "ts" | "van">, day: number): GameEv => {
    seq++;
    const ev = { ...e, id: `$e${String(seq).padStart(6, "0")}`, ts: dayStart(van, day) + 8 * 3600_000 + seq * 1000, van: van.id } as GameEv;
    events.push(ev);
    applyEvent(st, ev);
    return ev;
  };
  for (let day = 0; day < o.days && !st.ended; day++) {
    rollTo(st, day);
    let attended = 0;
    let placed = 0;
    for (let i = 0; i < o.crew && !st.ended; i++) {
      if (r.next() >= o.attendance) continue;
      attended++;
      const m = botMxid(i);
      for (let k = 0; k < TRAY + curbPerDay(o.crew) + 2 && !st.ended; k++) {
        const c = bestMove(st, m);
        if (c) {
          send({ k: "place", sender: m, day, src: c.src, x: c.x, y: c.y } as Omit<GameEv, "id" | "ts" | "van">, day);
          placed++;
          continue;
        }
        if (!st.used[m]?.ferdl && jammed(st, m)) {
          // Ferdl carries out the biggest unstrapped moving box
          const box = Object.values(st.pieces).filter((p) => PIECES[p.kind].box && !p.strapped)
            .sort((a, b) => b.cells.length - a.cells.length || a.uid - b.uid)[0];
          if (box) {
            const [x, y] = [box.cells[0]! % W, Math.floor(box.cells[0]! / W)];
            send({ k: "ferdl", sender: m, day, x, y } as Omit<GameEv, "id" | "ts" | "van">, day);
            continue;
          }
        }
        break;
      }
    }
    if (attended > 0 && placed === 0) stuckRun = Math.max(stuckRun, ++stuck);
    else if (placed > 0) stuck = 0;
  }
  return { st, events, finishedDay: st.ended?.kind === "honk" ? st.ended.day : -1, stuckRun };
}
