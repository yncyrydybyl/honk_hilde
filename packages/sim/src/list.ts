/** Hilde's list: which furniture must be packed, and when it arrives on the Curb. */
import { furniturePool } from "./pieces";
import { rngOf } from "./rng";
import type { PieceKind, VanEv } from "./types";

export const LIST_MIN = 6;

/**
 * Balance levers, tuned with the bot crews (test/balance.test.ts). Mutable only for the balance
 * tools; the game never changes them at run time (every client must agree).
 */
export const BALANCE = {
  /** list length before the room adjustment, by crew size (index = crew, 1..8) */
  listByCrew: [6, 6, 9, 9, 12, 16, 19, 22, 25] as number[],
  listMax: 30,
  /** curb placements per mover per day, by crew size (index = crew, 1..8) */
  curbPerDay: [4, 4, 2, 1, 1, 1, 1, 1, 1] as number[],
};

/** List length for a crew and the room's adjustment from earlier vans. */
export const listLength = (crew: number, adj: number) =>
  Math.min(BALANCE.listMax, Math.max(LIST_MIN, (BALANCE.listByCrew[Math.min(8, Math.max(1, crew))] ?? 6) + adj));

/** Curb pieces each mover may place per day (on top of the 3 tray pieces). */
export const curbPerDay = (crew: number) => BALANCE.curbPerDay[Math.min(8, Math.max(1, crew))] ?? 2;

/**
 * The list in delivery order. The clock and the basket are always on it; the basket sits in the
 * first half (so the cat can be lured early), the rest is a seeded pick from the generation's pool
 * (cycling through a shuffled pool, so repeats only appear once every kind is used).
 */
export function makeList(van: Pick<VanEv, "seed" | "crew" | "adj" | "gen">): PieceKind[] {
  const n = listLength(van.crew, van.adj);
  const r = rngOf("list", van.seed, van.gen);
  const pool = furniturePool(van.gen);
  const rest: PieceKind[] = [];
  let bag: PieceKind[] = [];
  while (rest.length < n - 2) {
    if (!bag.length) bag = r.shuffle([...pool]);
    rest.push(bag.pop()!);
  }
  const items: PieceKind[] = r.shuffle(["clock", ...rest]);
  const basketAt = r.int(Math.ceil(n / 2));
  items.splice(basketAt, 0, "basket");
  return items;
}

/** The last day with a delivery: everything is on the Curb two days before departure. */
export const lastDeliveryDay = (days: number) => Math.max(0, days - 2);

/** How many list items arrive at the start of day `d` when `undelivered` are still due. */
export function deliveriesOn(d: number, undelivered: number, days: number): number {
  if (undelivered <= 0) return 0;
  return Math.ceil(undelivered / Math.max(1, lastDeliveryDay(days) - d + 1));
}
