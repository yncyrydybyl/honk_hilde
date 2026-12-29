# Honk, Hilde! (DE: "Hup, Hilde!")

Status: design, v0.1. This file is the contract for the build. When the code and this file disagree, fix one of them in the same commit.

- Game id / cabinet namespace: `honk_hilde` (unique; taken are `sorting_socks`, `antastic`, `marcade`, `marcade_app`, `guest`, `player`, `bunkerfunk`)
- Event namespace: `io.honkhilde.*`
- Workspace scope: `@honkhilde/sim`, `@honkhilde/widget`
- Languages: English and German ("du")
- Players: 1 to 8 active movers per room (families, friend groups, kids 10+, adults with no tech knowledge)
- Talks to nothing but the Matrix widget API. All art and all sound are generated in code. No CDN, fonts bundled, no analytics.

---

## 1. Why this concept won (judging)

Two concepts were scored 1-10 on fun for the players, originality, multiplayer without a server, platform fit (`marcade-cabinet/docs/game-playbook.md`) and buildability.

| | Fun | Originality | Serverless MP | Platform fit | Buildability | Sum |
|---|---|---|---|---|---|---|
| **Honk, Hilde!** | 8 | 8 | 8 | 8 | 7 | **39** |
| Granny Hilde's Moving Van | 7 | 6 | 8 | 6 | 7 | 34 |

- Both concepts share the same base: Granny Hilde moves out on Sunday, and the family fills one 8x8 van over a week, a few placements a day. Neither copies a known game. The only borrowed part is the abstract genre (polyominoes on a grid, full lines clear). No piece set, palette, score table, names or UI come from Block Blast, 1010!, Woodoku or similar titles.
- **Honk, Hilde! wins** on originality and fun. Two of its ideas go beyond a shared block board. **Pfeffer the cat** is a deterministic blocker that moves at night and has to be lured, which gives the chat something to talk about ("WHO boxed in the cat??"). **The Curb** turns E2EE races into a cooperative mechanic: a bounced piece is not lost, it lands on a shared pile anyone can use. No rotation keeps it easy for grandparents. The roof-rack tower makes progress visible.
- **Granny Hilde's Moving Van** loses points on platform fit. Its core needs the `m.room.message` send capability for a daily chat picture (extra consent, spam risk, double posts under partition). Its chain-with-`prev` model drops the losing placement and asks the owner to drag it again, so a busy evening means many bounces. But it has better answers on the room plumbing, and those are grafted in.

**Grafted from Granny Hilde's Moving Van:**

1. **Van start as a timeline event with `chooseVan()`** (highest generation, then earliest `(ts, event_id)`), not a room state event. Any member can start a van without power levels, and double starts settle the Sorting Socks way.
2. **Crew snapshot and list formula** stored in the start event (1 + movers active in the last 48 h, max 8), so every client builds the same list.
3. **Day index from `origin_server_ts` plus the starter's stored UTC offset** (`off`). The day flips at local midnight for the starter, not at UTC midnight, and nobody's client clock enters the sim. A "new pieces in 3 h" countdown covers families in other time zones.
4. **Neighbour Ferdl**: once a day each mover can call Ferdl to carry one unstrapped moving box out to the curb, so the van is never stuck for good.
5. **Sticky-note quick picks and "one live note per mover, newest wins"**.
6. **Follow-up vans** (sister Gerda moves too) with a list that grows after a success and shrinks after a second trip. This is the progression.
7. **Practice Garage**: an endless solo score attack on the same engine. It is the first thing cut if time runs short.
8. **Thumb offset**: the dragged piece floats about 1.5 cells above the finger.
9. **The daily chat postcard is kept only as an opt-in stretch goal** (§6.4). It is requested lazily and deduplicated with a marker event, so the first consent dialog stays small.

**Changed from both:**

- **List items arrive on the doorstep.** Each morning the day's share of Hilde's list is put on the Curb, and anyone can place it. Personal trays hold only moving boxes. So a list item is never dealt twice or stuck in an absent mover's tray, and hands stay state-free: `deal(seed, day, mxid)`.
- Placements are not chained by `prev`. All accepted events of a van are replayed in `(origin_server_ts, event_id)` order. A placement that no longer fits on replay goes to the Curb. It is never dropped.

---

## 2. Pitch

Granny Hilde moves out on Sunday, and her whole household has to fit into one shared 8x8 moving van that stays open in the room all week. The catch: Hilde's cat **Pfeffer** does not want to move. Every night she sneaks into the van and curls up on the snuggest empty square, and no row or column with a cat on it can ever be strapped. Kids lure her with the cat basket, grandparents grumble at her, and the family chat fills up with "WHO boxed in the cat??".

