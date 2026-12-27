# Honk, Hilde! e2e

Standalone Playwright project. Build the widget first, then run from this folder:

```
npm run build -w @honkhilde/widget     # in the repo root
cd e2e && npm install
npx playwright test --project=local    # two local tabs: place by tap, note, race to the Curb, whole van with the clock shift, reload, late join
npx playwright test --project=sizes    # 380x700, 360x640, 390x844, 1280x720 in EN and DE
npx playwright test --project=element  # real Element, plain + E2EE; needs e2e/.accounts.json (see lib/element.ts), skipped without it
```

`lib/serve.ts` serves `apps/widget/dist` with the build's CSP as a header, so CSP violations fail
the run. Screenshots go to `results/` (gitignored). `HEADED=1` shows the browser.
