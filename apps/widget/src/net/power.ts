/**
 * m.room.power_levels and m.room.create (read only by default): may this user send a given state event? Lets the
 * store pick state or the timeline fallback for io.honkhilde.mover up front, instead of a 403 on
 * the first save of every session.
 */
export type PowerLevels = Record<string, unknown>;

const int = (x: unknown, d: number) => (typeof x === "number" && Number.isFinite(x) ? x : d);
const rec = (x: unknown) => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});

/**
 * Room versions with privileged creators (12 and later, MSC4289; also the "hydra" test versions):
 * the creator and `additional_creators` of m.room.create outrank everyone and are not listed in
 * power_levels.users.
 */
export function hasPrivilegedCreators(roomVersion: unknown): boolean {
  const v = typeof roomVersion === "string" ? roomVersion : "1"; // missing room_version = "1"
  if (/^\d+$/.test(v)) return Number(v) >= 12;
  return /hydra|msc4289/i.test(v);
}

/** The users with creator power in a room, from its m.room.create event ([] before room version 12). */
export function creatorsOf(create: { sender: string; content: Record<string, unknown> }): string[] {
  if (!hasPrivilegedCreators(create.content.room_version)) return [];
  const extra = Array.isArray(create.content.additional_creators) ? create.content.additional_creators : [];
  return [...new Set([create.sender, ...extra.filter((u): u is string => typeof u === "string")])];
}

const NONE: ReadonlySet<string> = new Set();

/** A user's power level; room v12+ creators (`creators`) rank above every number. */
export function userLevel(pl: PowerLevels, uid: string, creators: ReadonlySet<string> = NONE): number {
  if (creators.has(uid)) return Infinity;
  return int(rec(pl.users)[uid], int(pl.users_default, 0));
}

/** Level needed to send a state event of `type` (spec default for state_default is 50). */
export function stateLevel(pl: PowerLevels, type: string): number {
  return int(rec(pl.events)[type], int(pl.state_default, 50));
}

/** null = unknown (no power levels read): try and see. */
export function canSendState(pl: PowerLevels | null, uid: string, type: string, creators: ReadonlySet<string> = NONE): boolean | null {
  if (!pl) return creators.has(uid) ? true : null;
  return userLevel(pl, uid, creators) >= stateLevel(pl, type);
}

/** New power levels content that lets every member (level 0) save `type` as state, or null when they already may. */
export function openStateFor(pl: PowerLevels, type: string): PowerLevels | null {
  if (stateLevel(pl, type) <= int(pl.users_default, 0)) return null;
  return { ...pl, events: { ...rec(pl.events), [type]: 0 } };
}
