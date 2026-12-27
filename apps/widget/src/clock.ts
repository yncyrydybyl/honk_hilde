/**
 * The widget's "now". The sim never reads a clock; the widget does, to show "today", to stamp
 * pending events and LocalRoom events, and to roll the display over to the current day.
 *
 * Dev only: `&clock=+48h` (also `-30m`, `+2d`, `+90s`) shifts "now" in local mode, so two tabs can
 * play through rollovers and the end of a van without waiting days. In Matrix mode the shift is
 * ignored: origin_server_ts comes from the homeserver and a shifted display would only confuse.
 */
let shift = 0;

/** Parse a shift like "+48h", "-2d", "+90m", "15s" into milliseconds (null if malformed). */
export function parseShift(s: string | null | undefined): number | null {
  const m = /^([+-]?)(\d{1,5})(ms|s|m|h|d)$/.exec((s ?? "").trim());
  if (!m) return null;
  const unit = { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[m[3] as "ms" | "s" | "m" | "h" | "d"];
  return (m[1] === "-" ? -1 : 1) * Number(m[2]) * unit;
}

export function initClock(q: URLSearchParams, local: boolean) {
  shift = local ? parseShift(q.get("clock")) ?? 0 : 0;
}

export const setShift = (ms: number) => { shift = ms; };
export const getShift = () => shift;
export const now = () => Date.now() + shift;

/** The player's UTC offset in minutes (local = utc + off), as stored in a van event. */
export const utcOffset = (at = now()) => -new Date(at).getTimezoneOffset();
