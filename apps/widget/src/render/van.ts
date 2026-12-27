/**
 * The van renderer (PixiJS v8): the street strip (sky, Hilde's house, the van from the side with
 * the roof-rack tower, the movers' heads) and the open cargo area below it (plywood 8x8 grid,
 * pieces, Pfeffer, sticky notes, the drag ghost).
 *
 * It plays the engine's effects (`Fx` in the replay log) on top of the last shown state and then
 * syncs to the new state: a placement drops in and squashes, a strap zips tape across its lines,
 * the cells flash, the bundle flies up onto the roof and the tower wobbles. A jump (late events,
 * reload) syncs without replaying history. Damped springs (squash K≈380, tilt K≈260, damping ≈0.3)
 * add the character; reduced motion cuts tweens to ≤60 ms and stops idle life and wobble.
 */
import "pixi.js/unsafe-eval";
import { Application, Container, Graphics, Sprite, Text, Texture } from "pixi.js";
import { PIECES, type Fx, type LogEntry, type Mxid, type Note, type PieceKind, type VanState } from "@honkhilde/sim";
import {
  drawBundle, drawCat, drawFloor, drawHead, drawNote, drawPerson, drawPiece, drawStreet, drawVanSide,
  MOVER_COLORS, pieceColor, STRAP, TAPE, type CatPose, type Mood, type Who,
} from "../art/draw";
import { sfx } from "../audio";
import { reduced } from "../ui/motion";
import { anchorFits, anchorOf } from "./anchor";

export { anchorFits, anchorOf };

type Tw = { t0: number; dur: number; step: (k: number) => void; done?: () => void; ease: (k: number) => number };

const easeOut = (k: number) => 1 - (1 - k) ** 3;
const easeInOut = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
const easeFall = (k: number) => 0.4 * k + 0.6 * k * k;
const easeBack = (k: number) => { const c1 = 1.5, c3 = c1 + 1; return 1 + c3 * (k - 1) ** 3 + c1 * (k - 1) ** 2; };
const linear = (k: number) => k;

const DUR = { drop: 240, zip: 320, flash: 140, fly: 560, hop: 420, text: 900, ferdl: 520, wait: 90 };
const SQ_K = 380, SQ_D = 2 * 0.3 * Math.sqrt(380);
const TL_K = 260, TL_D = 2 * 0.28 * Math.sqrt(260);
const LONG_MS = 480;

export interface ViewInfo {
  me: Mxid;
  name: (uid: Mxid) => string;
  color: (uid: Mxid) => number;
  /** who moves in this van (Hilde, Gerda, ...) */
  who: Who;
  /** vans this room honked off (stickers on the van side) */
  stickers: number;
  /** the mover's name on the van's side */
  vanLabel: string;
  /** box label text (i18n) */
  label: (kind: PieceKind) => string | undefined;
  /** a sticky note's message (own text or the quick pick) and its wish, localised */
  note?: (n: Note) => { text: string; want: string };
}

export interface VanHandlers {
  onCellTap: (x: number, y: number) => void;
  onCellLong: (x: number, y: number) => void;
  /** a strap with 2+ lines (the hooray: the UI adds DOM confetti and a flash) */
  onHooray?: (lines: number) => void;
  /**
   * Landscape: CSS px on the right that the side panel covers below the street strip. The street
   * spans the whole width; the van grid is centred in what is left.
   */
  reserveRight?: () => number;
}

/** A piece sprite with its squash spring. */
interface PSprite { uid: number; sp: Sprite; key: string; x: number; y: number; q: number; vq: number; drop: number; a: number }

export class VanView {
  app = new Application();
  private root = new Container();
  private street = new Container();
  private streetBg = new Sprite();
  private vanBox = new Container();
  private vanSp = new Sprite();
  private tower = new Container();
  private dashCat = new Sprite();
  private heads = new Container();
  private hilde = new Sprite();
  private ferdlSp = new Sprite();
  private cargo = new Container();
  private floor = new Sprite();
  private notesC = new Container();
  /** note words sit above the pieces (they may spill a little over a neighbour) */
  private notesLabels = new Container();
  private piecesC = new Container();
  private catSp = new Sprite();
  private hiliteG = new Graphics();
  private ghostG = new Graphics();
  private fxC = new Container();
  private flash = new Graphics();
  private tex = new Map<string, Texture>();
  private sprites = new Map<number, PSprite>();
  private tweens: Tw[] = [];
  private st: VanState | null = null;
  private info: ViewInfo | null = null;
  private W = 0;
  private H = 0;
  private sh = 0;
  private cell = 40;
  private gx = 0;
  private gy = 0;
  private gsize = 0;
  /** width of the area the grid is centred in (W minus the side panel in landscape) */
  private GW = 0;
  private res = 1;
  private hour = -1;
  private ro: ResizeObserver | null = null;
  private queue: Promise<void> = Promise.resolve();
  private epoch = 0;
  private shake = 0;
  private towerTilt = 0;
  private towerV = 0;
  private catQ = 0;
  private catVQ = 0;
  private catPose: CatPose = "sleep";
  private catPeekUntil = 0;
  private nextIdle = 0;
  private hildeMood: Mood = "happy";
  private hildeMoodUntil = 0;
  private vanDx = 0;
  private vanDy = 0;
  private ghost: { kind: PieceKind; x: number; y: number; ok: boolean; lines: string[] } | null = null;
  private hilite: number[] = [];
  private down: { x: number; y: number; t: number; timer: number; moved: boolean } | null = null;
  private lastNow = 0;
  private streetAt = 0;
  private sizeKey = "";
  private tickErr = false;
  private ready = false;
  /**
   * Where each piece's full shape was anchored when first seen (strapped pieces keep their art).
   * Keyed by uid, but checked against the piece's kind and cells on every sync: after a race the
   * bounced optimistic piece and the winner's piece share a uid, and a stale anchor would draw the
   * winner on the wrong cells.
   */
  private anchors = new Map<number, { kind: PieceKind; at: [number, number] }>();