Each morning you get three moving boxes, and Hilde's furniture appears on the curb. Drag pieces into the van. A full row or column is strapped tight with a "ZZZRRT" and lifted onto the roof rack, which grows into a wobbly tower of bundles. Hilde's handwritten list gets ticked off as her things are strapped. Pack everything before Sunday, and Hilde drives off honking with Pfeffer on the dashboard. If you don't make it, she takes a "second trip", shrugs and makes coffee. Nobody ever loses alone.

A few placements a day suit the slow pace of a family chat. The rules are obvious at a glance, there is no rotation, and nothing needs fast fingers.

---

## 3. Rules

### 3.1 The van

- An 8x8 cargo grid. Cells are empty, filled (belong to one placed piece) or the cat cell.
- Pieces never rotate. Every orientation is its own piece kind (an L-sofa facing left is a different piece from one facing right).
- A piece fits if all its cells are inside the grid, empty and not the cat cell.

### 3.2 Pieces

**Moving boxes** (personal tray, cardboard with a doodle label like BOOKS / KITCHEN / WINTER / TOYS):

| kind | cells | shapes |
|---|---|---|
| `b1` small box | 1 | 1x1 |
| `b2h`, `b2v` | 2 | 1x2 horizontal / vertical |
| `b3h`, `b3v` | 3 | 1x3 |
| `b4` crate | 4 | 2x2 |
| `bl3a..d` | 3 | small L in 4 orientations |
| `bl4a..h` | 4 | L in 8 orientations |
| `bt4a..d` | 4 | T in 4 orientations |
| `bs4a..d` | 4 | S/Z in 2+2 orientations |

**Hilde's furniture** (list items, arrive on the Curb), each a named household item with its own drawing:

| kind | EN / DE | shape |
|---|---|---|
| `clock` | Grandfather clock / Standuhr | 1x4 vertical (always on the list, heirloom) |
| `basket` | Cat basket / Katzenkorb | 1x2 horizontal (always on the list) |
| `sofa_l`, `sofa_r` | L-sofa / Ecksofa | L of 4, two mirror orientations |
| `wardrobe` | Wardrobe / Kleiderschrank | 2x2 |
| `teapot` | Teapot / Teekanne | 1x1 |
| `lamp` | Standard lamp / Stehlampe | 1x3 vertical |
| `table` | Coffee table / Couchtisch | 1x3 horizontal |
| `chair` | Armchair / Ohrensessel | 2x2 minus one corner (L of 3) |
| `tv` | Old TV / Röhrenfernseher | 1x2 horizontal |
| `plant` | Rubber plant / Gummibaum | 1x2 vertical |
| `shelf` | Bookshelf / Bücherregal | 1x4 horizontal |
| `sewing` | Sewing machine / Nähmaschine | 1x1 |
| v0.1+ generations add: `piano` (Klavier, 2x3), `aquarium` (Aquarium, 1x3), `bicycle` (Fahrrad, 1x3 + 1 below the middle, T) | | |

### 3.3 Days, trays, the Curb

- **Day index**: `day = floor((origin_server_ts + off·60000) / 86400000) − startDay`, where `off` is the starter's UTC offset in minutes stored in the van event and `startDay` is the same formula applied to the van event's own `ts` (so the start day is day 0). The sim never reads a clock. The widget uses `Date.now()` only to show "today" and the countdown.
- **Tray**: each mover gets 3 moving boxes per day from `deal(seed, day, mxid)` (seeded mulberry32 from `hash32(seed, day, mxid)`). The mix is weighted by crew size (bigger crews get more small boxes so the van does not jam within a day). Anyone in the room can play; the tray exists as soon as you open the widget. Unused tray pieces expire at the end of the day.
- **The Curb** (Bordstein) is a shared pile on the sidewalk next to the van. It holds:
  - **Deliveries**: at each day start, the day's share of Hilde's list is put on the Curb (`L<listIndex>`). Delivery plan: day d gets `ceil(undelivered / max(1, lastDeliveryDay − d + 1))` items, where `lastDeliveryDay = days − 2` (everything is on the curb two days before departure, so there is time to strap it).
  - **Bounced pieces**: an own-tray placement that does not fit on replay (someone was faster) puts that piece on the Curb (`B<eventId>`), with a toast to its owner: "Cousin Mo got there first, your box is on the curb."
  - **Cat knock-offs** (`K<day>`) and **Ferdl carry-outs** (`F<eventId>`), see §3.5 and §3.6.
- **Curb limits**: each mover may place only a few **curb pieces per day** (on top of their 3 tray pieces), so one eager player cannot do the whole list alone. The allowance depends on the crew (tuned by the bot tests, `BALANCE.curbPerDay` in `list.ts`): crew 1 → 4, crew 2 → 2, crew 3-8 → 1. Moving boxes on the Curb above 10 are dropped oldest first; list items are never dropped.
- Placing a curb piece that someone else already took is not an error: the event is ignored and its sender gets "Oma Hilde says: that one is already in the van".

