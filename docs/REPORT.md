# Honk, Hilde! (DE: Hup, Hilde!): report

Date: 2026-12-28. Status: v0.1 built, put into the Marcade Cabinet locally (uncommitted there), played on the emulator in the Marcade app. Nothing has been pushed, tagged, deployed or uploaded.

## 1. What the game is

Granny Hilde moves out on Sunday. The whole room packs one shared 8x8 moving van together, a few pieces a day, over a week. Each morning every mover gets three cardboard boxes, and Hilde's furniture arrives on the shared **Curb**. You drag pieces into the van (no rotation). A full row or column gets strapped with a "ZZZRRT" and lifted onto the roof rack. **Pfeffer the cat** sneaks into the snuggest empty cell every night and blocks her row and column until someone lures her into the cat basket. **Neighbour Ferdl** carries out one box a day when the van is jammed. If the van is full by Sunday, Hilde honks and drives off. If not, she does a second trip and makes coffee, so nobody ever loses alone. There are also solo modes: Practice Move and Daily Van.

- Original: own name, characters (Hilde, Pfeffer, Ferdl, Gerda), pieces, palette, art and sound. Everything is drawn and synthesised in code. Only the abstract genre (pieces on a grid, full lines clear) is shared with other games. See `docs/GAME.md` §1.
- For families, friend groups, kids 10+ and adults with no tech knowledge. Languages: English and German ("du").
- It talks only to the Matrix widget API. Fonts are bundled (`@fontsource`), with no CDN and no analytics. CSP: `default-src 'none'`.
- Room data: timeline events `io.honkhilde.{van,place,note,ferdl,hello,digest}` and the state event `io.honkhilde.mover` (with a timeline fallback). Medals and progress go through `io.marcade.medal` / `io.marcade.progress`.

## 2. In the cabinet (uncommitted, in the two cabinet repos)