  constructor(private host: HTMLElement, private h: VanHandlers) {}

  async init() {
    await this.app.init({
      backgroundAlpha: 0,
      antialias: true,
      resolution: Math.min(devicePixelRatio || 1, 2),
      autoDensity: true,
      powerPreference: "high-performance",
      preference: "webgl",
      width: Math.max(1, this.host.clientWidth),
      height: Math.max(1, this.host.clientHeight),
    });
    this.res = this.app.renderer.resolution;
    this.host.appendChild(this.app.canvas);
    this.app.canvas.style.touchAction = "none";
    this.app.canvas.setAttribute("aria-label", "van");
    this.vanBox.addChild(this.tower, this.vanSp, this.dashCat);
    this.street.addChild(this.streetBg, this.hilde, this.vanBox, this.heads, this.ferdlSp);
    this.cargo.addChild(this.floor, this.notesC, this.hiliteG, this.piecesC, this.notesLabels, this.catSp, this.ghostG);
    this.root.addChild(this.street, this.cargo, this.fxC, this.flash);
    this.app.stage.addChild(this.root);
    this.ferdlSp.visible = false;
    this.dashCat.visible = false;
    this.app.ticker.add(() => {
      try { this.tick(); } catch (e) { if (!this.tickErr) { this.tickErr = true; console.error("[honkhilde] render", e); } }
    });
    this.bindInput();
    this.ro = new ResizeObserver(() => this.layout());
    this.ro.observe(this.host);
    this.ready = true;
    this.layout();
  }

  destroy() {
    this.epoch++;
    this.ro?.disconnect();
    this.app.destroy(true, { children: true, texture: false });
    for (const t of this.tex.values()) t.destroy(true);
    this.tex.clear();
  }

  // ------------------------------------------------------------ layout

  private layout() {
    if (!this.ready) return;
    const W = this.host.clientWidth, H = this.host.clientHeight;
    if (W < 10 || H < 10) return;
    if (this.app.renderer.width !== W || this.app.renderer.height !== H) this.app.renderer.resize(W, H);
    const sizeChanged = W !== this.W || H !== this.H;
    this.W = W; this.H = H;
    const R = Math.max(0, Math.min(W * 0.6, this.h.reserveRight?.() ?? 0));
    this.GW = W - R;
    // a lower street strip on short screens leaves more room for the grid
    this.sh = Math.round(Math.max(52, Math.min(150, H * (H < 460 ? 0.16 : 0.22))));
    const padX = 8, padTop = 4, padBottom = Math.round(Math.max(10, Math.min(24, H * 0.025)));
    const avail = Math.min(this.GW - padX * 2, H - this.sh - padTop - padBottom);
    this.gsize = Math.max(80, Math.floor(avail));
    const inner = this.gsize * 0.94;
    this.cell = inner / 8;
    this.gx = Math.round((this.GW - this.gsize) / 2);
    this.gy = Math.round(this.sh + padTop + (H - this.sh - padTop - padBottom - this.gsize) / 2);
    this.cargo.position.set(this.gx, this.gy);
    // the side panel starts under the street strip (landscape CSS reads this)
    this.host.parentElement?.style.setProperty("--street-h", `${this.sh}px`);
    const key = `${W}|${this.GW}|${this.sh}|${this.gsize}`;
    if (sizeChanged && key !== this.sizeKey) {
      this.sizeKey = key;
      // textures are drawn at the shown size: redraw them, but free the old ones only later
      // (sprites and effects in flight may still hold them for a moment)
      const old = [...this.tex.values()];
      this.tex.clear();
      setTimeout(() => old.forEach((t) => t.destroy(true)), 3000);
      this.floor.texture = this.texFrom("floor", () => drawFloor(this.gsize, this.res));
      this.floor.width = this.floor.height = this.gsize;
      this.hour = -1;
      for (const s of this.sprites.values()) s.key = "";
      for (const c of this.tower.removeChildren()) c.destroy();
    }
    this.drawStreet(true);
    if (this.st) this.sync(this.st, true);
  }

  /** Cell origin inside the cargo container (the floor has a 3% border). */
  private cx(x: number) { return this.gsize * 0.03 + x * this.cell; }
  private cy(y: number) { return this.gsize * 0.03 + y * this.cell; }

  /** CSS px of one cell (the DOM drag image uses the same size). */
  cellPx() { return this.cell; }

  /** Cell coordinates (fractional) under a client point, relative to the grid's top-left cell. */
  cellFromClient(clientX: number, clientY: number): { fx: number; fy: number; inside: boolean } {
    const r = this.app.canvas.getBoundingClientRect();
    const fx = (clientX - r.left - this.gx - this.gsize * 0.03) / this.cell;
    const fy = (clientY - r.top - this.gy - this.gsize * 0.03) / this.cell;
    return { fx, fy, inside: fx >= 0 && fy >= 0 && fx < 8 && fy < 8 };
  }

  /** Client point of a cell's centre (for DOM flyers). */
  clientOf(cell: number): { x: number; y: number } {
    const r = this.app.canvas.getBoundingClientRect();
    return { x: r.left + this.gx + this.cx((cell % 8) + 0.5), y: r.top + this.gy + this.cy(Math.floor(cell / 8) + 0.5) };
  }

  private texFrom(key: string, make: () => HTMLCanvasElement) {
    let t = this.tex.get(key);
    if (!t) { t = Texture.from(make()); this.tex.set(key, t); }
    return t;
  }

