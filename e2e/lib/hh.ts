/**
 * Helpers for the Honk, Hilde! specs. The widget exposes a read-mostly test hook,
 * `window.honkhilde = { store, app, clock, sim }` (apps/widget/src/main.ts).
 */
import { expect, type Frame, type Page } from "@playwright/test";

export type Target = Page | Frame;
export const DAY = 86_400_000;

/** Console errors, page errors and CSP violations of one page. */
export interface Errs { console: string[]; page: string[]; csp: string[] }

export function collectErrors(page: Page): Errs {
  const e: Errs = { console: [], page: [], csp: [] };
  page.on("console", (m) => {
    const s = m.text();
    if (s.startsWith("[csp]")) e.csp.push(s);
    else if (m.type() === "error") e.console.push(s);
  });
  page.on("pageerror", (x) => e.page.push(String(x)));
  // CSP violations of the page and of every frame (the widget inside Element)
  void page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (v) => console.log(`[csp] ${v.violatedDirective} ${v.blockedURI} @ ${location.origin}`));
  });
  return e;
}

export function expectClean(errs: Errs[], label = "") {
  expect(errs.flatMap((e) => e.csp), `${label} CSP violations`).toEqual([]);
  expect(errs.flatMap((e) => e.page), `${label} uncaught errors`).toEqual([]);
  // the widget's own logged errors all start with [honkhilde]
  expect(errs.flatMap((e) => e.console.filter((s) => s.includes("[honkhilde]"))), `${label} widget errors`).toEqual([]);
}

/** Open the widget and wait until the store has loaded. */
export async function open(page: Page, query: string) {
  await page.goto(query);
  await waitLoaded(page);
}

export async function waitLoaded(t: Target, timeout = 30_000) {
  await t.waitForFunction(() => {
    const w = window as unknown as { honkhilde?: { store: { loaded: boolean } } };
    return !!w.honkhilde?.store.loaded;
  }, undefined, { timeout });
}

export interface Piece { uid: number; kind: string; cells: number[]; by: string }
export interface Snap {
  me: string; van: string | null; day: number; ended: string | null; pending: number; settled: boolean;
  pieces: Piece[]; curb: { id: string; kind: string; from?: string }[]; tower: number; packed: number; list: number;
  notes: { by: string; cells: number[]; text?: string; preset?: string; want?: string }[];
  tp: Record<string, number>;
}

/** A plain summary of the room van as this tab sees it. */
export function snap(t: Target): Promise<Snap> {
  return t.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const s = (window as any).honkhilde.store;
    const st = s.rep?.st;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pieces = st ? Object.values(st.pieces).filter((p: any) => p.cells.length).map((p: any) => ({ uid: p.uid, kind: p.kind, cells: [...p.cells].sort((a: number, b: number) => a - b), by: p.by })) : [];
    return {
      me: s.me, van: s.van?.id ?? null, day: st?.day ?? -1, ended: st?.ended?.kind ?? null, pending: s.pendingCount(), settled: !!s.settled,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      pieces: pieces.sort((a: any, b: any) => a.uid - b.uid),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      curb: st ? st.curb.map((c: any) => ({ id: c.id, kind: c.kind, from: c.from })) : [],
      tower: st?.tower.length ?? 0,
      packed: st ? st.packed.filter(Boolean).length : 0,
      list: st?.list.length ?? 0,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      notes: st ? Object.values(st.notes).map((n: any) => ({ by: n.by, cells: n.cells, text: n.text, preset: n.preset, want: n.want })) : [],
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      tp: st ? Object.fromEntries(Object.entries(st.players).map(([k, v]: [string, any]) => [k, v.tp])) : {},
    };
  });
}

/** What both tabs must agree on (no pending, own-only fields left out). */
export const shared = (s: Snap) => JSON.stringify({ van: s.van, day: s.day, ended: s.ended, pieces: s.pieces, curb: s.curb, tower: s.tower, packed: s.packed, tp: s.tp });