### 3.4 Strapping, the roof rack and the list

- After each placement, every full row and every full column is **strapped** (all at once). Strapped cells empty out and each line becomes one bundle on the **roof rack** (the tower).
- A list item counts as **packed** as soon as a strapped line contains at least one of its cells (forgiving: big furniture does not need every cell strapped). Partly strapped pieces keep their remaining cells in the van.
- **Tape points** (TP) go to whoever placed the piece:
  - 1 TP per placed cell
  - lines in one placement: 1 → 10, 2 → 30, 3 → 60, 4 or more → 100 ("double strap" = 2+ lines)
  - +5 per list item packed by your lines
  - +15 when Pfeffer hops into your basket, +5 for placing someone else's bounced piece (Curb Rescue), +5 when a piece fills your sticky note's wish (Kept My Word)
- TP are derived by every client from the replay. No one writes anyone else's score.

### 3.5 Pfeffer the cat

- At van start Pfeffer sits on a seeded empty cell. At each day rollover the sim moves her to the **snuggest empty cell**: the most orthogonal neighbours that are filled or a wall. Ties go to the seeded rng `(seed, day)`.
- The cat cell cannot be filled, so her row and column can never be strapped while she is there.
- **Lure**: placing the cat basket so that it touches her orthogonally makes her hop in at once (+15 TP, Cat Whisperer). Her old cell becomes empty. If an empty (not yet packed) basket is in the van at a rollover, she goes into it instead of moving (she loves her basket); its placer gets the same +15 TP and Cat Whisperer.
- **Dashboard**: once the basket with Pfeffer in it is packed (strapped), she rides on the dashboard for the rest of the van and stops blocking.
- **Walled in**: if all 4 neighbours are filled or walls at a rollover, she meows, escapes to a seeded random empty cell, and knocks the most recently placed unstrapped 1-cell piece (if any) onto the Curb (`K<day>`).
- **No empty cell** at rollover: she naps on the roof rack until a cell frees up (no blocking).
- Test: across 1000 seeds and bot crews, the cat never makes a van unwinnable by itself (basket lure or escape always frees her cell).

### 3.6 Neighbour Ferdl

- Once per mover per day, if the mover still has something to place today (an unused tray piece, or curb allowance left while the Curb is not empty) and none of it fits anywhere (a jam, checked by the engine), they can call Ferdl. With nothing left to place you are not jammed.
- Ferdl carries one unstrapped **moving box** (never a list item) chosen by the caller out to the Curb (`F<eventId>`). Its cells empty out, so the box can be placed again.
- A Ferdl event that does not meet the rule on replay is ignored.

### 3.7 Sticky notes

- Long-press (or right-click) 1 to 4 cells to pin a note in your colour: a quick pick ("free for the sofa!", "don't block!", "corner for the clock", "your turn, Grandpa!", "lure the cat here") or short free text (≤ 40 chars, sanitised, shown as plain text).
- A note can name a wished piece kind (`want`). If a piece of that kind covers any note cell, the note is "kept": +5 TP to the note's author (Kept My Word).
- One live note per mover: a newer note replaces your old one. Notes expire when all their cells are filled or strapped.
- Notes are soft. They never block placement.

### 3.8 Van length, crew and the end

- **Van start** (any member, when no van is running or the last one ended): `days` = days until the next Sunday in the starter's local time, plus 7 if that is fewer than 4 (so 4..10 days). The last play day is Sunday (`day = days − 1`).
- **Crew** = 1 + distinct senders of any `io.honkhilde.*` event in the last 48 h (as seen by the starter), capped at 8. Stored in the event.
- **List length** = `clamp(base[crew] + adj, 6, 30)` with `base` = 6, 9, 9, 12, 16, 19, 22, 25 for crews 1..8, tuned by the bot tests together with the curb allowance (§5.2, `BALANCE` in `list.ts`). `clock` and `basket` are always on it (the basket in the first half of the delivery order); the rest is a seeded pick that cycles through the generation's shuffled pool.
- **Full departure (Honk!)**: as soon as the last list item is packed, Hilde climbs in and drives off honking, with confetti and Pfeffer on the dashboard (if she was never lured into the basket, she jumps onto the dashboard at the last second anyway). Everyone with at least one placement in this van gets **Honk Honk!**. Placements after completion are ignored.
- **Second trip**: if the rollover past the last day arrives first, the van leaves with what is packed. Hilde shrugs, makes coffee, and the van screen shows "X of Y packed, second trip next week". No one is blamed.
- The end is counted only after a **4 s settle grace** with no pending local events (Sorting Socks `settleEnd`). Credits are idempotent per van id.

---

## 4. Core loop