  private drawStreet(force = false) {
    const hour = new Date().getHours();
    if (!force && hour === this.hour) return;
    this.hour = hour;
    const W = this.W, sh = this.sh;
    this.streetBg.texture = this.texFrom(`street|${W}|${sh}|${hour}`, () => drawStreet(W, sh, hour, this.res));
    this.streetBg.width = W; this.streetBg.height = sh;
    // the van, centre-right, wheels on the street
    const GW = this.GW || W;
    const vw = Math.min(GW * 0.5, sh * 2.1), vh = vw * 0.46;
    const stickers = this.info?.stickers ?? 0, label = this.info?.vanLabel ?? "";
    this.vanSp.texture = this.texFrom(`van|${Math.round(vw)}|${stickers}|${label}`, () => drawVanSide(vw, vh, this.res, stickers, label));
    this.vanSp.width = vw; this.vanSp.height = vh;
    this.vanBox.position.set(Math.round(GW * 0.5 - vw * 0.12), Math.round(sh * 0.97 - vh));
    this.vanBox.pivot.set(0, 0);
    this.tower.position.set(vw * 0.06, vh * 0.18 - 3);
    const ds = vh * 0.34;
    this.dashCat.texture = this.texFrom(`cat|sit|${Math.round(ds)}`, () => drawCat("sit", ds * this.res));
    this.dashCat.width = this.dashCat.height = ds;
    this.dashCat.position.set(vw * 0.79, vh * 0.2);
    // Hilde by her door
    const ps = sh * 0.5;
    this.hildeTex(ps);
    this.hilde.position.set(Math.min(GW * 0.3, sh * 1.1) + 2, sh * 0.97 - ps * 1.4);
    const fs = sh * 0.46;
    this.ferdlSp.texture = this.texFrom(`ferdl|${Math.round(fs)}`, () => drawPerson("ferdl", "happy", fs * this.res));
    this.ferdlSp.width = fs; this.ferdlSp.height = fs * 1.4;
    this.ferdlSp.position.set(W - fs - 4, sh * 0.97 - fs * 1.4);
    this.syncTower(false);
    this.syncHeads();
  }

  private hildeTex(ps = this.sh * 0.5) {
    const who = this.info?.who ?? "hilde";
    this.hilde.texture = this.texFrom(`p|${who}|${this.hildeMood}|${Math.round(ps)}`, () => drawPerson(who, this.hildeMood, ps * this.res));
    this.hilde.width = ps; this.hilde.height = ps * 1.4;
  }

  private setMood(m: Mood, ms: number) {
    this.hildeMood = m;
    this.hildeMoodUntil = performance.now() + ms;
    this.hildeTex();
  }

  // ------------------------------------------------------------ state sync

  /** Show a state at once (no history replay). */
  jump(st: VanState, info: ViewInfo) {
    this.epoch++;
    this.queue = Promise.resolve();
    this.tweens = [];
    for (const c of this.fxC.removeChildren()) c.destroy();
    this.info = info;
    this.vanDx = 0; this.vanDy = 0;
    // anchors of pieces whose cells no longer match are recomputed in sync()
    for (const [uid, a] of this.anchors) { const p = st.pieces[uid]; if (!p || !anchorFits(a, p.kind, p.cells)) this.anchors.delete(uid); }
    this.drawStreet(true);
    this.sync(st, true);
  }

  /** Play new log entries, then settle on `st`. Calls queue up; a jump cancels them. */
  play(entries: LogEntry[], st: VanState, info: ViewInfo): Promise<void> {
    const ep = this.epoch;
    this.info = info;
    this.queue = this.queue.then(async () => {
      if (ep !== this.epoch) return;
      for (const e of entries) for (const fx of e.fx) { if (ep !== this.epoch) return; await this.fx(fx, ep); }
      if (ep === this.epoch) this.sync(st, false);
    }).catch(() => undefined);
    return this.queue;
  }

  private sync(st: VanState, instant: boolean) {
    this.st = st;
    if (!this.W) return;
    // pieces
    const seen = new Set<number>();
    for (const p of Object.values(st.pieces)) {
      if (!p.cells.length) continue;
      seen.add(p.uid);
      const d = PIECES[p.kind];
      const minX = Math.min(...p.cells.map((i) => i % 8)), minY = Math.min(...p.cells.map((i) => Math.floor(i / 8)));
      // the anchor of the full piece: the first full-shape cell offset that matches
      const cached = this.anchors.get(p.uid);
      let anchor = cached && anchorFits(cached, p.kind, p.cells) ? cached.at : null;
      if (!anchor) { anchor = anchorOf(p.kind, p.cells) ?? [minX, minY]; this.anchors.set(p.uid, { kind: p.kind, at: anchor }); }
      const keep = p.cells.map((i) => (Math.floor(i / 8) - anchor[1]) * d.w + ((i % 8) - anchor[0]));
      const full = keep.length === d.cells.length;
      const key = `${p.kind}|${full ? "*" : keep.join(",")}|${Math.round(this.cell * this.res)}`;
      let s = this.sprites.get(p.uid);
      if (!s) {
        s = { uid: p.uid, sp: new Sprite(), key: "", x: 0, y: 0, q: 0, vq: 0, drop: 0, a: 1 };
        s.sp.anchor.set(0.5, 1);
        this.piecesC.addChild(s.sp);
        this.sprites.set(p.uid, s);
      }
      if (s.key !== key) {
        const label = this.info?.label(p.kind);
        s.sp.texture = this.texFrom(`pc|${key}|${label ?? ""}`, () => drawPiece(p.kind, this.cell * this.res, full ? null : keep, label));
        s.sp.width = d.w * this.cell;
        s.sp.height = d.h * this.cell;
        s.key = key;
      }
      s.x = this.cx(anchor[0]) + (d.w * this.cell) / 2;
      s.y = this.cy(anchor[1]) + d.h * this.cell;
    }
    for (const [uid, s] of this.sprites) if (!seen.has(uid)) { s.sp.destroy(); this.sprites.delete(uid); }
    for (const uid of this.anchors.keys()) if (!st.pieces[uid]) this.anchors.delete(uid);
    // the cat
    const cat = st.cat;
    this.catSp.visible = cat.mode === "van" || cat.mode === "basket";
    if (cat.mode === "van" && cat.at >= 0) {
      this.setCatPose(this.catPose === "awake" ? "awake" : "sleep");
      this.placeCat(cat.at);
    } else if (cat.mode === "basket") {
      const b = st.pieces[cat.basket];
      if (b?.cells.length) {
        this.setCatPose("basket");
        const c0 = Math.min(...b.cells), c1 = Math.max(...b.cells);
        const x = (this.cx(c0 % 8) + this.cx((c1 % 8) + 1)) / 2, y = this.cy(Math.floor(c0 / 8) + 1);
        this.catSp.position.set(x, y);
      } else this.catSp.visible = false;
    }
    this.dashCat.visible = cat.mode === "dashboard" || cat.mode === "roof";
    // notes
    this.syncNotes(st);
    this.syncTower(!instant);
    this.syncHeads();
    this.drawHilite();
  }

