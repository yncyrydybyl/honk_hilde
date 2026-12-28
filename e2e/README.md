# Honk, Hilde! e2e

Standalone Playwright project. Build the widget first, then run from this folder:

```
npm run build -w @honkhilde/widget     # in the repo root
cd e2e && npm install
npx playwright test --project=local    # two local tabs: place by tap, note, race to the Curb, whole van with the clock shift, reload, late join
npx playwright test --project=touch    # Pixel 7 touch drag (CDP touch events): captured on <body>, drop works across a tray re-render, no stuck image
npx playwright test --project=sizes    # 380x700, 360x640, 390x844, 1280x720 in EN and DE
npx playwright test --project=element  # real Element, plain + E2EE; needs e2e/.accounts.json (see lib/element.ts), skipped without it
```

`lib/serve.ts` serves `apps/widget/dist` with the build's CSP as a header, so CSP violations fail
the run. Ports: 4437 (http) and 8457 (https); set `HH_LOCAL_PORT` / `HH_HTTPS_PORT` to use others.
Screenshots go to `results/` (gitignored). `HEADED=1` shows the browser.
