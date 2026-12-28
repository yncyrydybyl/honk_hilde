/**
 * Touch drag on a phone (hasTouch, real CDP touch events). A touch is implicitly captured by the
 * element it starts on; the tray re-renders when a drag starts, which used to detach that element,
 * so Chrome stopped sending moves and the pointerup and the piece image stayed stuck on screen
 * (fixed in fdbfabd, found on the emulator). Mouse drags never showed it, so this spec uses touch.
 *
 * Headless desktop Chromium keeps delivering the moves even when the slot is detached, so it does
 * not reproduce the stuck image itself. The spec therefore also checks the fix directly: every
 * touch drag must be captured on <body> (gotpointercapture), and a drop must still work with a
 * tray re-render in the middle of the drag.
 */
import { test, expect } from "@playwright/test";
import { collectErrors, expectClean } from "../lib/hh";

/* eslint-disable @typescript-eslint/no-explicit-any */
test("touch drag from the tray drops the piece and leaves no stuck image", async ({ page }) => {
  const errs = collectErrors(page);
  await page.goto("?mode=local&name=T&lang=en");
  await page.getByTestId("btn-practice").click();
  await page.waitForFunction(() => (window as any).honkhilde?.app?.view?.cellPx?.() > 0);
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    const w = window as any;
    w.__bodyCaptures = 0;
    document.body.addEventListener("gotpointercapture", (e) => { if (e.pointerType === "touch" && e.target === document.body) w.__bodyCaptures++; });
  });
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x: number, y: number) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }] });

  for (let round = 0; round < 3; round++) {
    // a slot that is still in the tray, and a spot where its piece fits
    const plan = await page.evaluate(() => {
      const { app, sim } = (window as any).honkhilde;
      const g = app.game, st = g.st(), v = app.view;
      const p = g.placeable().find((q: any) => "slot" in q.src);
      if (!p) return null;
      const spot = (sim.fitsWhere(st, p.kind) as [number, number][])[0];
      if (!spot) return null;
      const cells: number[] = sim.cellsAt(p.kind, 0, 0);
      const w = Math.max(...cells.map((c) => c % 8)) + 1, h = Math.max(...cells.map((c) => Math.floor(c / 8))) + 1;
      const cell = v.cellPx(), c0 = v.clientOf(spot[1] * 8 + spot[0]);
      // drag.ts floats the image 1.5 cells above the finger, centred: aim its top-left at the spot
      const left = c0.x - cell / 2, top = c0.y - cell / 2;
      const pieces = Object.values(st.pieces).filter((q: any) => q.cells.length).length;
      return { slot: p.src.slot as number, kind: p.kind as string, to: { x: left + (w * cell) / 2, y: top + (1.5 + h) * cell }, pieces };
    });
    if (!plan) break;
    const box = (await page.getByTestId(`slot-${plan.slot}`).boundingBox())!;
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await touch("touchStart", from.x, from.y);
    for (let i = 1; i <= 12; i++) {
      await touch("touchMove", from.x + ((plan.to.x - from.x) * i) / 12, from.y + ((plan.to.y - from.y) * i) / 12);
      await page.waitForTimeout(16);
      // a room event re-renders the tray mid-drag (detaches the slot the touch started on)
      if (i === 4) await page.evaluate(() => (window as any).honkhilde.app.renderPanel());
    }
    // mid-drag: the floating image follows the finger
    await expect(page.locator(".drag-img")).toHaveCount(1);
    expect(await page.evaluate(() => (window as any).__bodyCaptures), "the touch is captured on <body>").toBe(round + 1);
    await touch("touchEnd", plan.to.x, plan.to.y);
    await expect.poll(() => page.evaluate(() => {
      const st = (window as any).honkhilde.app.game.st();
      return Object.values(st.pieces).filter((q: any) => q.cells.length).length;
    }), { message: `round ${round}: the touch drop placed the ${plan.kind}` }).toBeGreaterThan(plan.pieces);
    await expect(page.locator(".drag-img"), "no stuck drag image").toHaveCount(0);
    await page.waitForTimeout(300);
  }
  await page.screenshot({ path: "results/touch-01-dropped.png" });
  expectClean([errs], "touch");
});
