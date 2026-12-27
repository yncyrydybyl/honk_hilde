/**
 * Trays: each mover gets 3 moving boxes per day from deal(seed, day, mxid, crew). Hands hold no
 * state: anyone can compute anyone's tray, so the replay can check every slot.
 */
import { BOX_KINDS } from "./pieces";
import { rngOf } from "./rng";
import type { BoxKind } from "./types";

export const TRAY = 3;

/**
 * Integer weights per box kind for a crew of `crew`. Bigger crews get more small boxes, so a
 * busy van does not jam within one day.
 */
export function boxWeights(crew: number): Record<BoxKind, number> {
  const c = Math.min(8, Math.max(1, Math.floor(crew)));
  const w = {} as Record<BoxKind, number>;
  for (const k of BOX_KINDS) {
    if (k === "b1") w[k] = 8 + 2 * c;
    else if (k === "b2h" || k === "b2v") w[k] = 10 + 2 * c;
    else if (k === "b3h" || k === "b3v") w[k] = 10;
    else if (k === "b4") w[k] = 8;
    else if (k.startsWith("bl3")) w[k] = 5;
    else if (k.startsWith("bl4")) w[k] = 2;
    else if (k.startsWith("bt4")) w[k] = 2;
    else w[k] = 1; // S/Z
  }
  return w;
}

const cache = new Map<number, { kinds: BoxKind[]; weights: number[] }>();
function table(crew: number) {
  const c = Math.min(8, Math.max(1, Math.floor(crew)));
  let t = cache.get(c);
  if (!t) {
    const w = boxWeights(c);
    t = { kinds: [...BOX_KINDS], weights: BOX_KINDS.map((k) => w[k]) };
    cache.set(c, t);
  }
  return t;
}

/** Today's 3 moving boxes for `mxid`. Stable per (seed, day, mxid, crew). */
export function deal(seed: number, day: number, mxid: string, crew: number): [BoxKind, BoxKind, BoxKind] {
  const r = rngOf("deal", seed, day, mxid);
  const t = table(crew);
  return [t.kinds[r.weighted(t.weights)]!, t.kinds[r.weighted(t.weights)]!, t.kinds[r.weighted(t.weights)]!];
}
