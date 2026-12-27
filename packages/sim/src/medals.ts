/** Medals and daily stars, derived from a replayed van (no one writes anyone else's score). */
import type { MedalId } from "./parse";
import type { Mxid, VanState } from "./types";

export interface MedalDef {
  id: MedalId;
  icon: string;
  en: string;
  de: string;
}

export const MEDALS: readonly MedalDef[] = [
  { id: "first_klonk", icon: "📦", en: "First Klonk", de: "Erster Klonk" },
  { id: "first_strap", icon: "🎗️", en: "First Strap", de: "Erster Gurt" },
  { id: "double_strap", icon: "✌️", en: "Double Strap", de: "Doppelt gegurtet" },
  { id: "tape_master", icon: "🧻", en: "Tape Master", de: "Klebebandmeister" },
  { id: "cat_whisperer", icon: "🐈", en: "Cat Whisperer", de: "Katzenflüsterer" },
  { id: "dashboard_cat", icon: "🧺", en: "Dashboard Cat", de: "Katze an Bord" },
  { id: "grandpas_clock", icon: "🕰️", en: "Grandpa's Clock", de: "Opas Standuhr" },
  { id: "curb_rescue", icon: "🛟", en: "Curb Rescue", de: "Bordstein-Retter" },
  { id: "kept_my_word", icon: "📝", en: "Kept My Word", de: "Wort gehalten" },
  { id: "ferdl_buddy", icon: "🧑‍🔧", en: "Ferdl's Buddy", de: "Ferdls Kumpel" },
  { id: "wobbly_tower", icon: "🗼", en: "Wobbly Tower", de: "Wackelturm" },
  { id: "honk_honk", icon: "🚚", en: "Honk Honk!", de: "Hup Hup!" },
  { id: "early_bird", icon: "🐦", en: "Early Bird", de: "Früher Vogel" },
  { id: "gerda_too", icon: "👵", en: "Gerda Too!", de: "Gerda auch!" },
  { id: "every_day", icon: "📅", en: "Every Single Day", de: "Jeden Tag dabei" },
  { id: "garage_500", icon: "🏁", en: "Garage Ace", de: "Garagen-Ass" },
];

export const medalDef = (id: MedalId) => MEDALS.find((m) => m.id === id)!;

export const WOBBLY_TOWER = 10;
export const EVERY_DAY = 5;
export const GARAGE_MEDAL = 500;

/**
 * Medals `me` has earned in this van. `honked` = vans this player helped honk off in this room
 * (including this one if it honked), for Gerda Too!.
 */
export function vanMedals(st: VanState, me: Mxid, honked = 0): MedalId[] {
  const p = st.players[me];
  const out: MedalId[] = [];
  if (p?.placed) out.push("first_klonk");
  if (p?.lines) out.push("first_strap");
  if ((p?.best ?? 0) >= 2) out.push("double_strap");
  if ((p?.best ?? 0) >= 3) out.push("tape_master");
  if (p?.lured) out.push("cat_whisperer");
  if (p?.dashboard) out.push("dashboard_cat");
  if (p?.clock) out.push("grandpas_clock");
  if (p?.rescues) out.push("curb_rescue");
  if (p?.kept) out.push("kept_my_word");
  if (p?.ferdl) out.push("ferdl_buddy");
  if (p?.placed && st.tower.length >= WOBBLY_TOWER) out.push("wobbly_tower");
  if (p?.placed && st.ended?.kind === "honk") {
    out.push("honk_honk");
    if (st.ended.day < st.van.days - 1) out.push("early_bird");
  }
  if (honked >= 2) out.push("gerda_too");
  if ((p?.days.length ?? 0) >= EVERY_DAY) out.push("every_day");
  return out;
}
