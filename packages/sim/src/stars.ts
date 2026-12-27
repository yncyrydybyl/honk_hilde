/** Daily stars (reported as io.marcade.progress.stars, 0..3) and the progress level. */
import { packedCount } from "./replay";
import type { Mxid, VanState } from "./types";

/** Daily stars (0..3) for `me` on van day `day` (default: the van's current day). */
export const dailyStars = (st: VanState, me: Mxid, day = st.day): number => Math.max(0, Math.min(3, st.players[me]?.stars[day] ?? 0));

/** Daily Van stars: 1 = half the list packed, 2 = the full list, 3 = the full list with Pfeffer packed in her basket. */
export function dailyVanStars(st: VanState): number {
  if (st.ended?.kind === "honk") return Object.values(st.players).some((p) => p.dashboard > 0) ? 3 : 2;
  return packedCount(st) * 2 >= st.list.length ? 1 : 0;
}

/** Marcade progress level: vans this player helped honk off + 1. */
export const levelOf = (honked: number) => Math.max(1, Math.floor(honked) + 1);
