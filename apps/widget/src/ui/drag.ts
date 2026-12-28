/**
 * Dragging a piece from the tray or the Curb into the van. The dragged piece floats about 1.5
 * cells above the finger (so the thumb never hides it), snaps to the grid, and the renderer shows
 * a green or red ghost plus the lines that would strap. A tap without moving selects the piece;
 * a tap on a cell then drops it there (for players who find dragging hard).
 */
import { cellsAt, fits, linesIf, PIECES, type PieceKind, type Src, type VanState } from "@honkhilde/sim";
import { sfx } from "../audio";
import type { VanView } from "../render/van";
import { reduced } from "./motion";

export const THUMB_CELLS = 1.5;
const START_PX = 6;

export interface DragHost {
  view: () => VanView | null;
  st: () => VanState | null;
  /** may this source be used right now (slot unused, curb allowance left)? */
  usable: (src: Src) => boolean;
  drop: (src: Src, x: number, y: number) => void;
  /** a piece was tapped (selected) or the selection was cleared */
  select: (sel: { src: Src; kind: PieceKind } | null) => void;
}

/** Where a piece whose image top-left is at fractional cell (fx, fy) snaps to. */
export function snap(kind: PieceKind, fx: number, fy: number): { x: number; y: number } {
  const d = PIECES[kind];
  return { x: Math.max(-d.w, Math.min(8, Math.round(fx))), y: Math.max(-d.h, Math.min(8, Math.round(fy))) };
}

/** Anchor for a tap on cell (cx, cy): the piece centred on it, kept inside the van. */
export function tapAnchor(kind: PieceKind, cx: number, cy: number): { x: number; y: number } {
  const d = PIECES[kind];
  return { x: Math.max(0, Math.min(8 - d.w, cx - Math.floor((d.w - 1) / 2))), y: Math.max(0, Math.min(8 - d.h, cy - Math.floor((d.h - 1) / 2))) };
}

export function preview(st: VanState, kind: PieceKind, x: number, y: number) {
  const cells = cellsAt(kind, x, y);
  const ok = !!cells && fits(st, kind, x, y);
  return { ok, lines: ok && cells ? linesIf(st, cells) : [], inside: !!cells };
}

export class Drag {
  private cur: { src: Src; kind: PieceKind; el: HTMLElement; img: HTMLImageElement | null; x0: number; y0: number; on: boolean; pid: number; at: { x: number; y: number } | null } | null = null;

  constructor(private host: DragHost) {
    window.addEventListener("pointermove", (e) => this.move(e), { passive: false });
    window.addEventListener("pointerup", (e) => this.up(e));
    window.addEventListener("pointercancel", () => this.cancel());
  }

  /** Bind a tray / Curb element. `icon` is the piece image URL. */
  bind(el: HTMLElement, src: Src, kind: PieceKind, icon: string) {
    el.addEventListener("pointerdown", (e) => {
      if (!this.host.usable(src) || e.button > 0) return;
      e.preventDefault();
      if (this.cur) this.cancel(); // a drag whose pointerup never came: drop its leftover image
      this.cur = { src, kind, el, img: null, x0: e.clientX, y0: e.clientY, on: false, pid: e.pointerId, at: null };
      (this.cur as { icon?: string }).icon = icon;
      // A touch is implicitly captured by the element it started on. The tray and the Curb are
      // re-rendered during a drag (selection cleared, room events), which detaches that element,
      // and Chrome then stops delivering this pointer's moves and pointerup to window, leaving a
      // stuck image on phones. Capture on <body>, which is never replaced.
      try { document.body.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    });
  }

  private start() {
    const c = this.cur!;
    const v = this.host.view();
    const cell = v?.cellPx() ?? 40;
    const d = PIECES[c.kind];
    const img = document.createElement("img");
    img.className = "drag-img";
    img.src = (c as { icon?: string }).icon ?? "";
    img.alt = "";
    img.style.width = `${d.w * cell}px`;
    img.style.height = `${d.h * cell}px`;
    document.body.appendChild(img);
    c.img = img;
    c.on = true;
    c.el.classList.add("lifted");
    this.host.select(null);
    sfx("pickup");
  }

  private move(e: PointerEvent) {
    const c = this.cur;
    if (!c || e.pointerId !== c.pid) return;
    if (!c.on) {
      if (Math.hypot(e.clientX - c.x0, e.clientY - c.y0) < START_PX) return;
      this.start();
    }
    e.preventDefault();
    const v = this.host.view(), st = this.host.st();
    const cell = v?.cellPx() ?? 40;
    const d = PIECES[c.kind];
    // the image floats above the finger: its bottom edge 1.5 cells over the touch point
    const left = e.clientX - (d.w * cell) / 2;
    const top = e.clientY - THUMB_CELLS * cell - d.h * cell;
    c.img!.style.transform = `translate(${left}px, ${top}px)`;
    if (!v || !st) return;
    const p = v.cellFromClient(left, top);
    const near = p.fx > -d.w && p.fy > -d.h && p.fx < 8 && p.fy < 8;
    if (!near) { c.at = null; v.setGhost(null); c.img!.classList.remove("over"); return; }
    const a = snap(c.kind, p.fx, p.fy);
    const pv = preview(st, c.kind, a.x, a.y);
    c.at = pv.ok ? a : null;
    c.img!.classList.toggle("over", true);
    c.img!.classList.toggle("bad", !pv.ok);
    v.setGhost(pv.inside ? { kind: c.kind, x: a.x, y: a.y, ok: pv.ok, lines: pv.lines } : null);
  }

  private up(e: PointerEvent) {
    const c = this.cur;
    if (!c || e.pointerId !== c.pid) return;
    this.cur = null;
    c.el.classList.remove("lifted");
    const v = this.host.view();
    v?.setGhost(null);
    if (!c.on) {
      // a tap: select this piece (tap a cell next)
      this.host.select({ src: c.src, kind: c.kind });
      sfx("click");
      return;
    }
    const img = c.img!;
    if (c.at) {
      img.remove();
      this.host.drop(c.src, c.at.x, c.at.y);
      return;
    }
    // nothing there: the piece flies back to where it came from
    if (img.classList.contains("over")) sfx("nope");
    if (!c.el.isConnected) { img.remove(); return; } // the tray was re-rendered meanwhile
    const r = c.el.getBoundingClientRect();
    img.classList.add("back");
    img.style.transform = `translate(${r.left}px, ${r.top}px) scale(.6)`;
    setTimeout(() => img.remove(), reduced() ? 0 : 260);
  }

  cancel() {
    const c = this.cur;
    this.cur = null;
    c?.img?.remove();
    c?.el.classList.remove("lifted");
    this.host.view()?.setGhost(null);
  }
}
