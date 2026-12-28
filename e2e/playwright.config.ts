/**
 * Honk, Hilde! e2e (standalone npm project, run from e2e/ after `npm run build -w @honkhilde/widget`).
 *
 *   npx playwright test --project=local     # two local tabs (?mode=local): place, notes, race, whole van, reload, late join
 *   npx playwright test --project=touch     # phone touch drag (CDP touch events), no stuck image
 *   npx playwright test --project=sizes     # 380x700, 360x640, 390x844, 1280x720 in EN and DE
 *   npx playwright test --project=element   # real Element, 2 players, plain + E2EE (needs e2e/.accounts.json)
 *
 * The local and sizes projects use the built dist/ with its CSP sent as a header, so CSP
 * violations show up here. HEADED=1 to watch.
 */
import { defineConfig, devices } from "@playwright/test";

/** Own ports; override with HH_LOCAL_PORT / HH_HTTPS_PORT when another run uses them. */
export const LOCAL_PORT = Number(process.env.HH_LOCAL_PORT ?? 4437);
export const HTTPS_PORT = Number(process.env.HH_HTTPS_PORT ?? 8457);

const argv = process.argv.join(" ");
const picked = [...argv.matchAll(/--project[= ](\S+)/g)].map((m) => m[1]);
const wants = (p: string) => picked.length === 0 || picked.includes(p);
const headless = !process.env.HEADED;
const NO_THROTTLE = ["--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"];

const servers = [];
if (wants("local") || wants("sizes") || wants("touch")) {
  servers.push({ command: `node lib/serve.ts --port ${LOCAL_PORT} --csp`, url: `http://localhost:${LOCAL_PORT}/healthz`, reuseExistingServer: false });
}
if (wants("element")) {
  servers.push({ command: `node lib/serve.ts --port ${HTTPS_PORT} --https --csp`, url: `https://localhost:${HTTPS_PORT}/healthz`, ignoreHTTPSErrors: true, reuseExistingServer: false });
}

export default defineConfig({
  testDir: "tests",
  outputDir: "test-results",
  timeout: 240_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"], ["html", { outputFolder: "playwright-report", open: "never" }]],
  use: { screenshot: "only-on-failure", trace: "retain-on-failure", ignoreHTTPSErrors: true, actionTimeout: 15_000 },
  webServer: servers,
  projects: [
    {
      name: "local",
      testMatch: /local\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"], viewport: { width: 390, height: 760 }, baseURL: `http://localhost:${LOCAL_PORT}/`,
        launchOptions: { headless, args: NO_THROTTLE },
      },
    },
    {
      name: "sizes",
      testMatch: /sizes\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${LOCAL_PORT}/`, launchOptions: { headless } },
    },
    {
      name: "touch",
      testMatch: /touch\.spec\.ts/,
      use: { ...devices["Pixel 7"], baseURL: `http://localhost:${LOCAL_PORT}/`, launchOptions: { headless } },
    },
    {
      name: "element",
      testMatch: /element\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 }, baseURL: process.env.HONKHILDE_URL ?? `https://localhost:${HTTPS_PORT}/`,
        launchOptions: { headless, args: [...NO_THROTTLE, "--ignore-certificate-errors"] },
      },
    },
  ],
});
