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
import { cellsAt, dayStart, idx, neighbours } from "./van";

/** bot heuristic weights (mutable for the balance tools) */
export const BOT = { progress: 3 };

export interface Candidate {
  src: Src;
  kind: PieceKind;
  x: number;
  y: number;
  score: number;
}

/** Heuristic value of placing `kind` at (x, y); null if it does not fit. */
export function evalMove(st: VanState, kind: PieceKind, x: number, y: number, listItem: boolean): number | null {
  const cells = cellsAt(kind, x, y);
  if (!cells) return null;
  const cat = st.cat.mode === "van" ? st.cat.at : -1;
  for (const i of cells) if (st.grid[i] !== 0 || i === cat) return null;
  const filled = (i: number) => st.grid[i] !== 0 || cells.includes(i);
  // lines it would close, and list items those lines would pack
  let lines = 0;
  let packs = 0;
  const rows = new Set(cells.map((i) => Math.floor(i / W)));
  const cols = new Set(cells.map((i) => i % W));
  const packedHere = new Set<number>();
  let progress = 0;
  const check = (line: number[]) => {
    const f = line.filter(filled).length;
    if (f < line.length) {
      // lines that are nearly full are worth building on (but not ones the cat blocks)
      if (!line.includes(cat)) progress += (f * f) / 8;
      return;
    }
    lines++;
    for (const i of line) {
      const p = st.pieces[st.grid[i]!];
      if (p && p.list >= 0 && !st.packed[p.list]) packedHere.add(p.list);
    }
  };
  for (const r of rows) check(Array.from({ length: W }, (_, k) => idx(k, r)));
  for (const c of cols) check(Array.from({ length: H }, (_, k) => idx(c, k)));
  packs = packedHere.size + (listItem && lines ? 1 : 0);
  // snug: edges touching walls or filled cells
  let snug = 0;
  let holes = 0;
  for (const i of cells) {
    const { n, walls } = neighbours(i);
    snug += walls;
    for (const j of n) {
      if (cells.includes(j)) continue;
      if (st.grid[j] !== 0) snug++;
      else if (j !== cat) {
        // an empty neighbour that would be fully enclosed afterwards is a hole only a small box can fill
        const nb = neighbours(j);
        if (nb.n.every((q) => filled(q) || q === cat)) holes++;
      }
    }
  }
  let lure = 0;
  if (kind === "basket" && cat >= 0 && cells.some((i) => neighbours(cat).n.includes(i))) lure = 1;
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
