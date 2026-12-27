/**
 * Real Element Web, 2 players, a plain and an E2EE room: start or join the van, place, a race to
 * the Curb, reload, and a late joiner (carol). No uncaught widget errors and no CSP violations.
 * Needs e2e/.accounts.json (see lib/element.ts); skipped without it.
 */
import { test, expect, type Frame } from "@playwright/test";
import { addWidget, approveWidget, hasAccounts, loadAccounts, login, openRoom, userPage, widgetFrame, widgetUrl } from "../lib/element";
import { bestMove, collectErrors, converged, expectClean, place, playDay, snap, waitLoaded } from "../lib/hh";

test.skip(!hasAccounts(), "no e2e/.accounts.json: real Element run not configured");

for (const kind of ["plain", "e2ee"] as const) {
  test(`Element ${kind}: two players place, race, reload, late join`, async ({ browser, baseURL }) => {
    test.setTimeout(420_000);
    const acc = loadAccounts();
    const roomId = acc.rooms[kind];
    const id = `honkhilde-e2e-${kind}`;
    await addWidget(acc, acc.users.alice, roomId, { id, name: "Honk, Hilde!", url: widgetUrl(baseURL!) });

    const seat = async (who: "alice" | "bob" | "carol") => {
      const { ctx, page } = await userPage(browser);
      const errs = collectErrors(page);
      await login(page, acc, acc.users[who]);
      await openRoom(page, acc, roomId);
      const frame = await widgetFrame(page, baseURL!);
      await approveWidget(page);
      await waitLoaded(frame, 90_000);
      expect(await frame.evaluate(() => (window as any).honkhilde.store.room.mode)).toBe("matrix");
      return { ctx, page, errs, frame };
    };
    const a = await seat("alice"), b = await seat("bob");
    const fa = (): Frame => a.frame, fb = (): Frame => b.frame;

    // a van: start one if there is none (or the last one ended)
    await fa().getByTestId("btn-pack").click();
    if (await fa().getByTestId("btn-start").isVisible({ timeout: 5000 }).catch(() => false)) await fa().getByTestId("btn-start").click();
    if (await fa().getByTestId("btn-next-van").isVisible({ timeout: 3000 }).catch(() => false)) await fa().getByTestId("btn-next-van").click();
    await expect.poll(async () => (await snap(fa())).van, { timeout: 60_000 }).not.toBeNull();
    await fb().getByTestId("btn-pack").click();
    await converged([fa(), fb()], "start", 60_000);

    // place, then a natural race: both drop their best move at the same moment
    await playDay(fa(), 1);
    await converged([fa(), fb()], "first move", 60_000);
    const [ma, mb] = await Promise.all([bestMove(fa()), bestMove(fb())]);
    await Promise.all([ma && place(fa(), ma), mb && place(fb(), mb)]);
    await converged([fa(), fb()], "race", 60_000);

    // reload bob's Element, then carol joins late
    await b.page.reload();
    b.frame = await widgetFrame(b.page, baseURL!);
    await waitLoaded(b.frame, 90_000);
    await fb().getByTestId("btn-pack").click();
    const c = await seat("carol");
    await c.frame.getByTestId("btn-pack").click();
    await converged([fa(), fb(), c.frame], "reload + late join", 90_000);

    for (const s of [a, b, c]) await s.ctx.close();
    expectClean([a.errs, b.errs, c.errs], `Element ${kind}`);
  });
}
