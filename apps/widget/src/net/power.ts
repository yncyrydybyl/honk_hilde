/**
 * m.room.power_levels (read only by default): may this user send a given state event? Lets the
 * store pick state or the timeline fallback for io.honkhilde.mover up front, instead of a 403 on
 * the first save of every session.
 */
export type PowerLevels = Record<string, unknown>;

const int = (x: unknown, d: number) => (typeof x === "number" && Number.isFinite(x) ? x : d);
const rec = (x: unknown) => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});

export function userLevel(pl: PowerLevels, uid: string): number {
  return int(rec(pl.users)[uid], int(pl.users_default, 0));
}

/** Level needed to send a state event of `type` (spec default for state_default is 50). */
export function stateLevel(pl: PowerLevels, type: string): number {
  return int(rec(pl.events)[type], int(pl.state_default, 50));
}

/** null = unknown (no power levels read): try and see. */
export function canSendState(pl: PowerLevels | null, uid: string, type: string): boolean | null {
  if (!pl) return null;
  return userLevel(pl, uid) >= stateLevel(pl, type);
}

/** New power levels content that lets every member (level 0) save `type` as state, or null when they already may. */
export function openStateFor(pl: PowerLevels, type: string): PowerLevels | null {
  if (stateLevel(pl, type) <= int(pl.users_default, 0)) return null;
  return { ...pl, events: { ...rec(pl.events), [type]: 0 } };
}
