/**
 * Medals and progress for the Marcade app: custom fromWidget actions, not room events.
 *
 *   io.marcade.medal    {id, name, icon}
 *   io.marcade.progress {stars, level}
 *
 * Other hosts (Element Web, the browser) do not know the actions; their refusal is swallowed and
 * nothing changes for the game. Each medal is reported at most once per session.
 */
import { medalDef, type MedalId } from "@honkhilde/sim";
import { getLang } from "../i18n";
import type { Room } from "./room";

const sent = new Set<string>();
let lastProgress = "";

/** The localised medal name (the sim keeps both languages next to the id). */
export const medalName = (id: MedalId) => { const m = medalDef(id); return getLang() === "de" ? m.de : m.en; };

/** Tell a Marcade host about a medal (once per session; the host ignores repeats anyway). */
export function reportMedal(room: Pick<Room, "marcade">, id: MedalId): boolean {
  if (sent.has(id) || !room.marcade) return false;
  sent.add(id);
  const icon = medalDef(id).icon;
  void room.marcade("io.marcade.medal", { id, name: medalName(id), icon }).catch(() => undefined);
  return true;
}

/** Tell a Marcade host today's stars (0..3) and the level (honked vans + 1). Skips repeats of the same values. */
export function reportProgress(room: Pick<Room, "marcade">, stars: number, level: number): boolean {
  if (!room.marcade) return false;
  const s = Math.max(0, Math.min(3, Math.floor(stars)));
  const l = Math.max(1, Math.floor(level));
  const key = `${s}/${l}`;
  if (key === lastProgress) return false;
  lastProgress = key;
  void room.marcade("io.marcade.progress", { stars: s, level: l }).catch(() => undefined);
  return true;
}

/** Tests only: forget what was reported this session. */
export function resetReported() { sent.clear(); lastProgress = ""; }