  private setCatPose(p: CatPose) {
    this.catPose = p;
    const sz = this.cell * 1.18;
    this.catSp.texture = this.texFrom(`cat|${p}|${Math.round(sz)}`, () => drawCat(p, sz * this.res));
    this.catSp.anchor.set(0.5, 0.86);
    this.catSp.width = this.catSp.height = sz;
  }

  private placeCat(at: number) {
    this.catSp.position.set(this.cx((at % 8) + 0.5), this.cy(Math.floor(at / 8) + 1));
  }

  private syncNotes(st: VanState) {
    for (const c of this.notesC.removeChildren()) c.destroy();
    for (const c of this.notesLabels.removeChildren()) c.destroy();
    for (const n of Object.values(st.notes)) {
      const col = this.info?.color(n.by) ?? 0;
      for (const i of n.cells) {
        if (n.covered.includes(i)) continue;
        const sp = new Sprite(this.texFrom(`note|${col}|${Math.round(this.cell)}`, () => drawNote(col, this.cell * this.res)));
        sp.width = sp.height = this.cell;
        sp.position.set(this.cx(i % 8), this.cy(Math.floor(i / 8)));
        this.notesC.addChild(sp);
      }
      this.noteLabel(n);
    }
  }

  /** The note's words on the paper: the message, then the wish; across the note's free cells. */
  private noteLabel(n: Note) {
    const free = n.cells.filter((i) => !n.covered.includes(i));
    if (!free.length) return;
    const lab = this.info?.note?.(n) ?? { text: n.text ?? "", want: "" };
    const cut = (x: string, m: number) => (x.length > m ? `${x.slice(0, m - 1)}…` : x);
    const body = [cut(lab.text, 34), cut(lab.want, 24)].filter(Boolean).join("\n");
    if (!body) return;
    const xs = free.map((i) => i % 8), ys = free.map((i) => Math.floor(i / 8));
    const x0 = Math.min(...xs), x1 = Math.max(...xs) + 1, y0 = Math.min(...ys), y1 = Math.max(...ys) + 1;
    const w = (x1 - x0) * this.cell, hgt = (y1 - y0) * this.cell;
    const size = Math.max(9, Math.min(15, this.cell * (w > this.cell ? 0.26 : 0.22)));
    const tx = new Text({
      text: body,
      style: {
        fontFamily: "Nunito, sans-serif", fontWeight: "800", fontSize: size, lineHeight: size * 1.05, fill: "#2b2420",
        stroke: { color: "#fff3a0", width: 3 }, wordWrap: true, breakWords: true, wordWrapWidth: Math.max(this.cell * 0.9, w - 4), align: "center",
      },
    });
    tx.anchor.set(0.5, 0.5);
    tx.position.set(this.cx(x0) + w / 2, this.cy(y0) + hgt / 2);
    // shrink to the note's height when the words do not fit
    if (tx.height > hgt + this.cell * 0.6) tx.scale.set((hgt + this.cell * 0.6) / tx.height);
    this.notesLabels.addChild(tx);
  }

  private syncTower(animate: boolean) {
    const st = this.st;
    if (!st) return;
    const n = st.tower.length;
    const vw = this.vanSp.width, bw = vw * 0.2, maxH = Math.max(20, this.vanBox.y + this.vanSp.height * 0.18 - 6);
    const bh = Math.max(4, Math.min(10, maxH / Math.max(1, Math.ceil(n / 3))));
    while (this.tower.children.length > n) this.tower.children[this.tower.children.length - 1]!.destroy();
    for (let i = this.tower.children.length; i < n; i++) {
      const sp = new Sprite(this.texFrom(`bundle|${Math.round(bw)}|${Math.round(bh)}|${i % 3}`, () => drawBundle(bw, bh, this.res, i % 3)));
      this.tower.addChild(sp);
      if (animate && !reduced()) { sp.alpha = 0; this.tween(DUR.drop, (k) => { sp.alpha = k; }, easeOut); }
    }
    this.tower.children.forEach((c, i) => {
      const sp = c as Sprite;
      sp.width = bw; sp.height = bh;
      const col = i % 3, row = Math.floor(i / 3);
      const jit = ((i * 37) % 7) - 3;
      sp.position.set(col * (bw + 2) + jit, -(row + 1) * (bh - 1));
    });
    this.tower.pivot.set(0, 0);
  }

  private syncHeads() {
    for (const c of this.heads.removeChildren()) c.destroy();
    const st = this.st, info = this.info;
    if (!st || !info) return;
    const who = new Set(Object.keys(st.players));
    who.add(info.me);
    const list = [...who].slice(0, 8);
    const hs = Math.max(16, Math.min(28, this.sh * 0.22));
    const x0 = this.vanBox.x + this.vanSp.width + 6;
    let x = Math.min(x0, this.W - hs * list.length - 4);
    for (const uid of list) {
      const col = info.color(uid);
      const sp = new Sprite(this.texFrom(`head|${col}|${info.name(uid).slice(0, 1)}|${Math.round(hs)}`, () => drawHead(col, info.name(uid), hs * this.res)));
      sp.width = sp.height = hs;
      sp.position.set(x, this.sh * 0.97 - hs - 1);
      this.heads.addChild(sp);
      x += hs * 0.8;
    }
  }

  // ------------------------------------------------------------ ghost, highlights