1. Open the widget (once or twice a day). See the van, Pfeffer's new napping spot, the Curb with today's deliveries, the notes, Hilde's list (packed items crossed out and glowing) and the roof tower. A small news strip says what happened since your last visit ("Uschi strapped 2 rows, Pfeffer moved next to the wardrobe").
2. Drag a piece from your tray (or the Curb) into the van. The ghost floats 1.5 cells above your finger, snaps to the grid and shows which lines would close. Drop: squash, wooden "klonk".
3. Full lines: tape "ZZZRRT", strap ratchet, the bundle flies up onto the roof rack, TP pop. Combos add shake, flash and confetti.
4. Pin a note, lure the cat, rescue a curb piece, or call Ferdl if you are jammed.
5. Come back tomorrow: new tray, new deliveries, Pfeffer moved.
6. Sunday (or earlier): honk or second trip, then start the next van.

**Daily stars** (reported as `io.marcade.progress.stars`, 0..3, for the current day): 1 = placed a piece today, 2 = strapped a line today, 3 = packed a list item today (or lured the cat).

---

## 5. Levels and progression

### 5.1 Room progression: the family keeps moving

- Each van has a generation `gen` (1, 2, 3, ...) and a mover: gen 1 Granny Hilde, gen 2 her sister Gerda (Tante Gerda), gen 3 Uncle Kurt (Onkel Kurt), gen 4 Cousin Mia (Cousine Mia), then the cycle repeats with "Hilde again (she missed the garden)". The cat always comes along.
- After a full departure the next list is +2 longer (`gen_adjust += 2`), after a second trip −2 (min 6). New furniture joins the pool: gen 2 `piano`, gen 3 `aquarium`, gen 4 `bicycle`.
- The roof rack keeps a sticker for every honk; the van gains a sticker on its side per completed van (the room's trophy wall).

### 5.2 Balance targets (pinned as unit tests in `packages/sim/test/balance.test.ts`)

- Greedy bot crews of 1, 2, 4 and 8, each mover placing all tray pieces and their curb allowance with 60% daily attendance, finish the list in **60-90%** of 500 seeds for a 6-day van. Measured (v0.1): crew 1 65%, 2 81%, 3 78%, 4 81%, 5 77%, 6 80%, 7 85%, 8 82%; no jams; the cat is lured or escapes in 88-97% of vans. Re-measure with `runBots` after any rule change.
- No van jams into a state with no legal move for all movers for 2 days in a row in more than 5% of seeds (Ferdl included).
- A crew of 8 with 100% attendance does not finish before day 2 in more than 10% of seeds (no instant win).
- The cat is lured or escapes at least once in 80% of vans (she matters but does not dominate).

### 5.3 Solo

- **Practice Move**: a local van with the same engine. One "day" is one tray refill (when all 3 pieces are used), 7 days to Sunday. Deliveries and the cat work as in a room. No events are sent.
- **Daily Van**: one seed for everyone from the UTC date. Stars 0..3: 1 = half the list packed, 2 = the full list, 3 = the full list with Pfeffer on the dashboard. Reported via `io.marcade.progress`.
- **Practice Garage** (cut first if time is short): endless score attack. Three boxes refill when all are used, the game ends when none fit. Medal at 500 points.
- A room van also works with one member (crew 1).

---

## 6. Room play (no server)

Everything is a room event or per-player state. All shared state (van, cat, Curb, tower, list, scores) is derived by a pure replay in `packages/sim`.

- **Each player writes only their own events.** Shared things are derived.
- **Replay**: take all accepted events of the current van, sort by `(origin_server_ts, event_id)`, and run them through the engine. Before each event, apply every day rollover up to its day (cat move, deliveries, tray expiry). The widget finally applies rollovers up to its own "today" for display only.
- **Races**: two movers dropping on the same cells within 4 s → the later one (by `(ts, id)`) does not fit on replay → its piece goes to the Curb with a friendly toast. Nothing is lost, nothing needs reflexes or turn locks. Optimistic local placement uses `~pending-<ts>` ids, replaced when `room.send` returns the event id; pending events never go into digests. Movers see each other's pending drops only after the echo arrives.
- **Late events** (a federated event with an earlier `ts` arriving after later ones) re-run the replay. The result converges on every client; the UI shows the new board with `jump()` and no re-animation of history.
- **`chooseVan()`**: among valid van events, highest `gen`, then earliest `(ts, event_id)`. A van event with `gen` ≤ the gen of a van that already ended in this room is ignored. Before starting a van, `syncWait()` waits up to 4 s for a digest. If no van is known but other players showed recent activity (their mover state, readable even where a new E2EE device cannot decrypt the van, or moves of theirs), "Start a van" asks again, waits up to 8 s more and then warns; only a second tap ("Start a new van anyway") starts one. A client that sees a van or a move of another van of its generation, or a digest that lacks its van, answers with its own digest unasked, so a split heals as soon as both sides are online. The losing starter, and anyone who placed in the losing van, re-binds to the winner with a toast; those placements do not count (pieces are dealt per van seed, so they cannot be carried over), but today's tray and Curb picks are free again in the winning van.
- **Partial history over days**: Element answers `read_events` only from its loaded timeline (about 20 events). So: a per-room localStorage cache (`honkhilde.room.<user>|<room>`, digest shape) makes reopening instant, and the Sorting Socks **hello + digest** pattern lets late joiners, reloads and new E2EE members catch up (ranked responder delay `500 + rank·2500 + jitter`, rank ≤ 4, cancelled by another digest only if that one carries the same current van, at most one per 10 s; hello at most once per 20 s, re-sent while data is still missing with a backoff of 20 s, 40 s, 80 s … up to 5 min for 12 tries, restarted by a peer's live game event; the digest is sent after a join so E2EE newcomers get the key). A placement whose van is unknown triggers `hello()`.
- **State vs timeline fallback** for `io.honkhilde.mover`: read `m.room.power_levels` (and `m.room.create`: in room version 12+ the creator and `additional_creators` outrank every power level and are not in `users`) up front, keeping the newest copy per state key whatever order the host returns; if state cannot be sent, send the same content as a timeline event and set `stateBlocked`. Admins get a one-time "Let everyone save" button (power-levels send requested later via MSC2974). In the cabinet, the type is listed under `send.state_event`.
- **Names** come from `m.room.member`, never from `displayName` in the widget URL.
- **Local test**: `?mode=local&name=A` and `&name=B` in two tabs (BroadcastChannel `honk-hilde` plus a shared localStorage log `honkhilde.local.log`, last 1500 events). A dev-only `&clock=+48h` shifts the widget's "now" (both in the LocalRoom `ts` it stamps and in the display) to test rollovers and the end.

### 6.1 Event types (exact)

All content carries `v: 1`. Every `parse*` validates types, ranges and lengths and drops anything unknown or oversized. Unknown `v` is ignored.

| type | kind | content |
|---|---|---|
| `io.honkhilde.van` | timeline | `{v:1, gen, seed, off, days, crew, adj}`; the event id is the van id |
| `io.honkhilde.place` | timeline | `{v:1, van, day, src, x, y}` |
| `io.honkhilde.note` | timeline | `{v:1, van, cells, preset?, text?, want?}` |
| `io.honkhilde.ferdl` | timeline | `{v:1, van, day, x, y}` |
| `io.honkhilde.mover` | state, `state_key` = own mxid (timeline fallback) | `{v:1, color, medals, garage, vans, ts}` |
| `io.honkhilde.hello` | timeline | `{v:1}` |
| `io.honkhilde.digest` | timeline | `{v:1, re?, part, of, vans, who, evs, movers}` |
| `io.honkhilde.daily` | timeline (stretch, §6.4) | `{v:1, van, day}` |

Field rules:

- **van**: `gen` integer 1..999; `seed` uint32; `off` integer −720..840 (minutes); `days` 4..10; `crew` 1..8; `adj` integer −16..16 (list length adjustment from earlier vans, set by the starter with `nextVan()`). Receivers trust `adj` within its range and do not recompute it: clients with different partial history would otherwise build different lists, and a forged `adj` only changes the list length of a cooperative van. List and cat start are derived from `seed`, `crew`, `adj`, `gen`.
- **place**: `van` = van event id (≤ 255 chars); `day` must equal the day derived from the event's `origin_server_ts`, else dropped; `src` is `{slot: 0|1|2}` (own tray) or `{curb: curbId}` with `curbId` matching `^(L\d{1,2}|K\d{1,2}|[BF]\$[^\s]{1,250})$`; `x`, `y` 0..7 = the piece's top-left anchor. Validation in replay: the slot exists in `deal(seed, day, sender)` and was not used by this sender today; curb pieces exist on the Curb right now and the sender has placed fewer than 2 today; `day` ≤ `days − 1` and the van has not ended. Invalid → ignored. Valid but not fitting → own-slot piece goes to the Curb, curb piece stays where it is.
- **note**: `cells` 1..4 distinct `[x, y]` pairs, 0..7 each; `preset` one of the quick-pick ids (`sofa_here`, `dont_block`, `clock_corner`, `your_turn`, `lure_cat`); `text` ≤ 40 chars after trimming and stripping control characters, rendered as text only; `want` an existing piece kind. At least one of `preset` or `text`. The sender's newest note (by `(ts, id)`) replaces their older ones.
- **ferdl**: `day` as for place; `x`, `y` a cell of an unstrapped moving box. Valid only once per sender per day and only in a jam (§3.6).
- **mover**: `color` 0..5; `medals` ≤ 32 known medal ids; `garage` 0..999999 (best Practice Garage score); `vans` 0..9999 (vans this player helped honk off); `ts` ms (client clock, only to pick the newer copy). Display name from `m.room.member`.
- **digest**: `vans` ≤ 3 (the current van first, then up to two predecessors, needed for `gen`/`adj`), each `{id, sender, ts, ...van content}`; `evs` = compact rows for the current van's place/note/ferdl events: `[id, senderIdx, ts, typeCode, ...fields]` (0 place: `day, slot|curbId, x, y`; 1 note: `flatCells, preset|0, text|0, want|0`; 2 ferdl: `day, x, y`) with the sender table in `who` (≤ 400), ≤ 400 rows, superseded notes left out; `movers` ≤ 60. One digest must serialise to ≤ 48 KB; if it would not, split into `part`/`of` (≤ 4 parts). Merge is **add-only**: events by id, mover only when its `ts` is newer, your own mover only when you have none. Pending local events never go into digests. Digest rows are as trusted as Sorting Socks digests (sender claimed by the peer); the replay validates every row like a live event.

Medals and progress are custom `fromWidget` actions, not events: `io.marcade.medal {id, name, icon}` and `io.marcade.progress {stars, level}`, always `.catch(() => undefined)`, each medal at most once per session. `level` = number of vans this player helped honk off + 1.

### 6.2 Capabilities (final v0.1 list, goes to `apps/widget/CAPABILITIES.md`)

```
io.element.requires_client
org.matrix.msc2762.send.state_event:io.honkhilde.mover
org.matrix.msc2762.receive.state_event:io.honkhilde.mover
org.matrix.msc2762.receive.state_event:m.room.member
org.matrix.msc2762.receive.state_event:m.room.power_levels#
org.matrix.msc2762.receive.state_event:m.room.create#
org.matrix.msc2762.send.event:io.honkhilde.van
org.matrix.msc2762.receive.event:io.honkhilde.van
org.matrix.msc2762.send.event:io.honkhilde.place
org.matrix.msc2762.receive.event:io.honkhilde.place
org.matrix.msc2762.send.event:io.honkhilde.note
org.matrix.msc2762.receive.event:io.honkhilde.note
org.matrix.msc2762.send.event:io.honkhilde.ferdl
org.matrix.msc2762.receive.event:io.honkhilde.ferdl
org.matrix.msc2762.send.event:io.honkhilde.mover
org.matrix.msc2762.receive.event:io.honkhilde.mover
org.matrix.msc2762.send.event:io.honkhilde.hello
org.matrix.msc2762.receive.event:io.honkhilde.hello
org.matrix.msc2762.send.event:io.honkhilde.digest
org.matrix.msc2762.receive.event:io.honkhilde.digest
```

Plus, only when `clientId` is `io.element.web` or empty: the layout state `io.element.widgets.layout` (key `""`), as in Sorting Socks. Requested synchronously at module load. Never `m.room.encrypted`, and no `receive` of `m.room.message` ever (the game does not read the chat). The power-levels send capability (admin button) and the stretch postcard capabilities (§6.4) are requested later via MSC2974 only when the user turns them on.

### 6.3 Cabinet notification rules

- `{ "type": "io.honkhilde.van", "when": "sender != me", "text": "{sender} is loading a moving van for Hilde 🚚" }`
- Not shipped: `{ "type": "io.honkhilde.place", "when": "sender != me", "text": "{sender} packed something into Hilde's van 📦" }`. It needs a host that rate-limits notifications, and neither the manifest spec nor the Marcade host does that yet, so the cabinet manifest has only the `van` rule. Add it back when the host can rate-limit.

### 6.4 Stretch: daily postcard in the chat (opt-in, off by default, cut first with the Garage)

- A settings toggle "Send a daily van postcard to the chat". Turning it on requests `org.matrix.msc2762.send.event:io.honkhilde.daily`, `org.matrix.msc2762.receive.event:io.honkhilde.daily` and `org.matrix.msc2762.send.event:m.room.message#m.notice` via MSC2974.
- On the first open of a new day, a client with the toggle on sends `io.honkhilde.daily {van, day}`, waits 6 s, and sends the notice only if its own marker is the earliest `(ts, id)` it has seen for that van and day. At most one notice per client per day.
- The notice is plain text: an 8x8 emoji grid (🟫 filled, ⬜ empty, 🐈 Pfeffer), "List: 7 / 12 packed, 3 days to go", and yesterday's best strap. Localised in the poster's language.

---

## 7. Medals

Reported via `io.marcade.medal` with the localised name and the emoji.

| id | EN | DE | Earned when | Icon |
|---|---|---|---|---|
| `first_klonk` | First Klonk | Erster Klonk | You place your first piece in a room van. | 📦 |
| `first_strap` | First Strap | Erster Gurt | One of your placements straps a line. | 🎗️ |
| `double_strap` | Double Strap | Doppelt gegurtet | One placement straps 2 or more lines. | ✌️ |
| `tape_master` | Tape Master | Klebebandmeister | One placement straps 3 or more lines. | 🧻 |
| `cat_whisperer` | Cat Whisperer | Katzenflüsterer | Pfeffer hops into a basket you placed. | 🐈 |
| `dashboard_cat` | Dashboard Cat | Katze an Bord | A line you strap packs the basket with Pfeffer in it. | 🧺 |
| `grandpas_clock` | Grandpa's Clock | Opas Standuhr | A line you strap packs the grandfather clock. | 🕰️ |
| `curb_rescue` | Curb Rescue | Bordstein-Retter | You place a piece someone else bounced onto the curb. | 🛟 |
| `kept_my_word` | Kept My Word | Wort gehalten | A piece fills the wish on your sticky note. | 📝 |
| `ferdl_buddy` | Ferdl's Buddy | Ferdls Kumpel | You call Neighbour Ferdl to un-jam the van. | 🧑‍🔧 |
| `wobbly_tower` | Wobbly Tower | Wackelturm | The roof rack reaches 10 bundles in a van you placed in. | 🗼 |
| `honk_honk` | Honk Honk! | Hup Hup! | A van you placed in leaves fully packed. | 🚚 |
| `early_bird` | Early Bird | Früher Vogel | A van you placed in leaves fully packed a day or more early. | 🐦 |
| `gerda_too` | Gerda Too! | Gerda auch! | You help honk off a second van in the same room. | 👵 |
| `every_day` | Every Single Day | Jeden Tag dabei | You place a piece on 5 different days of one van. | 📅 |
| `garage_500` | Garage Ace | Garagen-Ass | 500 points in the Practice Garage (only if the Garage ships). | 🏁 |

Progress: `io.marcade.progress {stars: today's daily stars 0..3, level: honked vans + 1}` after every change. Daily Van stars 0..3 are reported the same way in solo.

---

## 8. Look

- **Layout, portrait first (380x700 is the design size, 360x640 must still work).** Top: a thin street strip with Hilde's house, the roof rack tower on the van's roof and a sky that follows the day (morning, noon, evening by the widget's local clock). Middle: the van's open cargo area, filling the width, with the 8x8 grid on plywood. Right under it: the Curb (a horizontally scrollable sidewalk strip with today's deliveries). Bottom: your tray of 3 pieces in thumb reach, plus a "Notes" and a "List" button. Hilde's list opens as a sheet of lined paper with handwriting-style ticks. Landscape (≥ 5/4) puts the van left and list, Curb and tray right. Tap targets ≥ 48 px, safe-area insets, rules for Element's short pinned drawer.
- **Drag**: the ghost floats about 1.5 cells above the finger, green outline when it fits, red shake when it does not; lines that would strap glow with a moving tape stripe.
- **Style**: the Sorting Socks recipe with our own palette. Flat comic cardboard. Everything drawn in code (Pixi Graphics + canvas, 100-unit design space), one ink weight for outlines and one for details. Ink `#2b2420`, paper `#fff7ea`, cardboard `#d9a86c` / shadow `#b98551`, tape `#f2d16b`, strap blue `#3f7fbf`, plywood `#efd3a6`, van body `#7fc8a9`, honk red `#ff5c5c`.
- **Pieces**: moving boxes are cardboard with tape seams and a doodle label; furniture is drawn as the real object squeezed into its blocks (the clock with a swinging pendulum, the sofa with cushions, the TV with an antenna). Each furniture kind also has one bold silhouette mark for colour-blind players.
- **Characters** (all drawn in code): **Granny Hilde** (round, cardigan, glasses on a chain, a pencil behind the ear; waves, frowns at the cat, cheers), **Pfeffer** (a chubby grey-black cat; sleeps, opens one eye, stretches, meows, hops), **Neighbour Ferdl** (lanky, flat cap, carries a box with a whistle), **Tante Gerda, Onkel Kurt, Cousine Mia** for later vans. Movers in the room are small round heads in their colour on the street strip.
- **Life**: damped springs (squash K≈380, tilt K≈260, damping ≈ 0.3), rare idle life (Pfeffer's tail flicks, the clock's pendulum, Hilde sips coffee), press squash on every DOM button. A strap is a "hooray": the tape zips across the line, a strap snaps tight, the bundle hops and flies up to the roof, the tower wobbles. Multi-line straps add shake, flash and confetti. The honk ending: Hilde climbs in, the van bounces twice, honks, and drives off-screen with confetti and the cat on the dashboard.
- **Reduced motion** stops idle life and wobble and cuts tweens to ≤ 60 ms; mute keeps everything readable (every sound has a visual).
- **Fonts**: bundled via `@fontsource` (a rounded display face such as Fredoka for titles, Nunito for text). No CDN.
- **Icon**: the little green van with a cardboard box on the roof and Pfeffer peeking out of the window. `color #7fc8a9`, `background #fff7ea`.

## 9. Sound

- All clips synthesised in code: rendered once per clip with `OfflineAudioContext` and cached as `AudioBuffer`. No audio files.
- **Clips**: wooden "klonk" on landing (pitch by piece size), cardboard thump, tape "ZZZRRT" (filtered noise sweep), strap ratchet (clicks), bundle whoosh to the roof, tower wobble creak, combo chime that rises by semitones, Pfeffer's meow and purr (formant-filtered oscillators), cat hop "mrrp", Ferdl's two-note whistle, curb drop "plop", note pin "tick", two-tone van horn for the honk, a small accordion jingle on full departure, a sigh plus coffee-cup clink on a second trip.
- **Rules**: no `AudioContext` before the first user gesture (the "Let's pack!" button); resume on every gesture, suspend when hidden; mute in settings, stored per device (`honkhilde.mute`). Phone speakers: 30 Hz high-pass, peaks ≤ −1 dBFS, UI sounds a bit under the event sounds.

---

## 10. Code shape

The Sorting Socks workspace, with `e2e/` as its own npm project (Antastic style):

```
packages/sim/src/  types.ts (the contract), rng.ts (mulberry32 + hash32), pieces.ts (shapes, kinds, furniture pool per gen),
                   van.ts (grid ops: fits, place, strap, packed items), deal.ts (deal(seed, day, mxid), crew weights),
                   list.ts (list from seed/crew/adj/gen, delivery plan), cat.ts (start, rollover move, lure, walled-in escape),
                   replay.ts (sort, rollovers, validate, apply; returns snapshot + phases + per-player TP + news),
                   choose.ts (chooseVan, settleEnd, vansToCredit), parse.ts (parseVan/Place/Note/Ferdl/Mover),
                   digest.ts (build/compact/split/parse/merge), medals.ts, stars.ts, solo.ts (Practice Move, Daily Van, Garage),
                   bot.ts (greedy crews for balance tests, `BOT` heuristic weights)
apps/widget/src/   main.ts, clock.ts (dev clock shift), state.ts (Store: replay, pending events, credits, news),
                   net/room.ts (MatrixRoom + LocalRoom), net/sync.ts (hello + digest), net/power.ts,
                   net/capabilities.ts, net/marcade.ts, render/van.ts (Pixi van, pieces, cat, tower),
                   render/street.ts, ui/app.ts (screens, sheets, toasts), ui/drag.ts (thumb offset, snapping),
                   ui/{fx,motion,fullscreen}.ts, art/draw.ts, audio.ts, i18n.ts (typed: a missing DE key fails tsc)
e2e/               standalone Playwright: tests/local.spec.ts (two local tabs: place, strap, race to the curb, cat lure,
                   rollover with the clock shift, honk ending, late join, reload), tests/sizes.spec.ts (380x700, 360x640,
                   1280x720), tests/element.spec.ts (real Element 2p plain + E2EE, late join, reload)
```

---

## 11. What "done" means (v0.1)

All boxes in the playbook's "A new game is done when ..." list, plus:

- [ ] `npm test` green, including: same seed + same events give the same state hash; replay is order-independent (shuffle the delivery order of 1000 permutations, same result after sorting); `deal()` is stable per `(seed, day, mxid)` and differs across days; forged slots, reused slots, wrong `day`, curb pieces not on the Curb, a third curb placement in a day, oversized notes and unknown kinds are rejected; a bounced own placement lands on the Curb and nothing is lost; strapping of rows and columns together; the packed rule; cat rollover, lure, dashboard and walled-in escape; Ferdl only in a jam and once per day; `chooseVan()` picks the same van for any arrival order; `settleEnd` waits for 4 s without pending events; digest compaction round-trips, splits under 48 KB, and merge is add-only and idempotent; the balance targets in §5.2 hold.
- [ ] `npm run typecheck` and `npm run build -w @honkhilde/widget` green; `dist/` loads nothing from other hosts, CSP as in the playbook, `base: "./"`.
- [ ] Room van, trays, Curb, cat, notes, Ferdl, list, roof tower, honk and second-trip endings, follow-up vans and Practice Move / Daily Van are fully playable and polished in EN and DE at 380x700, 360x640 and 1280x720. The Garage and the daily postcard ship only if everything else is done.
- [ ] Two local tabs (`?mode=local&name=A` / `&name=B`) play a whole van with the clock shift, including a deliberate race that bounces a piece to the Curb.
- [ ] A real Element run (plain + E2EE, 2 players: place, race, reload, late join) passes with no uncaught errors and no CSP violations.
- [ ] Medals and progress fire once and are swallowed on hosts that refuse them.
- [ ] Nothing was pushed, deployed or released.
