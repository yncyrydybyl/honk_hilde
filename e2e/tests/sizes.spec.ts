/**
 * Layout at the sizes GAME.md §8 names (380x700 design size, 360x640 must work, 1280x720
 * landscape) plus a modern phone. Practice Move (solo, no room needed) in EN and DE:
 * - the van grid stays usable (cell size floor per size), with a margin to the bottom edge
 * - header and action buttons are at least 48 px
 * - nothing sticks out sideways
 * - landscape: the street strip spans the whole width and the side panel starts under it
 */
import { test, expect } from "@playwright/test";
import { collectErrors, expectClean } from "../lib/hh";

const SIZES = [
  { name: "380x700", width: 380, height: 700, minCell: 36 },
  { name: "360x640", width: 360, height: 640, minCell: 32 },
  { name: "390x844", width: 390, height: 844, minCell: 40 },
  { name: "1280x720", width: 1280, height: 720, minCell: 50 },
];

for (const s of SIZES) for (const lang of ["en", "de"]) {
  test(`${s.name} ${lang}: van, tap targets, margins`, async ({ page }) => {
    const errs = collectErrors(page);
    await page.setViewportSize({ width: s.width, height: s.height });
    await page.goto(`?mode=local&name=S&lang=${lang}`);
    await page.getByTestId("btn-practice").click();
    await page.waitForFunction(() => (window as any).honkhilde?.app?.view?.cellPx?.() > 0);
    await page.waitForTimeout(600);
    await page.screenshot({ path: `results/size-${s.name}-${lang}.png` });

    const m = await page.evaluate(() => {
      const v = (window as any).honkhilde.app.view;
      const r = (el: Element | null) => (el ? el.getBoundingClientRect().toJSON() : null);
      const canvas = v.app.canvas as HTMLCanvasElement;
      const cr = canvas.getBoundingClientRect();
      const btns = [...document.querySelectorAll(".hud button, .actions button, .home .top button")]
        .filter((b) => (b as HTMLElement).offsetParent !== null)
        .map((b) => ({ label: b.getAttribute("aria-label") ?? b.textContent ?? "", w: b.getBoundingClientRect().width, h: b.getBoundingClientRect().height }));
      const wide = [...document.querySelectorAll("#ui *")].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && (b.right > innerWidth + 1 || b.left < -1); })
        .filter((e) => !e.closest(".curb-row")).map((e) => e.className || e.tagName).slice(0, 5);
      return {
        cell: v.cellPx(), gridBottom: cr.top + v.gy + v.gsize, gridRight: cr.left + v.gx + v.gsize, gridLeft: cr.left + v.gx,
        streetW: v.W, streetH: v.sh, canvas: cr.toJSON(), side: r(document.querySelector(".side")), main: r(document.querySelector(".main")),
        btns, wide, vh: innerHeight,
        // piece pictures stay inside their tray slot / Curb button
        spill: [...document.querySelectorAll(".slot img, .curb-item img")].map((img) => {
          const a = img.getBoundingClientRect(), b = img.closest("button")!.getBoundingClientRect();
          return a.top < b.top - 1 || a.bottom > b.bottom + 1 ? (img.closest("button") as HTMLElement).dataset.kind ?? "?" : "";
        }).filter(Boolean),
      };
    });
    console.log(s.name, lang, JSON.stringify({ cell: m.cell.toFixed(1), streetW: m.streetW, side: m.side, gridBottom: m.gridBottom }));
    expect(m.cell, "cell size").toBeGreaterThanOrEqual(s.minCell);
    expect(m.vh - m.gridBottom, "margin under the van grid").toBeGreaterThanOrEqual(8);
    for (const b of m.btns) {
      expect(b.w, `${b.label} width`).toBeGreaterThanOrEqual(48);
      expect(b.h, `${b.label} height`).toBeGreaterThanOrEqual(48);
    }
    expect(m.wide, "nothing sticks out sideways").toEqual([]);
    expect(m.spill, "pieces fit their slots").toEqual([]);
    if (s.width / s.height >= 1.25) {
      expect(m.streetW, "street strip spans the whole width").toBeGreaterThanOrEqual(m.main!.width - 1);
      expect(m.side!.top, "side panel starts under the street").toBeGreaterThanOrEqual(m.canvas.top + m.streetH - 1);
      expect(m.gridRight, "grid stays left of the side panel").toBeLessThanOrEqual(m.side!.left + 1);
    } else {
      expect(m.side!.top, "Curb and tray under the van").toBeGreaterThanOrEqual(m.gridBottom - 1);
    }

    // the home screen too
    await page.getByTestId("back").click();
    await page.screenshot({ path: `results/size-${s.name}-${lang}-home.png` });
    const home = await page.evaluate(() => [...document.querySelectorAll(".home button")].filter((b) => (b as HTMLElement).offsetParent !== null)
      .map((b) => ({ label: b.getAttribute("aria-label") ?? b.textContent ?? "", h: b.getBoundingClientRect().height })));
    for (const b of home) expect(b.h, `home: ${b.label}`).toBeGreaterThanOrEqual(44);
    expectClean([errs]);
  });
}