  /** The drag preview: piece cells in green (fits) or red (no), lines that would strap glow. */
  setGhost(g: { kind: PieceKind; x: number; y: number; ok: boolean; lines: string[] } | null) {
    this.ghost = g;
    this.drawGhost(performance.now());
  }

  /** Cells to highlight (note mode). */
  setHilite(cells: number[]) {
    this.hilite = cells;
    this.drawHilite();
  }

  private drawHilite() {
    const g = this.hiliteG;
    g.clear();
    for (const i of this.hilite) {
      g.roundRect(this.cx(i % 8) + 2, this.cy(Math.floor(i / 8)) + 2, this.cell - 4, this.cell - 4, this.cell * 0.12)
        .fill({ color: 0xfff3a0, alpha: 0.85 }).stroke({ color: 0x2b2420, width: 2 });
    }
  }

  private drawGhost(now: number) {
    const g = this.ghostG;
    g.clear();
    const gh = this.ghost;
    if (!gh) return;
    const d = PIECES[gh.kind];
    const pulse = reduced() ? 0.5 : 0.4 + 0.25 * Math.sin(now * 0.012);
    for (const name of gh.lines) {
      const idx = Number(name.slice(1));
      const isRow = name[0] === "r";
      const x = isRow ? this.cx(0) : this.cx(idx), y = isRow ? this.cy(idx) : this.cy(0);
      const w = isRow ? this.cell * 8 : this.cell, h = isRow ? this.cell : this.cell * 8;
      g.rect(x, y, w, h).fill({ color: 0xf2d16b, alpha: pulse });
      // a moving tape stripe
      const off = reduced() ? 0 : ((now * 0.06) % (this.cell * 0.5));
      for (let s = -1; s < 17; s++) {
        const p = s * this.cell * 0.5 + off;
        if (isRow && p < w) g.rect(x + Math.max(0, p), y + h * 0.42, Math.min(this.cell * 0.22, w - p), h * 0.16).fill({ color: 0x3f7fbf, alpha: 0.7 });
        if (!isRow && p < h) g.rect(x + w * 0.42, y + Math.max(0, p), w * 0.16, Math.min(this.cell * 0.22, h - p)).fill({ color: 0x3f7fbf, alpha: 0.7 });
      }
    }
    for (const [dx, dy] of d.cells) {
      const x = gh.x + dx, y = gh.y + dy;
      if (x < 0 || y < 0 || x > 7 || y > 7) continue;
      g.roundRect(this.cx(x) + 2, this.cy(y) + 2, this.cell - 4, this.cell - 4, this.cell * 0.14)
        .fill({ color: gh.ok ? 0x6fd08c : 0xff5c5c, alpha: 0.42 })
        .stroke({ color: gh.ok ? 0x2e8b57 : 0xc0392b, width: Math.max(2, this.cell * 0.06) });
    }
  }

  // ------------------------------------------------------------ input on the canvas