export async function converged(tabs: Target[], label: string, timeout = 15_000) {
  await expect.poll(async () => {
    const ss = await Promise.all(tabs.map(snap));
    if (ss.some((s) => s.pending > 0)) return "pending";
    return new Set(ss.map(shared)).size === 1 ? "same" : "differ";
  }, { message: `${label}: tabs converge`, timeout }).toBe("same");
}

/**
 * The best placement for this tab: the piece and spot with the most strapped lines, then the most
 * filled neighbours (compact packing), then lower rows. null when nothing fits.
 */
export function bestMove(t: Target, trayOnly = false): Promise<{ src: unknown; kind: string; x: number; y: number; lines: number } | null> {
  return t.evaluate((trayOnly) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { store, sim } = (window as any).honkhilde;
    const st = store.rep?.st;
    if (!st || st.ended) return null;
    let best: { src: unknown; kind: string; x: number; y: number; lines: number; score: number } | null = null;
    for (const p of store.placeable()) {
      if (trayOnly && !("slot" in p.src)) continue;
      for (const [x, y] of sim.fitsWhere(st, p.kind) as [number, number][]) {
        const cells: number[] = sim.cellsAt(p.kind, x, y);
        const lines = sim.linesIf(st, cells).length;
        const set = new Set(cells);
        let touch = 0;
        for (const i of cells) {
          const cx = i % 8, cy = Math.floor(i / 8);
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = cx + dx, ny = cy + dy;
            if (nx < 0 || ny < 0 || nx > 7 || ny > 7) { touch++; continue; }
            const n = ny * 8 + nx;
            if (!set.has(n) && st.grid[n]) touch++;
          }
        }
        const score = lines * 1000 + touch * 10 + y;
        if (!best || score > best.score) best = { src: p.src, kind: p.kind, x, y, lines, score };
      }
    }
    return best;
  }, trayOnly);
}

export async function place(t: Target, m: { src: unknown; x: number; y: number }) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return t.evaluate((m) => (window as any).honkhilde.store.place(m.src, m.x, m.y), m);
}

/** Place everything this tab can place today (best moves first). Returns the number placed. */
export async function playDay(t: Target, max = 12): Promise<number> {
  let n = 0;
  for (; n < max; n++) {
    const m = await bestMove(t);
    if (!m) break;
    await place(t, m);
    await t.waitForFunction(() => (window as unknown as { honkhilde: { store: { pendingCount(): number } } }).honkhilde.store.pendingCount() === 0);
  }
  return n;
}

/** Move the dev clock of every local tab (they must agree on "now"). */
export async function shiftClock(tabs: Page[], ms: number) {
  for (const p of tabs) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await p.evaluate((ms) => { const c = (window as any).honkhilde.clock; c.setShift(c.getShift() + ms); }, ms);
  }
}

/** Client point of a cell's centre on the van canvas. */
export function cellPoint(t: Target, cell: number): Promise<{ x: number; y: number }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return t.evaluate((c) => (window as any).honkhilde.app.view.clientOf(c), cell);
}

/** Every piece is drawn at an anchor that explains its cells (no stale anchor after a race). */
export function anchorProblems(t: Target): Promise<string[]> {
  return t.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { store, app, sim } = (window as any).honkhilde;
    const st = store.rep?.st, view = app.view;
    const out: string[] = [];
    if (!st || !view) return ["no state or view"];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const p of Object.values(st.pieces) as any[]) {
      if (!p.cells.length) continue;
      const a = view.anchors.get(p.uid);
      if (!a) { out.push(`uid ${p.uid}: no anchor`); continue; }
      const full: number[] | null = sim.cellsAt(p.kind, a.at[0], a.at[1]);
      if (!full && a.kind === p.kind) continue; // a cut piece anchored partly outside the van
      if (a.kind !== p.kind || !full || !p.cells.every((c: number) => full.includes(c))) out.push(`uid ${p.uid} ${p.kind} cells ${p.cells} drawn at ${a.kind}@${a.at}`);
    }
    return out;
  });
}
