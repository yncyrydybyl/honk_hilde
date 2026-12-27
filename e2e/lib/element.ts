/**
 * Real Element Web helpers for tests/element.spec.ts. Test accounts live only in
 * e2e/.accounts.json (gitignored, chmod 600; or HONKHILDE_ACCOUNTS=path) and are never printed:
 *
 *   { "homeserver": "https://matrix.example", "element": "https://element.example",
 *     "rooms": { "plain": "!a:example", "e2ee": "!b:example" },
 *     "users": { "alice": { "user_id", "localpart", "password", "access_token" }, "bob": {...}, "carol": {...} } }
 *
 * The widget is added to each room by a state event (no UI), pinned to the centre via
 * io.element.widgets.layout, and served from https://localhost with the dist CSP.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Browser, Frame, Page } from "@playwright/test";

export interface Account { user_id: string; localpart: string; password: string; access_token: string }
export interface Accounts { homeserver: string; element: string; rooms: { plain: string; e2ee: string }; users: Record<"alice" | "bob" | "carol", Account> }

const FILE = process.env.HONKHILDE_ACCOUNTS ?? join(dirname(fileURLToPath(import.meta.url)), "..", ".accounts.json");
export const hasAccounts = () => existsSync(FILE);
export const loadAccounts = (): Accounts => JSON.parse(readFileSync(FILE, "utf8")) as Accounts;

async function cs(acc: Accounts, user: Account, method: string, path: string, body?: unknown) {
  const res = await fetch(`${acc.homeserver}/_matrix/client/v3${path}`, {
    method, headers: { Authorization: `Bearer ${user.access_token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  // status only: the response may echo request details
  if (!res.ok) throw new Error(`${method} ${path.split("?")[0]} -> ${res.status}`);
  return res.json();
}

/** Add the widget to a room and pin it to the centre container. */
export async function addWidget(acc: Accounts, user: Account, roomId: string, o: { id: string; url: string; name: string }) {
  const r = encodeURIComponent(roomId);
  await cs(acc, user, "PUT", `/rooms/${r}/state/im.vector.modular.widgets/${encodeURIComponent(o.id)}`, {
    type: "m.custom", url: o.url, name: o.name, id: o.id, creatorUserId: user.user_id, waitForIframeLoad: true, data: { title: o.name },
  });
  await cs(acc, user, "PUT", `/rooms/${r}/state/io.element.widgets.layout/`, { widgets: { [o.id]: { container: "center", index: 0, width: 100, height: 100 } } });
}

/** URL template Element expands; Element appends widgetId and parentUrl itself. */
export const widgetUrl = (base: string) => base.replace(/\/?$/, "/") +
  "?widgetId=$matrix_widget_id&userId=$matrix_user_id&roomId=$matrix_room_id&displayName=$matrix_display_name" +
  "&clientId=$org.matrix.msc2873.client_id&theme=$org.matrix.msc2873.client_theme&clientLanguage=$org.matrix.msc2873.client_language";

/** Password login (classic form, or an OIDC page with username/password fields). */
export async function login(page: Page, acc: Accounts, user: Account) {
  await page.goto(`${acc.element}/#/login`, { waitUntil: "domcontentloaded" });
  const classic = page.locator("#mx_LoginForm_username, input[name=username]").first();
  if (!(await classic.isVisible({ timeout: 15_000 }).catch(() => false))) {
    await page.getByRole("button", { name: /continue|sign in/i }).first().click({ timeout: 20_000 }).catch(() => {});
  }
  await page.locator("#mx_LoginForm_username, input[name=username]").first().fill(user.localpart, { timeout: 30_000 });
  await page.locator("#mx_LoginForm_password, input[name=password]").first().fill(user.password);
  await page.locator('button[type=submit], input[type=submit]').first().click();
  const consent = page.getByRole("button", { name: /^(continue|allow)$/i }).first();
  if (await consent.isVisible({ timeout: 5000 }).catch(() => false)) await consent.click().catch(() => {});
  await page.waitForURL(new RegExp(new URL(acc.element).host.replace(/\./g, "\\.")), { timeout: 60_000 });
  // fresh devices: skip verification, dismiss toasts
  for (let i = 0; i < 20; i++) {
    const skip = page.locator('[aria-label="Skip verification for now"], .mx_CompleteSecurity_skip').first();
    if (await skip.isVisible({ timeout: 500 }).catch(() => false)) { await skip.click().catch(() => {}); continue; }
    const later = page.getByRole("button", { name: /verify later|not now|dismiss|later/i }).first();
    if (await later.isVisible({ timeout: 500 }).catch(() => false)) { await later.click().catch(() => {}); continue; }
    if (await page.locator(".mx_LeftPanel").first().isVisible({ timeout: 500 }).catch(() => false) && i > 4) break;
  }
}

export async function openRoom(page: Page, acc: Accounts, roomId: string) {
  await page.goto(`${acc.element}/#/room/${roomId}`, { waitUntil: "domcontentloaded" });
  await page.locator(".mx_RoomView").first().waitFor({ state: "visible", timeout: 60_000 });
}

/** Click through "Continue" on a widget someone else added and the capability prompt (with Remember). */
export async function approveWidget(page: Page, rounds = 4) {
  for (let r = 0; r < rounds; r++) {
    let clicked = false;
    for (const box of await page.locator(".mx_Dialog input[type=checkbox]:not(:checked)").all()) await box.check({ force: true }).catch(() => {});
    for (const rx of [/^continue$/i, /^approve$/i, /^allow$/i]) {
      const b = page.getByRole("button", { name: rx }).first();
      if (await b.isVisible({ timeout: 300 }).catch(() => false)) { await b.click().catch(() => {}); clicked = true; await page.waitForTimeout(400); }
    }
    if (!clicked && r > 0) break;
    await page.waitForTimeout(800);
  }
}

export async function widgetFrame(page: Page, base: string, timeout = 60_000): Promise<Frame> {
  const origin = new URL(base).origin;
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const f = page.frames().find((fr) => fr.url().startsWith(origin));
    if (f) return f;
    await approveWidget(page, 1);
    await page.waitForTimeout(500);
  }
  throw new Error(`widget frame ${origin} did not appear`);
}

export async function userPage(browser: Browser) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 900 } });
  return { ctx, page: await ctx.newPage() };
}