  private bindInput() {
    const c = this.app.canvas;
    c.addEventListener("pointerdown", (e) => {
      const p = this.cellFromClient(e.clientX, e.clientY);
      if (!p.inside) return;
      const timer = window.setTimeout(() => {
        if (!this.down || this.down.moved) return;
        const d = this.down;
        this.down = null;
        const q = this.cellFromClient(d.x, d.y);
        if (q.inside) this.h.onCellLong(Math.floor(q.fx), Math.floor(q.fy));
      }, LONG_MS);
      this.down = { x: e.clientX, y: e.clientY, t: performance.now(), timer, moved: false };
    });
    c.addEventListener("pointermove", (e) => {
      if (this.down && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 10) this.down.moved = true;
    });
    const up = (e: PointerEvent) => {
      const d = this.down;
      this.down = null;
      if (!d) return;
      clearTimeout(d.timer);
      if (d.moved) return;
      const p = this.cellFromClient(e.clientX, e.clientY);
      if (p.inside) this.h.onCellTap(Math.floor(p.fx), Math.floor(p.fy));
    };
    c.addEventListener("pointerup", up);
    c.addEventListener("pointercancel", () => { if (this.down) clearTimeout(this.down.timer); this.down = null; });
    c.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      const p = this.cellFromClient(e.clientX, e.clientY);
      if (p.inside) this.h.onCellLong(Math.floor(p.fx), Math.floor(p.fy));
    });
  }

  // ------------------------------------------------------------ effects

  private tween(dur: number, step: (k: number) => void, ease: (k: number) => number = linear, done?: () => void) {
    if (reduced()) dur = Math.min(dur, 60);
    const t: Tw = { t0: performance.now(), dur: Math.max(1, dur), step, ease, done };
    this.tweens.push(t);
    step(0);
    return t;
  }

  private wait(ms: number) { return new Promise<void>((r) => setTimeout(r, reduced() ? Math.min(ms, 40) : ms)); }

  private async fx(f: Fx, ep: number): Promise<void> {
    const st = this.st;
    switch (f.t) {
      case "place": {
        // show the new piece now (full shape) and drop it in
        this.addTempPiece(f.uid, f.kind, f.cells);
        sfx("klonk", f.cells.length);
        if (!f.by || f.by !== this.info?.me) sfx("thump");
        await this.wait(DUR.drop * 0.6);
        return;
      }
      case "strap": {
        sfx("zzzrt");
        await this.zip(f.lines);
        if (ep !== this.epoch) return;
        sfx("ratchet");
        this.flashCells(f.cells);
        if (f.lines.length >= 2) {
          sfx("chime", Math.min(8, f.lines.length * 2));
          this.h.onHooray?.(f.lines.length);
          if (!reduced()) { this.shake = Math.min(10, 3 + f.lines.length * 2); this.screenFlash(); this.confetti(f.cells); }
        }
        await this.wait(DUR.flash);
        // the cells leave the van now; bundles fly up to the roof
        this.clearCells(f.cells);
        for (const l of f.lines) this.flyBundle(l);
        sfx("whoosh", 0, 0.05);
        this.setMood("cheer", 1600);
        await this.wait(DUR.fly * 0.7);
        this.towerV += reduced() ? 0 : 0.9 + f.lines.length * 0.35;
        sfx("creak", 0, 0.1);
        return;
      }
      case "pack":
        sfx("chime", 4);
        this.burstAtList(f.list);
        return;
      case "tp":
        if (f.by === this.info?.me && f.n > 0) this.floatText(`+${f.n}`, f.why === "lines" ? 0x3f7fbf : 0x2b2420);
        return;
      case "lure":
        sfx("mrrp");
        await this.catHop(f.from, f.uid);
        sfx("purr", 0, 0.1);
        return;
      case "dashboard":
        sfx("meow");
        this.dashCat.visible = true;
        this.popIn(this.dashCat);
        return;
      case "catMove":
        if (f.mode === "van" && f.from >= 0 && f.to >= 0 && f.from !== f.to) await this.catWalk(f.from, f.to);
        return;
      case "catEscape":
        sfx("meow");
        await this.catWalk(f.from, f.to);
        return;
      case "knock":
        sfx("plop");
        return;
      case "bounce":
        sfx("plop");
        return;
      case "ferdl":
        sfx("whistle");
        this.ferdlWalk();
        this.fadeCells(f.cells);
        await this.wait(DUR.ferdl);
        return;
      case "note":
        sfx("tick");
        if (st) this.syncNotes(st);
        return;
      case "kept": case "rescue":
        sfx("chime", 2);
        return;
      case "end":
        return;
      case "day":
        if (f.day > 0) { this.setMood("sip", 2500); }
        return;
      default:
        return;
    }
  }

  /** A freshly placed piece, drawn whole, dropping in from half a cell above with a squash. */
  private addTempPiece(uid: number, kind: PieceKind, cells: number[]) {
    const d = PIECES[kind];
    const ax = Math.min(...cells.map((i) => i % 8)) - Math.min(...d.cells.map((c) => c[0]));
    const ay = Math.min(...cells.map((i) => Math.floor(i / 8))) - Math.min(...d.cells.map((c) => c[1]));
    let s = this.sprites.get(uid);
    const key = `${kind}|*|${Math.round(this.cell * this.res)}`;
    if (!s) {
      s = { uid, sp: new Sprite(), key: "", x: 0, y: 0, q: 0, vq: 0, drop: 0, a: 1 };
      s.sp.anchor.set(0.5, 1);
      this.piecesC.addChild(s.sp);
      this.sprites.set(uid, s);
    }
    const label = this.info?.label(kind);
    s.sp.texture = this.texFrom(`pc|${key}|${label ?? ""}`, () => drawPiece(kind, this.cell * this.res, null, label));
    s.sp.width = d.w * this.cell;
    s.sp.height = d.h * this.cell;
    s.key = key;
    s.x = this.cx(ax) + (d.w * this.cell) / 2;
    s.y = this.cy(ay) + d.h * this.cell;
    this.anchors.set(uid, { kind, at: [ax, ay] });
    const sp = s;
    sp.drop = 0.5;
    this.tween(DUR.drop, (k) => { sp.drop = 0.5 * (1 - k); }, easeFall, () => { sp.vq -= 7; });
  }

  private lineRect(name: string) {
    const idx = Number(name.slice(1));
    const row = name[0] === "r";
    return { row, x: row ? this.cx(0) : this.cx(idx), y: row ? this.cy(idx) : this.cy(0), w: row ? this.cell * 8 : this.cell, h: row ? this.cell : this.cell * 8 };
  }

  /** Tape zips across every strapped line at once. */
  private zip(lines: string[]) {
    return new Promise<void>((resolve) => {
      const g = new Graphics();
      this.cargo.addChild(g);
      this.tween(DUR.zip, (k) => {
        g.clear();
        for (const l of lines) {
          const r = this.lineRect(l);
          if (r.row) g.rect(r.x, r.y + r.h * 0.36, r.w * k, r.h * 0.28).fill({ color: 0xf2d16b }).stroke({ color: 0x2b2420, width: 1.5 });
          else g.rect(r.x + r.w * 0.36, r.y, r.w * 0.28, r.h * k).fill({ color: 0xf2d16b }).stroke({ color: 0x2b2420, width: 1.5 });
        }
      }, easeInOut, () => { setTimeout(() => g.destroy(), reduced() ? 0 : DUR.flash + 40); resolve(); });
    });
  }

  private flashCells(cells: number[]) {
    const g = new Graphics();
    for (const i of cells) g.rect(this.cx(i % 8), this.cy(Math.floor(i / 8)), this.cell, this.cell).fill({ color: 0xffffff });
    this.cargo.addChild(g);
    this.tween(DUR.flash * 2, (k) => { g.alpha = 0.85 * (1 - k); }, linear, () => g.destroy());
  }

  /** Strapped cells empty out now (before the sync redraws the cut pieces). */
  private clearCells(cells: number[]) {
    const st = this.st;
    if (!st) return;
    const g = new Graphics();
    for (const i of cells) g.rect(this.cx(i % 8), this.cy(Math.floor(i / 8)), this.cell, this.cell).fill({ color: 0xefd3a6 });
    this.cargo.addChildAt(g, this.cargo.getChildIndex(this.catSp));
    this.tween(DUR.fly, () => undefined, linear, () => g.destroy());
  }

  private fadeCells(cells: number[]) {
    const g = new Graphics();
    for (const i of cells) g.rect(this.cx(i % 8) + 1, this.cy(Math.floor(i / 8)) + 1, this.cell - 2, this.cell - 2).fill({ color: 0xd9a86c }).stroke({ color: 0x2b2420, width: 2 });
    this.cargo.addChild(g);
    this.tween(DUR.ferdl, (k) => { g.alpha = 1 - k; g.y = k * this.cell * 0.6; }, easeInOut, () => g.destroy());
  }

  /** A bundle flies from the strapped line up onto the roof rack. */
  private flyBundle(line: string) {
    const r = this.lineRect(line);
    const sx = this.gx + r.x + r.w / 2, sy = this.gy + r.y + r.h / 2;
    const tx = this.vanBox.x + this.tower.x + this.vanSp.width * 0.2, ty = this.vanBox.y + this.tower.y - 10 - (this.tower.children.length / 3) * 8;
    const bw = this.vanSp.width * 0.2, bh = 10;
    const sp = new Sprite(this.texFrom(`bundle|${Math.round(bw)}|${bh}|fly`, () => drawBundle(bw, bh, this.res, 1)));
    sp.anchor.set(0.5);
    sp.width = r.row ? this.cell * 4 : this.cell * 1.2;
    sp.height = r.row ? this.cell * 0.9 : this.cell * 3;
    this.fxC.addChild(sp);
    const w0 = sp.width, h0 = sp.height;
    this.tween(DUR.fly, (k) => {
      const e = easeInOut(k);
      sp.x = sx + (tx - sx) * e;
      sp.y = sy + (ty - sy) * e - Math.sin(k * Math.PI) * this.sh * 0.6;
      sp.width = w0 + (bw - w0) * e;
      sp.height = h0 + (bh - h0) * e;
      sp.rotation = r.row ? 0 : (1 - e) * Math.PI / 2 * 0 + Math.sin(k * Math.PI) * 0.4;
    }, linear, () => sp.destroy());
  }

  private screenFlash() {
    const g = this.flash;
    g.clear().rect(0, 0, this.W, this.H).fill({ color: 0xffffff });
    this.tween(220, (k) => { g.alpha = 0.55 * (1 - k); }, linear, () => g.clear());
  }

  private confetti(cells: number[]) {
    const colors = [0xff5c5c, 0xf2d16b, 0x3f7fbf, 0x7fc8a9, 0xff94bd, 0x9a78d0];
    const n = Math.min(40, 12 + cells.length);
    for (let i = 0; i < n; i++) {
      const c = cells[Math.floor(Math.random() * cells.length)]!;
      const g = new Graphics().rect(-3, -5, 6, 10).fill({ color: colors[i % colors.length]! });
      const x0 = this.gx + this.cx((c % 8) + 0.5), y0 = this.gy + this.cy(Math.floor(c / 8) + 0.5);
      const vx = (Math.random() - 0.5) * 6, vy = -4 - Math.random() * 5, spin = (Math.random() - 0.5) * 0.4;
      g.position.set(x0, y0);
      this.fxC.addChild(g);
      let x = x0, y = y0, v = vy;
      this.tween(1000 + Math.random() * 500, (k) => { x += vx; v += 0.32; y += v; g.position.set(x, y); g.rotation += spin; g.alpha = 1 - k * k; }, linear, () => g.destroy());
    }
  }

  private burstAtList(list: number) {
    const st = this.st;
    if (!st) return;
    const p = Object.values(st.pieces).find((q) => q.list === list);
    const c = p?.cells[0];
    const x = c !== undefined ? this.gx + this.cx((c % 8) + 0.5) : this.W / 2, y = c !== undefined ? this.gy + this.cy(Math.floor(c / 8) + 0.5) : this.sh;
    const t = new Text({ text: "★", style: { fontFamily: "Fredoka, sans-serif", fontSize: this.cell * 0.9, fill: 0xf2d16b, stroke: { color: 0x2b2420, width: 3 } } });
    t.anchor.set(0.5);
    t.position.set(x, y);
    this.fxC.addChild(t);
    this.tween(700, (k) => { t.scale.set(0.4 + easeBack(Math.min(1, k * 2)) * 0.8); t.alpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4; t.y = y - k * this.cell; }, linear, () => t.destroy());
  }

  private floatText(s: string, color: number) {
    const last = [...this.sprites.values()].pop();
    const x = last ? this.gx + last.x : this.W / 2, y = last ? this.gy + last.y - last.sp.height : this.H / 2;
    const t = new Text({ text: s, style: { fontFamily: "Fredoka, sans-serif", fontWeight: "700", fontSize: Math.max(16, this.cell * 0.5), fill: color, stroke: { color: 0xfff7ea, width: 4 } } });
    t.anchor.set(0.5);
    t.position.set(x, y);
    this.fxC.addChild(t);
    this.tween(DUR.text, (k) => { t.y = y - k * this.cell * 1.2; t.alpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3; t.scale.set(0.8 + 0.3 * easeBack(Math.min(1, k * 3))); }, linear, () => t.destroy());
    sfx("pop", Math.min(8, Math.floor(Number(s.slice(1)) / 10)));
  }

  private popIn(sp: Sprite) {
    const w = sp.width, h = sp.height;
    this.tween(360, (k) => { const s = easeBack(k); sp.width = w * s; sp.height = h * s; }, linear, () => { sp.width = w; sp.height = h; });
  }

  private catHop(from: number, basketUid: number) {
    const st = this.st;
    const b = st?.pieces[basketUid];
    if (from < 0 || !b) return Promise.resolve();
    const fx = this.cx((from % 8) + 0.5), fy = this.cy(Math.floor(from / 8) + 1);
    const c0 = Math.min(...b.cells), c1 = Math.max(...b.cells);
    const tx = (this.cx(c0 % 8) + this.cx((c1 % 8) + 1)) / 2, ty = this.cy(Math.floor(c0 / 8) + 1);
    this.setCatPose("awake");
    this.catSp.visible = true;
    return new Promise<void>((res) => this.tween(DUR.hop, (k) => {
      this.catSp.x = fx + (tx - fx) * k;
      this.catSp.y = fy + (ty - fy) * k - Math.sin(k * Math.PI) * this.cell * 1.2;
    }, easeInOut, () => { this.catVQ -= 6; this.setCatPose("basket"); res(); }));
  }

  private catWalk(from: number, to: number) {
    if (from < 0 || to < 0) return Promise.resolve();
    const fx = this.cx((from % 8) + 0.5), fy = this.cy(Math.floor(from / 8) + 1);
    const tx = this.cx((to % 8) + 0.5), ty = this.cy(Math.floor(to / 8) + 1);
    this.setCatPose("awake");
    this.catSp.visible = true;
    return new Promise<void>((res) => this.tween(DUR.hop * 1.4, (k) => {
      this.catSp.x = fx + (tx - fx) * k;
      this.catSp.y = fy + (ty - fy) * k - Math.abs(Math.sin(k * Math.PI * 3)) * this.cell * 0.35;
    }, easeInOut, () => { this.catVQ -= 5; this.setCatPose("sleep"); res(); }));
  }

  private ferdlWalk() {
    const sp = this.ferdlSp;
    sp.visible = true;
    const x1 = this.W - sp.width - 4, x0 = this.W + 10;
    this.tween(DUR.ferdl, (k) => { sp.x = x0 + (x1 - x0) * k; }, easeOut, () => {
      setTimeout(() => this.tween(DUR.ferdl, (k) => { sp.x = x1 + (x0 - x1) * k; }, easeInOut, () => { sp.visible = false; }), reduced() ? 50 : 1400);
    });
  }

  /** The honk ending: the van bounces twice, honks and drives off with Pfeffer on the dashboard. */
  honk(): Promise<void> {
    sfx("horn");
    this.setMood("cheer", 4000);
    this.dashCat.visible = true;
    const W = this.W;
    return new Promise((res) => {
      this.tween(700, (k) => { this.vanDy = -Math.abs(Math.sin(k * Math.PI * 2)) * this.sh * 0.08; }, linear, () => {
        sfx("jingle");
        this.tween(1500, (k) => { this.vanDx = k * k * (W + 40); this.vanDy = -Math.abs(Math.sin(k * 20)) * 2; }, linear, () => res());
      });
      if (!reduced() && this.st) this.confetti(Array.from({ length: 64 }, (_, i) => i));
    });
  }

  /** The second trip: Hilde shrugs and makes coffee. */
  trip() {
    sfx("sigh");
    this.setMood("sip", 5000);
  }

  // ------------------------------------------------------------ ticker

  private tick() {
    const now = performance.now();
    const dt = Math.min(0.05, (now - (this.lastNow || now)) / 1000);
    this.lastNow = now;
    // tweens
    if (this.tweens.length) {
      const list = this.tweens;
      this.tweens = [];
      const keep: Tw[] = [];
      for (const t of list) {
        const k = Math.min(1, (now - t.t0) / t.dur);
        t.step(t.ease(k));
        if (k >= 1) t.done?.(); else keep.push(t);
      }
      // tweens started by done() callbacks went into the fresh list
      this.tweens = keep.concat(this.tweens);
    }
    // springs (two half steps for stability at 30 fps)
    for (let s = 0; s < 2; s++) {
      const h = dt / 2;
      for (const p of this.sprites.values()) { p.vq += (-SQ_K * p.q - SQ_D * p.vq) * h; p.q += p.vq * h; }
      this.towerV += (-TL_K * this.towerTilt - TL_D * this.towerV) * h; this.towerTilt += this.towerV * h;
      this.catVQ += (-SQ_K * this.catQ - SQ_D * this.catVQ) * h; this.catQ += this.catVQ * h;
    }
    for (const p of this.sprites.values()) {
      const q = Math.max(-0.35, Math.min(0.35, p.q * 0.06));
      p.sp.position.set(p.x, p.y - p.drop * this.cell);
      p.sp.width = (PIECES_W(p) * this.cell) * (1 - q * 0.5);
      p.sp.height = (PIECES_H(p) * this.cell) * (1 + q);
    }
    // idle life (rare): Pfeffer opens one eye, Hilde sips coffee
    if (!reduced() && now > this.nextIdle && this.st) {
      this.nextIdle = now + 2500 + Math.random() * 4000;
      if (this.st.cat.mode === "van" && this.catPose === "sleep" && Math.random() < 0.6) { this.setCatPose("peek"); this.catPeekUntil = now + 1100; }
      else if (this.hildeMood === "happy" && Math.random() < 0.4) this.setMood("sip", 1800);
    }
    if (this.catPose === "peek" && now > this.catPeekUntil) this.setCatPose("sleep");
    if (this.hildeMood !== "happy" && now > this.hildeMoodUntil) { this.hildeMood = "happy"; this.hildeTex(); }
    const breath = reduced() || this.catPose !== "sleep" ? 0 : Math.sin(now * 0.003) * 0.03;
    const cq = Math.max(-0.3, Math.min(0.3, this.catQ * 0.06));
    if (this.catSp.texture) { const base = this.cell * 1.18; this.catSp.width = base * (1 - cq * 0.5); this.catSp.height = base * (1 + cq + breath); }
    // tower wobble
    this.tower.rotation = reduced() ? 0 : Math.max(-0.25, Math.min(0.25, this.towerTilt * 0.06));
    if (!reduced() && this.st && this.st.tower.length > 6) this.tower.rotation += Math.sin(now * 0.002) * 0.01 * Math.min(4, this.st.tower.length / 6);
    // van position (honk)
    this.vanBox.pivot.set(-this.vanDx, -this.vanDy);
    // shake
    if (this.shake > 0.1) { this.root.position.set((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake); this.shake *= 0.86; }
    else if (this.shake) { this.shake = 0; this.root.position.set(0, 0); }
    if (this.ghost && this.ghost.lines.length) this.drawGhost(now);
    if (now - this.streetAt > 60_000) { this.streetAt = now; this.drawStreet(); }
  }
}

const PIECES_W = (p: PSprite) => PIECES[p.key.split("|")[0] as PieceKind]?.w ?? 1;
const PIECES_H = (p: PSprite) => PIECES[p.key.split("|")[0] as PieceKind]?.h ?? 1;

export const moverColorHex = (c: number) => parseInt(MOVER_COLORS[c % 6]!.slice(1), 16);
export const pieceColorHex = (k: PieceKind) => parseInt(pieceColor(k).slice(1), 16);
export { STRAP, TAPE };