`/home/t/projects/marcade/marcade-cabinet`:
- `games/honk_hilde/game.json`: id/namespace `honk_hilde`, `widgetUrl https://honk-hilde.widgets.datanauten.de/`, colour `#7fc8a9` on `#fff7ea`, 1-8 players, `rooms.encrypted: true`. The capabilities are exactly the start list in `apps/widget/CAPABILITIES.md`, and the only state type is `io.honkhilde.mover`. `bundle.git` is the TODO value `https://github.com/yncyrydybyl/honk_hilde.git` (that repo does not exist yet). `bundle.rev` = this repo's HEAD. Validated against `docs/specs/game-manifest.schema.json`.
- `games/honk_hilde/icon.svg` (512 px: Hilde's green van with a moving box on the roof and Pfeffer in the window) + `icon.png` (512x512, rendered from the SVG).
- Notification rule: only `io.honkhilde.van` ("{sender} is loading a moving van for Hilde 🚚"). I dropped the `io.honkhilde.place` rule from GAME.md §6.3 on purpose: neither the spec nor the host rate-limits notifications, and the design says to drop it in that case.
- `provisioner/test/rooms.test.ts`: the registry test now expects `honk_hilde` and checks its localpart and state types.
- Docs: a row in `docs/specs/game-manifest.md` (cabinet games table) and in `docs/build-apks.md` (five APKs).

`/home/t/projects/marcade/marcade-cabinet-android` (branch `feature/marcade-cabinet-games`):
- `marcade/games/honk_hilde/game.json` (byte-identical copy) + `icon.svg`.
- `res/drawable/ic_marcade_game_foreground.xml` (the same paths as the SVG, in the 66dp safe zone), `res/values/marcade_game_colors.xml` (`#FFF7EA`), and the four mipmap XMLs copied unchanged from `sorting_socks`.
- `marcade/apps/marcade/app.json`: `honk_hilde` added to `games`. Also in the git-ignored `marcade/apps/localtest/app.json`.
- `.github/workflows/marcade-apk.yml`: a single-game matrix entry `honk_hilde`, `honk_hilde` added to the `marcade` entry's games, and `GAME_DEPLOY_KEY_HONK_HILDE: ${{ secrets.GAME_DEPLOY_KEY_HONK_HILDE }}` in "Build the games' web files".

## 3. What was tested and how

| What | How | Result |
|---|---|---|
| Unit tests (sim + widget) | `npm test` in the repo root | 14 files, 191 tests pass |
| Typecheck + build | `npm run typecheck`, `npm run build` | clean. `dist/` has no URLs it fetches (only string constants: pixijs.com, matrix.to, a licence link) |
| Browser e2e, two local tabs | `cd e2e && npx playwright test --project=local` (own port 4437, own server) after the drag fix | 1 passed (a whole van: tap, note, race to the Curb, clock shift, honk/trip, reload, late join) |
| Manifest | JSON schema (python `jsonschema`) for honk_hilde, sorting_socks, bunkerfunk | valid. Both copies `cmp`-identical |
| Provisioner | `cd marcade-cabinet/provisioner && npm test` | 8 files, 54 tests pass |
| Marcade app build | `./gradlew :app:assembleFdroidDebug -Pmarcade.app=marcade -Pmarcade.buildNumber=21 -Pmarcade.widgetDist.sorting_socks=… -Pmarcade.widgetDist.antastic=… -Pmarcade.widgetDist.honk_hilde=apps/widget/dist` | BUILD SUCCESSFUL. The APK contains `assets/marcade_widget/{sorting_socks,antastic,honk_hilde}` |
| Lint | `./gradlew :app:lintVitalFdroidRelease` with the same flags | BUILD SUCCESSFUL |
| Emulator (`emulator-5554`, element_test, already running) | `adb install -r` of the x86_64 debug APK (`store.marcade.app`, existing account, data kept), then Arcade → "Honk, Hilde!" card → Play → Let's pack! → Start a van → drag 3 boxes + the cat basket from the Curb | Works. Shelf icon, game home, room van (Day 1 of 7, list 0/6), 4 placements (score 12), medal "First Klonk" (host banner "NEW MEDAL!" + Me tab: "First Klonk · Honk, Hilde!", 1 star, LVL 2). Logcat: `bundled widget for https://honk-hilde.widgets.datanauten.de in marcade_widget/honk_hilde`, no `blocked GET`, `send_event` for van/place/mover/hello answered, `io.marcade.medal` + `io.marcade.progress {stars 0→1, level 1}` sent |

Screenshots: `e2e/results/apk-01…15-*.png` (gitignored). `apk-07-drag-stuck-before-fix.png` shows the bug fixed below, and `apk-12…14` show the same moves working after the fix.

**Bug found and fixed on the emulator** (commit `fdbfabd`, "drag: capture the pointer on <body>…"). On a phone, every drag froze after its first move and left the piece image stuck on screen. Cause: `Drag.start()` clears the selection, which re-rendered the tray and detached the button the touch was implicitly captured to, so Chrome stopped delivering `pointermove`/`pointerup` to `window`. The desktop Playwright tests use a mouse, which is not implicitly captured, so they never saw it. The fix captures the pointer on `document.body`, skips the re-render when the selection is already empty, and cleans up a leftover image.

## 4. Open issues

- [ ] **Marcade app host, "Continue" after a cold start:** opening the game from the Arcade's CONTINUE card right after the app (re)started loaded the widget, but the host never sent its `capabilities` request, so the game showed "This chat app can't run game widgets yet" (`apk-10-continue-no-driver.png`). Going back and opening it from the shelf card → Play worked at once, with the same room and van. This looks like a race in the Android host (`marcade-cabinet-android`, not this repo) and probably hits every game. Not investigated further.
- [ ] **Two taps to start a van:** "Let's pack!" on the home leads to a second "No van yet" card with "Start a van". On a first visit with no van, the home button could start the van directly.
- [ ] **No automated touch-drag test:** the drag fix was checked by hand on the emulator only. A Playwright test with touch input (`hasTouch` + CDP `Input.dispatchTouchEvent`) would keep it fixed.
- [ ] **Bunkerfunk is in `app.json` but was not bundled in this local build** (no `-Pmarcade.widgetDist.bunkerfunk`, as instructed). Gradle warned that it loads from the network. CI bundles it.
- [ ] The `widgetUrl` host `honk-hilde.widgets.datanauten.de` is a placeholder (no hosting/DNS yet). The APK serves it from its assets, but Element Web cannot load it until it is hosted.
- [ ] GAME.md §6.3 still lists the `place` notification rule. It is not in the manifest (see §2). Align GAME.md when the host gets rate limiting, or drop the rule there too.

## 5. Not tested

- A group with a second account (two players in one van on Android, the medal card in a group chat, the challenge chat card).
- The single-game APK (`-Pmarcade.game=honk_hilde`) and its provisioning of `@honk_hilde_*` accounts (needs the provisioner redeploy).
- `tools/build-widget-bundle.sh honk_hilde` from `bundle.git` (the repo does not exist yet). The APK was built from the local `apps/widget/dist` of commit `fdbfabd`.
- Day rollover, Pfeffer's night move, straps, Ferdl, the honk/second-trip ending on the device. These are covered by unit tests and the local e2e with the clock shift, not on Android.
- German UI on the device (covered by the `sizes` e2e project in the browser, not run again this time). The `element` e2e project (real Element, needs `.accounts.json`).
- Release signing, CI, iOS, Element Web/Desktop hosting.

## 6. Steps that need the owner

1. Create the GitHub repo `yncyrydybyl/honk_hilde` and push this repo's history. Then `bundle.git`/`bundle.rev` in both `game.json` copies are real (change `bundle.git` if you pick another name).
2. If the repo is private: a read-only deploy key on it, plus the secret `GAME_DEPLOY_KEY_HONK_HILDE` in `marcade-cabinet-android`. If it is public, CI fetches it over HTTPS and the env line in the workflow is harmless.
3. Review and commit the uncommitted cabinet changes in `marcade-cabinet` (games/honk_hilde, docs, provisioner test) and `marcade-cabinet-android` (marcade/games/honk_hilde, app.json, workflow). Then push the Android branch (`git push --no-verify cabinet HEAD:main`, never `fork`) and let CI build. A `v*` tag releases to players.
4. Redeploy the provisioner with `games/honk_hilde` (join links `/_cabinet/join/honk_hilde/…`, the game space `#honk_hilde:marcade.app`, the single-game APK's accounts). The Marcade app plays the game without it.
5. Hosting/DNS for `https://honk-hilde.widgets.datanauten.de/`, and if wanted a catalog entry in the marcade-store (never run `build:store`).
6. Look at the host "Continue" race in §4.

`bundle.rev` in both manifests = the HEAD of this repo when this report was committed. The widget code is identical to `fdbfabd`, which the tested APK was built from (later commits change docs only).
