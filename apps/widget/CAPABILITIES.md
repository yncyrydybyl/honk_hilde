# Honk, Hilde! widget: URL and capabilities

Widget URL (add as a custom widget, e.g. `/addwidget <url>` in Element):

```
https://<host>/?widgetId=$matrix_widget_id&userId=$matrix_user_id&roomId=$matrix_room_id&displayName=$matrix_display_name&theme=$org.matrix.msc2873.client_theme&clientLanguage=$org.matrix.msc2873.client_language&clientId=$org.matrix.msc2873.client_id
```

The Marcade Player's catalog template names work too: `matrix_widget_id`, `matrix_user_id`,
`matrix_room_id`, `matrix_display_name`, `matrix_client_id`, `matrix_client_language`. A
placeholder the host left unsubstituted (a value starting with `$`) counts as missing.

The capability list is requested synchronously at module load (`src/net/room.ts` with the list
from `src/net/capabilities.ts`, called from `main.ts` before any `await`), because Element sends
its single capabilities request on iframe load. `test/capabilities.test.ts` checks that the code,
this file and `docs/GAME.md` §6.2 agree.

## Requested at start

| Capability | Why |
|---|---|
| `io.element.requires_client` | the room van needs a Matrix client |
| `org.matrix.msc2762.send.state_event:io.honkhilde.mover` | save your own mover (colour, medals, best Garage score, vans you helped honk off) as room state, `state_key` = your user id |
| `org.matrix.msc2762.receive.state_event:io.honkhilde.mover` | read the other movers (colours, medals) |
| `org.matrix.msc2762.receive.state_event:m.room.member` | display names on the street strip and in toasts ("Uschi got there first"); a new member gets a digest so E2EE newcomers catch up |
| `org.matrix.msc2762.receive.state_event:m.room.power_levels#` | read only (state key `""`): may members send `io.honkhilde.mover` as state, or does it go to the timeline straight away (no 403 every session)? |
| `org.matrix.msc2762.receive.state_event:m.room.create#` | read only (state key `""`): in room version 12 and later the room's creator (the sender) and `additional_creators` have the highest power and are not listed in `m.room.power_levels`, so the game needs this to know that the creator may press "Let everyone save" and may save state |
| `org.matrix.msc2762.send.event:io.honkhilde.van` | start a van (any member, no power level needed) |
| `org.matrix.msc2762.receive.event:io.honkhilde.van` | see the room's van |
| `org.matrix.msc2762.send.event:io.honkhilde.place` | put a piece into the van |
| `org.matrix.msc2762.receive.event:io.honkhilde.place` | everybody's placements, replayed into the same van on every client |
| `org.matrix.msc2762.send.event:io.honkhilde.note` | pin a sticky note on 1-4 cells |
| `org.matrix.msc2762.receive.event:io.honkhilde.note` | see the others' notes |
| `org.matrix.msc2762.send.event:io.honkhilde.ferdl` | call Neighbour Ferdl when nothing fits |
| `org.matrix.msc2762.receive.event:io.honkhilde.ferdl` | see Ferdl carry a box out |
| `org.matrix.msc2762.send.event:io.honkhilde.mover` | timeline fallback for the mover where members may not send state |
| `org.matrix.msc2762.receive.event:io.honkhilde.mover` | read the timeline fallback |
| `org.matrix.msc2762.send.event:io.honkhilde.hello` | "I just opened the game and miss data": ask the room for a digest |
| `org.matrix.msc2762.receive.event:io.honkhilde.hello` | answer somebody's hello |
| `org.matrix.msc2762.send.event:io.honkhilde.digest` | send a compact copy of the van (late joiners, reloads, new E2EE members) |
| `org.matrix.msc2762.receive.event:io.honkhilde.digest` | catch up from a peer's copy (validated row by row, merged add-only) |

Only in Element Web/Desktop (`clientId` = `io.element.web` or missing):

| Capability | Why |
|---|---|
| `org.matrix.msc2762.send.state_event:io.element.widgets.layout#` | maximise the widget (Element's `center` container) where the iframe may not use the Fullscreen API, see below |
| `org.matrix.msc2762.receive.state_event:io.element.widgets.layout#` | know whether the widget is maximised |

## Requested later (MSC2974), only on demand

| Capability | When |
|---|---|
| `org.matrix.msc2762.send.state_event:m.room.power_levels#` | only when a user who may change power levels presses "Let everyone save" in the settings: sets `events["io.honkhilde.mover"] = 0`. |

The stretch daily postcard (GAME.md §6.4, `io.honkhilde.daily` and `m.room.message#m.notice`) is
not built in v0.1 and requests nothing.

## Never requested

`m.room.message` (the game never reads the chat) and `m.room.encrypted`.

## Local mode

Without a widget id, outside an iframe, or with `?mode=local`, the game runs offline: a
`BroadcastChannel` named `honk-hilde` plus a shared localStorage log `honkhilde.local.log` (last
1500 events). Two tabs with `?mode=local&name=A` and `?mode=local&name=B` play one van together.
Dev only: `&clock=+48h` (also `-30m`, `+2d`) shifts the widget's clock in local mode, both the
event timestamps and the display, to play through day rollovers and the end of a van.

Language: `?lang=en|de` → saved choice → `clientLanguage` (or `matrix_client_language`) → browser.

## Network

The built `dist/` loads nothing from other hosts: fonts are bundled (`@fontsource`), all art is
drawn in code into canvases, all sound is synthesised with `OfflineAudioContext`. The page CSP
(`vite.config.ts`) is `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; ...` with
`connect-src 'self' data: blob:`. The only channel out is `postMessage` to the Matrix client.

## Full screen / maximise

The ⤢ button picks the first way that works:

1. **Fullscreen API** (`document.documentElement.requestFullscreen()`), when `document.fullscreenEnabled`.
   Element Web/Desktop create the widget iframe with `allowFullscreen`, so this is the normal case.
2. **Element room layout**: put this widget into the `center` container of
   `io.element.widgets.layout`. Only where the Fullscreen API is not allowed, only in Element, only
   after the layout capability was approved. It is room state: it changes the layout for everyone in
   the room (the game asks first) and needs the power level for state events.
3. **Tip** for the client (Element: pin the widget, then ⤢; Marcade Player and Element X already
   show the widget full window).
