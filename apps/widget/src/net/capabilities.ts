/**
 * The final capability list (GAME.md §6.2, documented in apps/widget/CAPABILITIES.md; a unit test
 * keeps both in sync). Requested synchronously at module load, before api.start(): Element sends
 * its single capabilities request on iframe load. Every change means a new consent dialog for
 * returning players, so this list changes only with a reason.
 */
import { EV } from "@honkhilde/sim";

export const POWER = "m.room.power_levels";
export const MEMBER = "m.room.member";
/** read for room v12+: its sender and additional_creators outrank power_levels.users */
export const CREATE = "m.room.create";
/** Element's room widget layout (containers top/right/center; "center" = maximised). */
export const LAYOUT = "io.element.widgets.layout";

export const REQUIRES_CLIENT = "io.element.requires_client";
const P = "org.matrix.msc2762";

export const sendState = (type: string, key?: string) => `${P}.send.state_event:${type}${key !== undefined ? `#${key}` : ""}`;
export const recvState = (type: string, key?: string) => `${P}.receive.state_event:${type}${key !== undefined ? `#${key}` : ""}`;
export const sendEvent = (type: string) => `${P}.send.event:${type}`;
export const recvEvent = (type: string) => `${P}.receive.event:${type}`;

/** Timeline event types the game sends and reads (io.honkhilde.daily is a stretch goal, requested later). */
export const TIMELINE = [EV.van, EV.place, EV.note, EV.ferdl, EV.mover, EV.hello, EV.digest] as const;

/** Element's layout event only means something in Element Web/Desktop (or an unknown client). */
export const layoutCapable = (clientId: string) => clientId === "" || clientId === "io.element.web";

/** Every capability requested at start, for the given MSC2873 client id. */
export function capabilitiesFor(clientId: string): string[] {
  const caps = [
    REQUIRES_CLIENT,
    sendState(EV.mover),
    recvState(EV.mover),
    recvState(MEMBER),
    recvState(POWER, ""),
    recvState(CREATE, ""),
  ];
  for (const t of TIMELINE) caps.push(sendEvent(t), recvEvent(t));
  if (layoutCapable(clientId)) caps.push(sendState(LAYOUT, ""), recvState(LAYOUT, ""));
  return caps;
}

/** Requested later (MSC2974), only when an admin presses "Let everyone save". */
export const POWER_SEND = sendState(POWER, "");

/** Never requested: the game neither reads the chat nor touches encrypted payloads. */
export const NEVER = ["m.room.message", "m.room.encrypted"];
