/**
 * Two local tabs (?mode=local&name=A / &name=B) in one browser: they share a BroadcastChannel and
 * a localStorage log, like two players in a room. Served from dist/ with the CSP header.
 *
 * One story, in order: start a van, place by tap, pin a quick-pick note that the other tab can
 * read, a deliberate race that bounces B's piece to the Curb (both screens must draw the winner on
 * the real cells), then both play the whole van through with the dev clock shift until it leaves,
 * then a reload and a late joiner see the same van.
 */
import { test, expect, type Page } from "@playwright/test";
import { anchorProblems, bestMove, cellPoint, collectErrors, converged, DAY, expectClean, open, place, playDay, shiftClock, snap } from "../lib/hh";

const shot = (p: Page, name: string) => p.screenshot({ path: `results/${name}.png` });

test("two tabs play a whole van: tap, note, race to the Curb, clock shift, honk or trip, reload, late join", async ({ context }) => {
  test.setTimeout(300_000);
  const pa = await context.newPage(), pb = await context.newPage();
  const ea = collectErrors(pa), eb = collectErrors(pb);
  await open(pa, "?mode=local&name=A&lang=en");
  await open(pb, "?mode=local&name=B&lang=en");

  // --- A starts the van from the home screen with one tap
  await expect(pa.getByTestId("room-card")).toContainText("No van yet");
  // with no van yet the home button says "Start a van" and one tap starts it
  await expect(pa.getByTestId("btn-pack")).toHaveText("Start a van");
  await pa.getByTestId("btn-pack").click();
  await expect.poll(async () => (await snap(pa)).van).not.toBeNull();
  await pb.getByTestId("btn-pack").click();
  await expect.poll(async () => (await snap(pb)).van, { message: "B sees the van" }).toBe((await snap(pa)).van);
  await converged([pa, pb], "start");

  // progress goes to the (local stand-in) Marcade host on load and after changes, not only with toasts
  const progress = (p: Page) => p.evaluate(() => (window as unknown as { honkhilde: { store: { room: { reported: { action: string; data: { stars: number; level: number } }[] } } } })
    .honkhilde.store.room.reported.filter((r) => r.action === "io.marcade.progress").map((r) => r.data));
  await expect.poll(() => progress(pa)).not.toEqual([]);

  // --- A places a box by tapping its tray slot and then a cell
  const m = (await bestMove(pa, true))!;
  const slotIdx = (m.src as { slot?: number }).slot ?? 0;
  const kind = await pa.getByTestId(`slot-${slotIdx}`).getAttribute("data-kind");
  expect(kind).toBe(m.kind);
  await pa.getByTestId(`slot-${slotIdx}`).click();
  const w = await pa.evaluate((k) => { const s = (window as any).honkhilde.sim.cellsAt(k, 0, 0) as number[]; return { w: Math.max(...s.map((c) => c % 8)) + 1, h: Math.max(...s.map((c) => Math.floor(c / 8))) + 1 }; }, m.kind);
  const tap = await cellPoint(pa, (m.y + Math.floor((w.h - 1) / 2)) * 8 + m.x + Math.floor((w.w - 1) / 2));
  await pa.mouse.click(tap.x, tap.y);
  await expect.poll(async () => (await snap(pa)).pieces.length, { message: "A's tap placed a piece" }).toBeGreaterThan(0);
  await converged([pa, pb], "first placement");
  await shot(pa, "local-01-placed-A");

  // --- A pins a quick-pick note with a wish; B can read it on the board and by tapping it
  const free = await pa.evaluate(() => {
    const st = (window as any).honkhilde.store.rep.st;
    const cat = st.cat.mode === "van" ? st.cat.at : -1;
    for (const i of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]) if (!st.grid[i] && i !== cat) return i;
    return -1;
  });
  expect(free).toBeGreaterThanOrEqual(0);
  await pa.getByTestId("note-btn").click();
  const np = await cellPoint(pa, free);
  await pa.mouse.click(np.x, np.y);
  await pa.getByTestId("note-next").click();
  await pa.getByRole("button", { name: "Free for the sofa!" }).click();
  await pa.locator(".chip-btn.kind").first().click();
  await pa.getByTestId("note-pin").click();
  await expect.poll(async () => (await snap(pb)).notes.length, { message: "B gets A's note" }).toBe(1);
  const labels = () => pb.evaluate(() => (window as any).honkhilde.app.view.notesLabels.children.map((c: { text: string }) => c.text).join(" | "));
  await expect.poll(labels, { message: "B's board shows the note's words" }).toContain("Free for the sofa!");
  expect(await labels()).toContain("wants:");
  const bp = await cellPoint(pb, free);
  await pb.mouse.click(bp.x, bp.y);
  await expect(pb.locator(".toast").last()).toContainText("A: Free for the sofa!");
  await shot(pb, "local-02-note-B");

  // --- the race: B does not hear A for a moment, both drop on overlapping cells, A was first
  await converged([pa, pb], "before race");
  const race = await pa.evaluate(() => {
    const { store, sim } = (window as any).honkhilde;
    const st = store.rep.st;
    return { st: null, a: store.placeable(), grid: st.grid };
  });
  const bPlaceable = await pb.evaluate(() => (window as any).honkhilde.store.placeable());
  const plan = await pa.evaluate(({ a, b }) => {
    const { store, sim } = (window as any).honkhilde;
    const st = store.rep.st;
    for (const pa of a) for (const [ax, ay] of sim.fitsWhere(st, pa.kind) as [number, number][]) {
      const ca: number[] = sim.cellsAt(pa.kind, ax, ay);
      if (sim.linesIf(st, ca).length) continue; // keep it simple: no strap in the race
      for (const pb of b) for (const [bx, by] of sim.fitsWhere(st, pb.kind) as [number, number][]) {
        const cb: number[] = sim.cellsAt(pb.kind, bx, by);
        if (sim.linesIf(st, cb).length || !cb.some((c) => ca.includes(c))) continue;
        if (ax === bx && ay === by && pa.kind === pb.kind) continue;
        return { a: { src: pa.src, x: ax, y: ay, kind: pa.kind, cells: ca }, b: { src: pb.src, x: bx, y: by, kind: pb.kind, cells: cb } };
      }
    }
    return null;
  }, { a: race.a, b: bPlaceable });
  expect(plan, "a race spot exists").not.toBeNull();
  await pb.evaluate(() => {
    const r = (window as any).honkhilde.store.room;
    r.__h = r.ch.onmessage; r.__buf = [];
    r.ch.onmessage = (m: MessageEvent) => r.__buf.push(m);
  });
  await place(pa, plan!.a);
  await pa.waitForTimeout(50);
  await place(pb, plan!.b);
  await pb.evaluate(() => {
    const r = (window as any).honkhilde.store.room;
    r.ch.onmessage = r.__h;
    for (const m of r.__buf) r.__h(m);
  });
  await converged([pa, pb], "after race");
  const after = await snap(pb);
  const winner = after.pieces.find((p) => plan!.a.cells.every((c: number) => p.cells.includes(c)));
  expect(winner?.by, "A's piece holds the cells").toBe(after.me.replace("@b:", "@a:"));
  expect(after.curb.some((c) => c.from === after.me), "B's bounced piece waits on the Curb").toBe(true);
  await expect(pb.locator(".toast.warn").last()).toBeVisible();
  // once the animations are through, both boards match the real one
  await expect.poll(() => anchorProblems(pb), { message: "B draws every piece on its real cells" }).toEqual([]);
  await expect.poll(() => anchorProblems(pa), { message: "A draws every piece on its real cells" }).toEqual([]);
  await shot(pa, "local-03-race-A");
  await shot(pb, "local-03-race-B");

  // --- play the whole van: each day both place what they can, then the clock moves a day on
  let days = 0;
  while (!(await snap(pa)).ended && days < 12) {
    await playDay(pa);
    await playDay(pb);
    await converged([pa, pb], `day ${days}`);
    if ((await snap(pa)).ended) break;
    if (days === 2) { await shot(pa, "local-04-midgame-A"); await expect.poll(() => anchorProblems(pb), { message: "B's board matches mid-game" }).toEqual([]); }
    await shiftClock([pa, pb], DAY);
    days++;
    await expect.poll(async () => (await snap(pa)).day, { message: `rollover to day ${days}` }).toBeGreaterThanOrEqual(days);
  }
  const end = await snap(pa);
  expect(end.ended, "the van left (honk or second trip)").not.toBeNull();
  await converged([pa, pb], "end");
  for (const p of [pa, pb]) {
    await expect(p.getByTestId(`end-${end.ended}`)).toBeVisible({ timeout: 20_000 });
    await expect(p.locator(".hud")).not.toContainText("Last day");
    await expect(p.getByTestId("tray")).toContainText("This van has left");
  }
  await expect(pa.getByTestId(`end-${end.ended}`)).not.toContainText("piece(s)");
  await shot(pa, "local-05-end-A");
  await shot(pb, "local-05-end-B");
  const prog = await progress(pa);
  expect(prog.length, "progress was reported more than once").toBeGreaterThan(1);

  // --- reload and a late joiner see the same van
  await pb.reload();
  await open(pb, "?mode=local&name=B&lang=en");
  const pc = await context.newPage();
  const ec = collectErrors(pc);
  await open(pc, "?mode=local&name=C&lang=de");
  await pc.getByTestId("btn-pack").click();
  await converged([pa, pb, pc], "reload + late join");
  await expect(pc.getByTestId(`end-${end.ended}`)).toBeVisible({ timeout: 20_000 });
  await expect(pc.getByTestId(`end-${end.ended}`)).not.toContainText("Du hat");
  await shot(pc, "local-06-late-join-C-de");

  expectClean([ea, eb, ec]);
});
