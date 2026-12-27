/**
 * Comic cardboard art, drawn procedurally into canvases (no image files, CSP-friendly).
 * One ink weight for outlines and one for details; flat colour plus one shade tone. Characters and
 * props are drawn in a 100-unit design space; pieces are drawn in cell units at the size they are
 * shown (the renderer passes cell px x resolution), so sprites are never minified.
 */
import { PIECES, isBox, type PieceKind } from "@honkhilde/sim";

export const INK = "#2b2420";
export const PAPER = "#fff7ea";
export const CARD = "#d9a86c";
export const CARD_SH = "#b98551";
export const TAPE = "#f2d16b";
export const STRAP = "#3f7fbf";
export const PLY = "#efd3a6";
export const PLY_SH = "#e2c08c";
export const VAN = "#7fc8a9";
export const VAN_SH = "#5fae8d";
export const HONK = "#ff5c5c";

/** Mover colours (0..5); every head also carries its initial, so colour is never the only cue. */
export const MOVER_COLORS = ["#ff7a6b", "#5b9be0", "#f2b134", "#9a78d0", "#4fbf8a", "#ff94bd"];

export const LINE = 3.6;
export const DETAIL = 2.2;

export function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  const g = c.getContext("2d")!;
  g.lineJoin = "round";
  g.lineCap = "round";
  return [c, g];
}

const ink = (g: CanvasRenderingContext2D, w = LINE) => { g.strokeStyle = INK; g.lineWidth = w; g.stroke(); };
const fill = (g: CanvasRenderingContext2D, c: string) => { g.fillStyle = c; g.fill(); };

function rr(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
}

function ell(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, rot = 0) {
  g.beginPath();
  g.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, Math.PI * 2);
}

// ------------------------------------------------------------ pieces

/** Stable per-kind number (labels, tints). */
const kindHash = (k: string) => { let h = 7; for (const ch of k) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };

/** Box label index (0..7) for a moving box kind; the text comes from i18n (label.N). */
export const labelOf = (k: PieceKind) => kindHash(k) % 8;

interface FurnStyle { base: string; shade: string }
const FURN: Record<string, FurnStyle> = {
  clock: { base: "#a8683a", shade: "#86502a" },
  basket: { base: "#d8a24a", shade: "#b5822f" },
  sofa_l: { base: "#e46f6f", shade: "#c45252" },
  sofa_r: { base: "#e46f6f", shade: "#c45252" },
  wardrobe: { base: "#b88452", shade: "#966639" },
  teapot: { base: "#7fb7e0", shade: "#5d97c2" },
  lamp: { base: "#fff0b8", shade: "#e8cf7a" },
  table: { base: "#c08955", shade: "#9d6c3d" },
  chair: { base: "#8fbf6a", shade: "#6f9f4d" },
  tv: { base: "#8d8a83", shade: "#6c6a64" },
  plant: { base: "#cf7a4a", shade: "#ad5f35" },
  shelf: { base: "#b07a48", shade: "#8e5e33" },
  sewing: { base: "#e7e2d6", shade: "#c7c0b0" },
  piano: { base: "#3b3530", shade: "#26221f" },
  aquarium: { base: "#a6def0", shade: "#7cc3dc" },
  bicycle: { base: "#ffd7a1", shade: "#f0b870" },
};

/** Fill colour of a piece kind (for flyers, confetti, the list). */
export const pieceColor = (k: PieceKind) => (isBox(k) ? CARD : FURN[k]?.base ?? CARD);

/**
 * Draw a piece into a canvas of w x h cells at `cell` px per cell. `keep` (cell indices relative to
 * the piece's bounding box, y * w + x) limits what is drawn to the cells still in the van after
 * a strap; null draws the whole piece.
 */
export function drawPiece(kind: PieceKind, cell: number, keep: number[] | null = null, label?: string): HTMLCanvasElement {
  const d = PIECES[kind];
  const [c, g] = canvas(d.w * cell, d.h * cell);
  const all = d.cells.map(([x, y]) => y * d.w + x);
  const cells = keep ? all.filter((i) => keep.includes(i)) : all;
  const has = (x: number, y: number) => x >= 0 && y >= 0 && x < d.w && y < d.h && cells.includes(y * d.w + x);
  const inset = cell * 0.06;
  const lw = Math.max(1.5, cell * 0.06);
  // clip to the cells (each slightly inset so neighbouring pieces read as separate)
  const shape = () => {
    g.beginPath();
    for (const i of cells) {
      const x = i % d.w, y = Math.floor(i / d.w);
      const l = has(x - 1, y) ? 0 : inset, r = has(x + 1, y) ? 0 : inset, t = has(x, y - 1) ? 0 : inset, b = has(x, y + 1) ? 0 : inset;
      g.rect(x * cell + l, y * cell + t, cell - l - r, cell - t - b);
    }
  };
  g.save();
  shape();
  g.clip();
  if (isBox(kind)) drawBoxBody(g, kind, d.w, d.h, cell, label);
  else drawFurniture(g, kind, d.w, d.h, cell);
  // faint seams between the cells of one piece, so cells can be counted
  g.strokeStyle = "rgba(43,36,32,.16)";
  g.lineWidth = Math.max(1, cell * 0.025);
  g.setLineDash([cell * 0.08, cell * 0.08]);
  for (const i of cells) {
    const x = i % d.w, y = Math.floor(i / d.w);
    if (has(x + 1, y)) { g.beginPath(); g.moveTo((x + 1) * cell, y * cell + inset); g.lineTo((x + 1) * cell, (y + 1) * cell - inset); g.stroke(); }
    if (has(x, y + 1)) { g.beginPath(); g.moveTo(x * cell + inset, (y + 1) * cell); g.lineTo((x + 1) * cell - inset, (y + 1) * cell); g.stroke(); }
  }
  g.setLineDash([]);
  g.restore();
  // outer outline: only edges where the neighbour is not part of the piece
  g.strokeStyle = INK;
  g.lineWidth = lw;
  g.beginPath();
  for (const i of cells) {
    const x = i % d.w, y = Math.floor(i / d.w);
    const x0 = x * cell + (has(x - 1, y) ? 0 : inset), x1 = (x + 1) * cell - (has(x + 1, y) ? 0 : inset);
    const y0 = y * cell + (has(x, y - 1) ? 0 : inset), y1 = (y + 1) * cell - (has(x, y + 1) ? 0 : inset);
    if (!has(x, y - 1)) { g.moveTo(x0, y0); g.lineTo(x1, y0); }
    if (!has(x, y + 1)) { g.moveTo(x0, y1); g.lineTo(x1, y1); }
    if (!has(x - 1, y)) { g.moveTo(x0, y0); g.lineTo(x0, y1); }
    if (!has(x + 1, y)) { g.moveTo(x1, y0); g.lineTo(x1, y1); }
  }
  g.stroke();
  return c;
}

function drawBoxBody(g: CanvasRenderingContext2D, kind: PieceKind, w: number, h: number, u: number, label?: string) {
  const W = w * u, H = h * u;
  g.fillStyle = CARD;
  g.fillRect(0, 0, W, H);
  // shade along the bottom of every cell row edge
  g.fillStyle = CARD_SH;
  for (let y = 0; y < h; y++) g.fillRect(0, (y + 1) * u - u * 0.14, W, u * 0.08);
  // cardboard fibres
  g.strokeStyle = "rgba(120,80,40,.18)";
  g.lineWidth = Math.max(1, u * 0.02);
  const hs = kindHash(kind);
  for (let i = 0; i < w * h * 2; i++) {
    const x = ((hs >> (i % 13)) % 97) / 97 * W, y = ((hs >> ((i + 5) % 11)) % 89) / 89 * H;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + u * 0.16, y + u * 0.02); g.stroke();
  }
  // tape across the long side
  const horiz = w >= h;
  g.fillStyle = TAPE;
  if (horiz) g.fillRect(0, H / 2 - u * 0.12, W, u * 0.24); else g.fillRect(W / 2 - u * 0.12, 0, u * 0.24, H);
  g.strokeStyle = "rgba(43,36,32,.35)";
  g.lineWidth = Math.max(1, u * 0.025);
  g.beginPath();
  if (horiz) { g.moveTo(0, H / 2 - u * 0.12); g.lineTo(W, H / 2 - u * 0.12); g.moveTo(0, H / 2 + u * 0.12); g.lineTo(W, H / 2 + u * 0.12); }
  else { g.moveTo(W / 2 - u * 0.12, 0); g.lineTo(W / 2 - u * 0.12, H); g.moveTo(W / 2 + u * 0.12, 0); g.lineTo(W / 2 + u * 0.12, H); }
  g.stroke();
  // a doodle label on the first full cell (only when it is big enough to read)
  const d = PIECES[kind];
  const [lx, ly] = d.cells[0]!;
  if (label && u >= 26) {
    const px = lx * u + u * 0.14, py = ly * u + (horiz ? u * 0.08 : u * 0.56);
    const lwid = u * 0.72, lh = u * 0.3;
    g.save();
    g.translate(px + lwid / 2, py + lh / 2);
    g.rotate(((kindHash(kind) % 7) - 3) * 0.02);
    rr(g, -lwid / 2, -lh / 2, lwid, lh, u * 0.04);
    fill(g, PAPER);
    g.strokeStyle = "rgba(43,36,32,.5)"; g.lineWidth = Math.max(1, u * 0.02); g.stroke();
    g.fillStyle = INK;
    g.textAlign = "center";
    g.textBaseline = "middle";
    let fs = u * 0.17;
    g.font = `700 ${fs}px Fredoka, sans-serif`;
    while (fs > 6 && g.measureText(label).width > lwid * 0.9) { fs -= 0.5; g.font = `700 ${fs}px Fredoka, sans-serif`; }
    g.fillText(label, 0, u * 0.01);
    g.restore();
  } else {
    // tiny box: an arrow doodle "this side up"
    g.strokeStyle = "rgba(43,36,32,.55)";
    g.lineWidth = Math.max(1, u * 0.05);
    const cx = lx * u + u * 0.3, cy = ly * u + u * 0.3;
    g.beginPath(); g.moveTo(cx, cy + u * 0.12); g.lineTo(cx, cy - u * 0.1); g.moveTo(cx - u * 0.07, cy - u * 0.03); g.lineTo(cx, cy - u * 0.1); g.lineTo(cx + u * 0.07, cy - u * 0.03); g.stroke();
  }
}

/** Furniture: the real object squeezed into its blocks, plus one bold mark for colour-blind players. */
function drawFurniture(g: CanvasRenderingContext2D, kind: PieceKind, w: number, h: number, u: number) {
  const st = FURN[kind] ?? { base: CARD, shade: CARD_SH };
  const W = w * u, H = h * u;
  g.fillStyle = st.base;
  g.fillRect(0, 0, W, H);
  const lw = Math.max(1, u * 0.045);
  g.lineWidth = lw;
  g.strokeStyle = INK;
  const S = (f: () => void, color?: string, stroke = true) => { f(); if (color) fill(g, color); if (stroke) { g.lineWidth = lw; g.strokeStyle = INK; g.stroke(); } };
  switch (kind) {
    case "clock": {
      // 1x4: crown, face, pendulum case, feet
      S(() => rr(g, u * 0.12, u * 0.15, u * 0.76, u * 3.7, u * 0.12), st.base);
      S(() => ell(g, u * 0.5, u * 0.72, u * 0.3, u * 0.3), PAPER);
      g.beginPath(); g.moveTo(u * 0.5, u * 0.72); g.lineTo(u * 0.5, u * 0.52); g.moveTo(u * 0.5, u * 0.72); g.lineTo(u * 0.64, u * 0.8); g.stroke();
      S(() => rr(g, u * 0.26, u * 1.3, u * 0.48, u * 2.1, u * 0.18), st.shade);
      g.beginPath(); g.moveTo(u * 0.5, u * 1.38); g.lineTo(u * 0.5, u * 2.7); g.stroke();
      S(() => ell(g, u * 0.5, u * 2.82, u * 0.14, u * 0.14), TAPE);
      S(() => { g.beginPath(); g.moveTo(u * 0.1, u * 0.2); g.quadraticCurveTo(u * 0.5, -u * 0.05, u * 0.9, u * 0.2); }, undefined);
      break;
    }
    case "basket": {
      S(() => { g.beginPath(); g.moveTo(u * 0.1, u * 0.35); g.lineTo(W - u * 0.1, u * 0.35); g.lineTo(W - u * 0.22, u * 0.9); g.lineTo(u * 0.22, u * 0.9); g.closePath(); }, st.base);
      g.strokeStyle = st.shade; g.lineWidth = Math.max(1, u * 0.05);
      for (let i = 1; i < 6; i++) { g.beginPath(); g.moveTo(u * 0.2 + i * (W - u * 0.4) / 6, u * 0.4); g.lineTo(u * 0.26 + i * (W - u * 0.52) / 6, u * 0.86); g.stroke(); }
      g.beginPath(); g.moveTo(u * 0.16, u * 0.6); g.lineTo(W - u * 0.16, u * 0.6); g.stroke();
      S(() => rr(g, u * 0.1, u * 0.28, W - u * 0.2, u * 0.14, u * 0.07), st.shade);
      S(() => ell(g, W / 2, u * 0.3, u * 0.5, u * 0.08), "#f6b0a8");
      break;
    }
    case "sofa_l": case "sofa_r": {
      // L of 4: "#." "#." "##" (sofa_l) or ".#" ".#" "##" (sofa_r)
      const right = kind === "sofa_r";
      const back = right ? u : 0;
      S(() => rr(g, back + u * 0.1, u * 0.1, u * 0.8, u * 2.8, u * 0.25), st.shade);
      S(() => rr(g, u * 0.1, u * 2.1, W - u * 0.2, u * 0.8, u * 0.25), st.shade);
      // cushions
      for (let i = 0; i < 2; i++) S(() => rr(g, back + u * 0.22, u * 0.25 + i * u * 0.9, u * 0.56, u * 0.8, u * 0.18), st.base);
      S(() => rr(g, (right ? 0 : u) + u * 0.12, u * 2.22, u * 0.76, u * 0.56, u * 0.18), st.base);
      S(() => rr(g, back + u * 0.22, u * 2.22, u * 0.56, u * 0.56, u * 0.18), st.base);
      break;
    }
    case "wardrobe": {
      S(() => rr(g, u * 0.12, u * 0.12, W - u * 0.24, H - u * 0.24, u * 0.12), st.base);
      g.beginPath(); g.moveTo(W / 2, u * 0.2); g.lineTo(W / 2, H - u * 0.2); g.stroke();
      S(() => ell(g, W / 2 - u * 0.15, H / 2, u * 0.06, u * 0.06), TAPE);
      S(() => ell(g, W / 2 + u * 0.15, H / 2, u * 0.06, u * 0.06), TAPE);
      S(() => rr(g, u * 0.25, u * 0.25, u * 0.6, u * 0.5, u * 0.1), st.shade);
      S(() => rr(g, W - u * 0.85, u * 0.25, u * 0.6, u * 0.5, u * 0.1), st.shade);
      break;
    }
    case "teapot": {
      g.fillStyle = PAPER; g.fillRect(0, 0, W, H);
      S(() => ell(g, u * 0.48, u * 0.6, u * 0.28, u * 0.24), st.base);
      S(() => { g.beginPath(); g.moveTo(u * 0.74, u * 0.55); g.quadraticCurveTo(u * 0.95, u * 0.45, u * 0.9, u * 0.3); }, undefined);
      S(() => { g.beginPath(); g.arc(u * 0.18, u * 0.6, u * 0.12, Math.PI * 0.5, Math.PI * 1.5); }, undefined);
      S(() => rr(g, u * 0.36, u * 0.3, u * 0.24, u * 0.1, u * 0.05), st.shade);
      S(() => ell(g, u * 0.48, u * 0.27, u * 0.05, u * 0.05), st.shade);
      break;
    }
    case "lamp": {
      g.fillStyle = "#f4e7c9"; g.fillRect(0, 0, W, H);
      S(() => { g.beginPath(); g.moveTo(u * 0.3, u * 0.15); g.lineTo(u * 0.7, u * 0.15); g.lineTo(u * 0.88, u * 0.75); g.lineTo(u * 0.12, u * 0.75); g.closePath(); }, st.base);
      g.beginPath(); g.moveTo(u * 0.5, u * 0.75); g.lineTo(u * 0.5, u * 2.7); g.lineWidth = lw * 1.6; g.stroke();
      S(() => ell(g, u * 0.5, u * 2.78, u * 0.3, u * 0.1), st.shade);
      g.strokeStyle = "rgba(255,200,80,.6)"; g.lineWidth = lw;
      for (const a of [-0.6, 0, 0.6]) { g.beginPath(); g.moveTo(u * 0.5 + Math.sin(a) * u * 0.25, u * 0.9); g.lineTo(u * 0.5 + Math.sin(a) * u * 0.35, u * 1.05); g.stroke(); }
      break;
    }
    case "table": {
      g.fillStyle = PAPER; g.fillRect(0, 0, W, H);
      S(() => rr(g, u * 0.1, u * 0.28, W - u * 0.2, u * 0.24, u * 0.1), st.base);
      S(() => rr(g, u * 0.3, u * 0.5, u * 0.14, u * 0.38, u * 0.05), st.shade);
      S(() => rr(g, W - u * 0.44, u * 0.5, u * 0.14, u * 0.38, u * 0.05), st.shade);
      S(() => ell(g, W / 2, u * 0.22, u * 0.18, u * 0.08), "#7fb7e0");
      break;
    }
    case "chair": {
      // "##" "#." : backrest across the top, wing down the left
      S(() => rr(g, u * 0.12, u * 0.1, W - u * 0.24, u * 0.7, u * 0.3), st.shade);
      S(() => rr(g, u * 0.1, u * 0.12, u * 0.8, u * 1.76, u * 0.3), st.shade);
      S(() => rr(g, u * 0.3, u * 0.32, W - u * 0.6, u * 0.55, u * 0.22), st.base);
      S(() => rr(g, u * 0.28, u * 0.9, u * 0.5, u * 0.8, u * 0.18), st.base);
      break;
    }
    case "tv": {
      S(() => rr(g, u * 0.15, u * 0.2, W - u * 0.3, u * 0.66, u * 0.14), st.base);
      S(() => rr(g, u * 0.26, u * 0.3, W - u * 0.75, u * 0.46, u * 0.14), "#bfe4e8");
      S(() => ell(g, W - u * 0.32, u * 0.42, u * 0.06, u * 0.06), TAPE);
      S(() => ell(g, W - u * 0.32, u * 0.64, u * 0.06, u * 0.06), HONK);
      g.beginPath(); g.moveTo(W / 2, u * 0.2); g.lineTo(W / 2 - u * 0.3, u * 0.02); g.moveTo(W / 2, u * 0.2); g.lineTo(W / 2 + u * 0.3, u * 0.02); g.stroke();
      break;
    }
    case "plant": {
      g.fillStyle = "#e9f4dc"; g.fillRect(0, 0, W, H);
      S(() => { g.beginPath(); g.moveTo(u * 0.25, u * 1.35); g.lineTo(u * 0.75, u * 1.35); g.lineTo(u * 0.66, u * 1.88); g.lineTo(u * 0.34, u * 1.88); g.closePath(); }, st.base);
      for (const [x, y, r] of [[0.3, 0.5, -0.6], [0.7, 0.45, 0.6], [0.35, 0.95, -0.4], [0.65, 0.9, 0.4], [0.5, 0.25, 0]] as const)
        S(() => ell(g, u * x, u * y, u * 0.12, u * 0.24, r), "#4f9a4a");
      g.beginPath(); g.moveTo(u * 0.5, u * 1.35); g.lineTo(u * 0.5, u * 0.4); g.stroke();
      break;
    }
    case "shelf": {
      S(() => rr(g, u * 0.1, u * 0.12, W - u * 0.2, u * 0.76, u * 0.08), st.base);
      const colors = ["#e46f6f", "#5b9be0", "#f2b134", "#4fbf8a", "#9a78d0", "#ff94bd"];
      for (let i = 0; i < 13; i++) {
        const x = u * 0.22 + i * (W - u * 0.44) / 13, bh = u * (0.42 + ((i * 7) % 5) * 0.05);
        S(() => rr(g, x, u * 0.8 - bh, (W - u * 0.44) / 13 - u * 0.03, bh, u * 0.03), colors[i % colors.length]);
      }
      break;
    }
    case "sewing": {
      g.fillStyle = "#f6dccb"; g.fillRect(0, 0, W, H);
      S(() => rr(g, u * 0.12, u * 0.7, u * 0.76, u * 0.16, u * 0.06), st.shade);
      S(() => { g.beginPath(); g.moveTo(u * 0.2, u * 0.7); g.lineTo(u * 0.2, u * 0.25); g.quadraticCurveTo(u * 0.2, u * 0.18, u * 0.3, u * 0.18); g.lineTo(u * 0.78, u * 0.18); g.lineTo(u * 0.78, u * 0.5); g.lineTo(u * 0.36, u * 0.5); g.lineTo(u * 0.36, u * 0.7); g.closePath(); }, st.base);
      S(() => ell(g, u * 0.28, u * 0.36, u * 0.08, u * 0.08), HONK);
      g.beginPath(); g.moveTo(u * 0.7, u * 0.5); g.lineTo(u * 0.7, u * 0.66); g.stroke();
      break;
    }
    case "piano": {
      S(() => rr(g, u * 0.1, u * 0.1, W - u * 0.2, H - u * 0.2, u * 0.12), st.base);
      S(() => rr(g, u * 0.25, u * 1.0, W - u * 0.5, u * 0.5, u * 0.05), PAPER);
      g.lineWidth = Math.max(1, u * 0.03);
      for (let i = 1; i < 14; i++) { g.beginPath(); g.moveTo(u * 0.25 + i * (W - u * 0.5) / 14, u * 1.0); g.lineTo(u * 0.25 + i * (W - u * 0.5) / 14, u * 1.5); g.stroke(); }
      for (let i = 0; i < 13; i++) if (i % 7 !== 2 && i % 7 !== 6) { g.fillStyle = INK; g.fillRect(u * 0.25 + (i + 0.65) * (W - u * 0.5) / 14, u * 1.0, (W - u * 0.5) / 28, u * 0.3); }
      S(() => rr(g, u * 1.1, u * 0.3, u * 0.8, u * 0.45, u * 0.05), PAPER);
      g.fillStyle = INK; g.font = `700 ${u * 0.3}px Fredoka, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("♪", u * 1.5, u * 0.53);
      break;
    }
    case "aquarium": {
      S(() => rr(g, u * 0.1, u * 0.18, W - u * 0.2, u * 0.68, u * 0.08), st.base);
      g.fillStyle = "rgba(255,255,255,.4)"; g.fillRect(u * 0.18, u * 0.26, W - u * 0.36, u * 0.08);
      for (const [x, c] of [[0.8, "#ff9a3c"], [1.7, "#ff5c5c"], [2.3, "#f2d16b"]] as const) {
        S(() => ell(g, u * x, u * 0.55, u * 0.14, u * 0.09), c);
        S(() => { g.beginPath(); g.moveTo(u * (x + 0.12), u * 0.55); g.lineTo(u * (x + 0.26), u * 0.45); g.lineTo(u * (x + 0.26), u * 0.65); g.closePath(); }, c);
      }
      S(() => rr(g, u * 0.06, u * 0.82, W - u * 0.12, u * 0.1, u * 0.04), "#6c6a64");
      break;
    }
    case "bicycle": {
      // "###" ".#." : frame across, wheel hub below the middle
      g.fillStyle = PAPER; g.fillRect(0, 0, W, H);
      for (const x of [0.6, 2.4]) { S(() => ell(g, u * x, u * 0.62, u * 0.34, u * 0.34)); S(() => ell(g, u * x, u * 0.62, u * 0.05, u * 0.05), INK); }
      g.strokeStyle = HONK; g.lineWidth = lw * 1.6;
      g.beginPath(); g.moveTo(u * 0.6, u * 0.62); g.lineTo(u * 1.3, u * 0.62); g.lineTo(u * 1.8, u * 0.25); g.lineTo(u * 1.1, u * 0.25); g.closePath(); g.moveTo(u * 1.8, u * 0.25); g.lineTo(u * 2.4, u * 0.62); g.stroke();
      g.strokeStyle = INK; g.lineWidth = lw;
      S(() => rr(g, u * 0.95, u * 0.12, u * 0.32, u * 0.1, u * 0.05), INK);
      S(() => ell(g, u * 1.5, u * 1.5, u * 0.28, u * 0.28), st.base);
      g.fillStyle = INK; g.font = `700 ${u * 0.3}px Fredoka, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("🔔", u * 1.5, u * 1.52);
      break;
    }
  }
  mark(g, kind, u);
}

const MARK_ORDER = ["clock", "basket", "sofa_l", "sofa_r", "wardrobe", "teapot", "lamp", "table", "chair", "tv", "plant", "shelf", "sewing", "piano", "aquarium", "bicycle"];

/** One bold silhouette mark per furniture kind, in a paper circle on its last cell. */
function mark(g: CanvasRenderingContext2D, kind: PieceKind, u: number) {
  if (u < 22) return;
  const d = PIECES[kind];
  const [cx0, cy0] = d.cells[d.cells.length - 1]!;
  const x = cx0 * u + u * 0.8, y = cy0 * u + u * 0.8, r = u * 0.14;
  ell(g, x, y, r, r);
  fill(g, PAPER);
  g.lineWidth = Math.max(1, u * 0.03); g.strokeStyle = INK; g.stroke();
  g.fillStyle = INK;
  const k = MARK_ORDER.indexOf(kind);
  const s = r * 0.62;
  g.beginPath();
  switch (k % 8) {
    case 0: g.arc(x, y, s, 0, Math.PI * 2); break; // dot
    case 1: g.moveTo(x, y - s); g.lineTo(x + s, y + s * 0.8); g.lineTo(x - s, y + s * 0.8); g.closePath(); break; // triangle
    case 2: g.rect(x - s * 0.8, y - s * 0.8, s * 1.6, s * 1.6); break; // square
    case 3: g.moveTo(x, y - s); g.lineTo(x + s, y); g.lineTo(x, y + s); g.lineTo(x - s, y); g.closePath(); break; // diamond
    case 4: g.rect(x - s, y - s * 0.3, s * 2, s * 0.6); g.rect(x - s * 0.3, y - s, s * 0.6, s * 2); break; // plus
    case 5: g.rect(x - s, y - s * 0.35, s * 2, s * 0.7); break; // bar
    case 6: g.rect(x - s * 0.35, y - s, s * 0.7, s * 2); break; // pillar
    default: g.moveTo(x, y + s); g.lineTo(x + s, y - s * 0.8); g.lineTo(x - s, y - s * 0.8); g.closePath(); // down triangle
  }
  g.fill();
  if (k >= 8) { ell(g, x, y, s * 0.35, s * 0.35); fill(g, PAPER); } // second set: hollow centre
}

const iconCache = new Map<string, string>();

/** A piece as a data URL for the DOM (tray, Curb, list), `cell` CSS px per cell at 2x. */
export function pieceIcon(kind: PieceKind, cell: number, label?: string): string {
  const key = `${kind}|${cell}|${label ?? ""}`;
  let u = iconCache.get(key);
  if (!u) { u = drawPiece(kind, cell * 2, null, label).toDataURL(); iconCache.set(key, u); }
  return u;
}

// ------------------------------------------------------------ Pfeffer the cat

export type CatPose = "sleep" | "peek" | "awake" | "basket" | "sit";

/** The chubby grey-black cat, in a 100x100 box. */
export function drawCat(pose: CatPose, size: number): HTMLCanvasElement {
  const [c, g] = canvas(size, size);
  g.scale(size / 100, size / 100);
  const fur = "#5a5560", furSh = "#45414b", belly = "#8c8790";
  if (pose === "basket") {
    ell(g, 50, 78, 44, 16); fill(g, "#d8a24a"); ink(g);
    g.beginPath(); g.moveTo(8, 72); g.lineTo(18, 94); g.lineTo(82, 94); g.lineTo(92, 72); g.closePath(); fill(g, "#d8a24a"); ink(g);
    g.strokeStyle = "#b5822f"; g.lineWidth = DETAIL;
    for (let i = 1; i < 7; i++) { g.beginPath(); g.moveTo(10 + i * 12, 74); g.lineTo(18 + i * 10.5, 92); g.stroke(); }
  }
  const sit = pose === "awake" || pose === "sit" || pose === "basket";
  if (!sit) {
    // curled up: one round loaf, tail around the front
    ell(g, 50, 64, 38, 26); fill(g, fur); ink(g);
    ell(g, 54, 70, 22, 12); fill(g, belly);
    g.beginPath(); g.moveTo(84, 70); g.quadraticCurveTo(80, 92, 46, 88); g.quadraticCurveTo(26, 86, 24, 80); g.lineWidth = 9; g.strokeStyle = furSh; g.stroke();
    g.lineWidth = LINE; g.strokeStyle = INK;
    g.beginPath(); g.moveTo(84, 70); g.quadraticCurveTo(80, 92, 46, 88); g.stroke();
    head(g, 30, 56, pose === "peek" ? "peek" : "closed");
  } else {
    const by = pose === "basket" ? 6 : 0;
    ell(g, 54, 66 + by, 26, 28); fill(g, fur); ink(g);
    ell(g, 54, 74 + by, 14, 16); fill(g, belly);
    if (pose !== "basket") {
      g.beginPath(); g.moveTo(76, 84); g.quadraticCurveTo(98, 78, 90, 56); g.lineWidth = 8; g.strokeStyle = furSh; g.stroke();
      g.lineWidth = LINE; g.strokeStyle = INK; g.beginPath(); g.moveTo(76, 84); g.quadraticCurveTo(98, 78, 90, 56); g.stroke();
      for (const x of [44, 62]) { ell(g, x, 92, 8, 5); fill(g, fur); ink(g, DETAIL); }
    }
    head(g, 52, 38 + by, "open");
  }
  return c;

  function head(g: CanvasRenderingContext2D, x: number, y: number, eyes: "closed" | "peek" | "open") {
    // ears
    for (const s of [-1, 1]) {
      g.beginPath(); g.moveTo(x + s * 8, y - 14); g.lineTo(x + s * 20, y - 30); g.lineTo(x + s * 22, y - 8); g.closePath(); fill(g, fur); ink(g);
      g.beginPath(); g.moveTo(x + s * 12, y - 15); g.lineTo(x + s * 19, y - 24); g.lineTo(x + s * 19, y - 12); g.closePath(); fill(g, "#f6b0a8");
    }
    ell(g, x, y, 22, 19); fill(g, fur); ink(g);
    // muzzle
    ell(g, x, y + 7, 10, 7); fill(g, belly);
    g.beginPath(); g.moveTo(x - 2.5, y + 4); g.lineTo(x + 2.5, y + 4); g.lineTo(x, y + 7); g.closePath(); fill(g, "#f6b0a8");
    g.beginPath(); g.moveTo(x, y + 7); g.quadraticCurveTo(x - 3, y + 11, x - 6, y + 9); g.moveTo(x, y + 7); g.quadraticCurveTo(x + 3, y + 11, x + 6, y + 9); ink(g, DETAIL);
    // whiskers
    g.strokeStyle = "#d8d2da"; g.lineWidth = 1.4;
    for (const s of [-1, 1]) for (const dy of [-1, 3]) { g.beginPath(); g.moveTo(x + s * 10, y + 6 + dy * 0.6); g.lineTo(x + s * 26, y + 3 + dy * 1.6); g.stroke(); }
    // eyes
    for (const s of [-1, 1]) {
      const ex = x + s * 9, ey = y - 3;
      if (eyes === "closed" || (eyes === "peek" && s === -1)) {
        g.beginPath(); g.arc(ex, ey - 1, 4.5, 0.15 * Math.PI, 0.85 * Math.PI); ink(g, DETAIL);
      } else {
        ell(g, ex, ey, 5, eyes === "peek" ? 3.5 : 5.5); fill(g, "#e8d26a"); ink(g, DETAIL);
        ell(g, ex, ey, 1.6, eyes === "peek" ? 2.8 : 4.2); fill(g, INK);
      }
    }
  }
}

// ------------------------------------------------------------ people

export type Who = "hilde" | "gerda" | "kurt" | "mia" | "ferdl";
export type Mood = "happy" | "cheer" | "frown" | "sip";

interface Look { body: string; skin: string; hair: string; tall: number; glasses?: boolean; bun?: boolean; cap?: string; hat?: string; tache?: boolean; pony?: boolean; bald?: boolean; pencil?: boolean }
const LOOKS: Record<Who, Look> = {
  hilde: { body: "#b678b0", skin: "#f6cfb0", hair: "#e4e1ea", tall: 0, glasses: true, bun: true, pencil: true },
  gerda: { body: "#e0787e", skin: "#f3c6a5", hair: "#d8d0c8", tall: 8, glasses: true, hat: "#5b9be0" },
  kurt: { body: "#8d6e4f", skin: "#efbf9a", hair: "#9a8a7a", tall: 6, tache: true, bald: true },
  mia: { body: "#f2b134", skin: "#e8b48f", hair: "#6b3f2a", tall: 2, pony: true },
  ferdl: { body: "#4f9a6a", skin: "#f0c3a0", hair: "#7a5a3c", tall: 14, cap: "#6c6a64" },
};

/** A character standing, in a 100 x 140 box (feet at the bottom). */
export function drawPerson(who: Who, mood: Mood, size: number): HTMLCanvasElement {
  const L = LOOKS[who];
  const [c, g] = canvas(size, size * 1.4);
  g.scale(size / 100, size / 100);
  const top = 30 - L.tall;
  // legs
  g.fillStyle = INK;
  for (const x of [40, 60]) { rr(g, x - 6, 112, 12, 22, 5); fill(g, "#4a4450"); ink(g, DETAIL); ell(g, x, 134, 10, 5); fill(g, INK); }
  // body (cardigan)
  g.beginPath(); g.moveTo(26, 118); g.quadraticCurveTo(22, top + 52, 50, top + 46); g.quadraticCurveTo(78, top + 52, 74, 118); g.closePath(); fill(g, L.body); ink(g);
  g.beginPath(); g.moveTo(50, top + 50); g.lineTo(50, 116); ink(g, DETAIL);
  for (const y of [top + 62, top + 74, top + 86]) { ell(g, 54, y, 1.8, 1.8); fill(g, INK); }
  // arms
  const armUp = mood === "cheer";
  for (const s of [-1, 1]) {
    g.beginPath();
    if (armUp) { g.moveTo(50 + s * 20, top + 58); g.quadraticCurveTo(50 + s * 34, top + 44, 50 + s * 34, top + 26); }
    else if (mood === "sip" && s === 1) { g.moveTo(70, top + 58); g.quadraticCurveTo(80, top + 70, 62, top + 56); }
    else { g.moveTo(50 + s * 20, top + 58); g.quadraticCurveTo(50 + s * 30, top + 78, 50 + s * 26, top + 92); }
    g.lineWidth = 11; g.strokeStyle = L.body; g.stroke(); g.lineWidth = LINE; g.strokeStyle = INK; g.stroke();
    const hx = armUp ? 50 + s * 34 : mood === "sip" && s === 1 ? 60 : 50 + s * 26, hy = armUp ? top + 24 : mood === "sip" && s === 1 ? top + 54 : top + 94;
    ell(g, hx, hy, 6, 6); fill(g, L.skin); ink(g, DETAIL);
  }
  if (mood === "sip") { rr(g, 52, top + 40, 14, 14, 3); fill(g, PAPER); ink(g, DETAIL); g.beginPath(); g.arc(68, top + 47, 4, -Math.PI / 2, Math.PI / 2); ink(g, DETAIL); }
  // head
  const hy = top + 24;
  if (L.pony) { ell(g, 70, hy - 4, 9, 16, 0.5); fill(g, L.hair); ink(g); }
  if (L.bun) { ell(g, 50, hy - 24, 12, 10); fill(g, L.hair); ink(g); }
  ell(g, 50, hy, 22, 22); fill(g, L.skin); ink(g);
  if (!L.bald) { g.beginPath(); g.arc(50, hy - 2, 22, Math.PI * 1.05, Math.PI * 1.95); g.quadraticCurveTo(50, hy - 12, 29, hy - 8); fill(g, L.hair); ink(g, DETAIL); }
  else { g.beginPath(); g.arc(29, hy + 2, 5, 0, Math.PI * 2); g.arc(71, hy + 2, 5, 0, Math.PI * 2); fill(g, L.hair); }
  if (L.cap) { g.beginPath(); g.ellipse(50, hy - 14, 23, 10, 0, Math.PI, 0); g.lineTo(80, hy - 12); g.lineTo(73, hy - 9); g.closePath(); fill(g, L.cap); ink(g); }
  if (L.hat) { ell(g, 50, hy - 16, 28, 6); fill(g, L.hat); ink(g); rr(g, 36, hy - 34, 28, 18, 8); fill(g, L.hat); ink(g); ell(g, 60, hy - 30, 4, 4); fill(g, "#ffd36b"); }
  if (L.pencil) { g.save(); g.translate(28, hy - 10); g.rotate(-0.9); rr(g, -2.5, -12, 5, 22, 1.5); fill(g, "#f2d16b"); ink(g, 1.6); g.restore(); }
  // face
  const eyeY = hy + 1;
  for (const s of [-1, 1]) {
    if (mood === "cheer") { g.beginPath(); g.arc(50 + s * 8, eyeY + 1, 3.5, Math.PI * 1.1, Math.PI * 1.9); ink(g, DETAIL); }
    else { ell(g, 50 + s * 8, eyeY, 2.4, 3); fill(g, INK); }
    if (mood === "frown") { g.beginPath(); g.moveTo(50 + s * 4, eyeY - 7); g.lineTo(50 + s * 12, eyeY - 5); ink(g, DETAIL); }
  }
  if (L.glasses) {
    for (const s of [-1, 1]) { ell(g, 50 + s * 8, eyeY, 6.5, 5.5); ink(g, 1.8); }
    g.beginPath(); g.moveTo(48.5, eyeY); g.lineTo(51.5, eyeY); g.moveTo(43.5, eyeY + 4); g.quadraticCurveTo(34, hy + 30, 46, top + 52); ink(g, 1.2);
  }
  ell(g, 36, hy + 9, 4, 2.5); fill(g, "rgba(255,120,120,.35)");
  ell(g, 64, hy + 9, 4, 2.5); fill(g, "rgba(255,120,120,.35)");
  if (L.tache) { g.beginPath(); g.ellipse(45, hy + 10, 6, 3, 0.2, 0, Math.PI * 2); g.ellipse(55, hy + 10, 6, 3, -0.2, 0, Math.PI * 2); fill(g, L.hair); }
  g.beginPath();
  if (mood === "frown") { g.moveTo(44, hy + 14); g.quadraticCurveTo(50, hy + 10, 56, hy + 14); }
  else if (mood === "cheer") { g.moveTo(42, hy + 10); g.quadraticCurveTo(50, hy + 22, 58, hy + 10); g.closePath(); fill(g, "#a8413c"); }
  else if (mood !== "sip") { g.moveTo(44, hy + 12); g.quadraticCurveTo(50, hy + 17, 56, hy + 12); }
  ink(g, DETAIL);
  return c;
}

/** A mover's round head in their colour with their initial. */
export function drawHead(color: number, initial: string, size: number): HTMLCanvasElement {
  const [c, g] = canvas(size, size);
  const r = size / 2 - size * 0.06;
  ell(g, size / 2, size / 2, r, r);
  fill(g, MOVER_COLORS[color % 6]!);
  g.lineWidth = size * 0.07; g.strokeStyle = INK; g.stroke();
  g.fillStyle = INK;
  g.font = `700 ${size * 0.46}px Fredoka, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(initial.slice(0, 1).toUpperCase(), size / 2, size / 2 + size * 0.03);
  return c;
}

// ------------------------------------------------------------ the street, the van, the floor

/** Sky colours by local hour: morning, noon, evening, night. */
export function skyAt(hour: number): [string, string] {
  if (hour < 6 || hour >= 21) return ["#3b4a78", "#6a6fa0"];
  if (hour < 10) return ["#ffd9b0", "#fff1d9"];
  if (hour < 17) return ["#a9dcf2", "#e3f4fa"];
  return ["#f7a98a", "#ffd8b8"];
}

/** The street strip background: sky, Hilde's house on the left, the sidewalk. */
export function drawStreet(w: number, h: number, hour: number, res: number): HTMLCanvasElement {
  const [c, g] = canvas(w * res, h * res);
  g.scale(res, res);
  const [s0, s1] = skyAt(hour);
  const grd = g.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, s0);
  grd.addColorStop(1, s1);
  g.fillStyle = grd;
  g.fillRect(0, 0, w, h);
  // sun or moon
  const night = hour < 6 || hour >= 21;
  ell(g, w * 0.86, h * 0.26, h * 0.12, h * 0.12);
  fill(g, night ? "#f3f0d8" : "#ffd66b");
  // a cloud
  if (!night) { g.globalAlpha = 0.8; for (const [x, r] of [[0.52, 0.09], [0.57, 0.12], [0.62, 0.08]] as const) { ell(g, w * x, h * 0.22, h * r * 1.4, h * r); fill(g, "#fff"); } g.globalAlpha = 1; }
  // Hilde's house
  const hw = Math.min(w * 0.3, h * 1.1), hx = w * 0.02, gy = h * 0.86, hh = h * 0.58;
  g.beginPath(); g.moveTo(hx, gy - hh * 0.62); g.lineTo(hx + hw / 2, gy - hh); g.lineTo(hx + hw, gy - hh * 0.62); g.closePath(); fill(g, "#c25b4f"); ink(g, 2);
  rr(g, hx + hw * 0.08, gy - hh * 0.62, hw * 0.84, hh * 0.62, 2); fill(g, "#f5e3c8"); ink(g, 2);
  rr(g, hx + hw * 0.42, gy - hh * 0.34, hw * 0.18, hh * 0.34, 2); fill(g, "#7a5a3c"); ink(g, 1.6);
  rr(g, hx + hw * 0.16, gy - hh * 0.48, hw * 0.18, hh * 0.18, 2); fill(g, night ? "#ffe08a" : "#bfe4e8"); ink(g, 1.6);
  rr(g, hx + hw * 0.66, gy - hh * 0.48, hw * 0.18, hh * 0.18, 2); fill(g, night ? "#ffe08a" : "#bfe4e8"); ink(g, 1.6);
  // flowers by the door
  for (let i = 0; i < 4; i++) { ell(g, hx + hw * (0.14 + i * 0.06), gy - 3, 2.2, 2.2); fill(g, ["#ff5c5c", "#f2d16b", "#ff94bd", "#9a78d0"][i]!); }
  // sidewalk and street
  g.fillStyle = "#cfc6b8"; g.fillRect(0, gy, w, h - gy);
  g.strokeStyle = "rgba(43,36,32,.25)"; g.lineWidth = 1;
  for (let x = 0; x < w; x += 22) { g.beginPath(); g.moveTo(x, gy); g.lineTo(x, h); g.stroke(); }
  g.beginPath(); g.moveTo(0, gy); g.lineTo(w, gy); ink(g, 2);
  return c;
}

/** The van seen from the side (body + cab), w x h px at `res`. The roof is at y = h * 0.18. */
export function drawVanSide(w: number, h: number, res: number, stickers = 0, label = ""): HTMLCanvasElement {
  const [c, g] = canvas(w * res, h * res);
  g.scale(res, res);
  const roof = h * 0.18, floor = h * 0.8, cabX = w * 0.72;
  // cargo body
  rr(g, w * 0.02, roof, cabX - w * 0.02, floor - roof, 6); fill(g, VAN); ink(g, 2.4);
  g.fillStyle = VAN_SH; g.fillRect(w * 0.03, floor - h * 0.1, cabX - w * 0.04, h * 0.08);
  // HILDE lettering stripe
  const ly = roof + (floor - roof) * 0.32, lh = (floor - roof) * 0.24;
  rr(g, w * 0.08, ly, cabX - w * 0.16, lh, 4); fill(g, PAPER); ink(g, 1.6);
  if (label) {
    g.fillStyle = HONK;
    g.textAlign = "center";
    g.textBaseline = "middle";
    let fs = lh * 0.8;
    g.font = `700 ${fs}px Fredoka, sans-serif`;
    const text = label;
    const max = cabX - w * 0.2;
    while (fs > 6 && g.measureText(text).width > max) { fs -= 0.5; g.font = `700 ${fs}px Fredoka, sans-serif`; }
    g.fillText(text, (w * 0.08 + cabX - w * 0.08) / 2, ly + lh / 2 + 0.5);
  }
  // stickers for every honked van
  for (let i = 0; i < Math.min(stickers, 6); i++) {
    const sx = w * 0.12 + i * Math.min(16, (cabX - w * 0.2) / 6), sy = floor - h * 0.17;
    ell(g, sx, sy, 6, 6); fill(g, ["#ff5c5c", "#f2d16b", "#5b9be0", "#ff94bd", "#4fbf8a", "#9a78d0"][i % 6]!); ink(g, 1.2);
    g.fillStyle = INK; g.font = "700 7px Fredoka, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("★", sx, sy + 0.5);
  }
  // cab
  g.beginPath(); g.moveTo(cabX, floor); g.lineTo(cabX, roof + h * 0.08); g.quadraticCurveTo(cabX, roof, cabX + w * 0.06, roof); g.lineTo(w * 0.86, roof); g.quadraticCurveTo(w * 0.97, roof + h * 0.2, w * 0.98, floor * 0.7); g.lineTo(w * 0.98, floor); g.closePath(); fill(g, VAN); ink(g, 2.4);
  g.beginPath(); g.moveTo(cabX + w * 0.03, roof + h * 0.1); g.lineTo(w * 0.85, roof + h * 0.1); g.quadraticCurveTo(w * 0.92, roof + h * 0.2, w * 0.93, floor * 0.56); g.lineTo(cabX + w * 0.03, floor * 0.56); g.closePath(); fill(g, "#cdeef2"); ink(g, 1.8);
  // headlight, bumper
  ell(g, w * 0.965, floor * 0.78, 3, 4); fill(g, "#fff3b0"); ink(g, 1.4);
  rr(g, w * 0.9, floor - 3, w * 0.1, 6, 3); fill(g, "#8d8a83"); ink(g, 1.4);
  // wheels
  for (const x of [w * 0.2, w * 0.82]) { ell(g, x, floor + h * 0.02, h * 0.14, h * 0.14); fill(g, INK); ell(g, x, floor + h * 0.02, h * 0.06, h * 0.06); fill(g, "#cfc6b8"); }
  // roof rack rail
  g.beginPath(); g.moveTo(w * 0.06, roof - 3); g.lineTo(cabX - w * 0.02, roof - 3); ink(g, 2);
  for (const x of [w * 0.1, w * 0.36, w * 0.62]) { g.beginPath(); g.moveTo(x, roof - 3); g.lineTo(x, roof); ink(g, 2); }
  return c;
}

/** One strapped bundle on the roof rack (w x h px). */
export function drawBundle(w: number, h: number, res: number, tint = 0): HTMLCanvasElement {
  const [c, g] = canvas(w * res, h * res);
  g.scale(res, res);
  rr(g, 1.5, 1.5, w - 3, h - 3, 3);
  fill(g, ["#d9a86c", "#e3b57c", "#cf9c60"][tint % 3]!);
  ink(g, 1.6);
  g.fillStyle = STRAP;
  for (const x of [w * 0.25, w * 0.7]) g.fillRect(x - 2, 1.5, 4, h - 3);
  return c;
}

/** The plywood cargo floor with its 8x8 grid (size px square at `res`). */
export function drawFloor(size: number, res: number): HTMLCanvasElement {
  const [c, g] = canvas(size * res, size * res);
  g.scale(res, res);
  const pad = size * 0.03, cell = (size - pad * 2) / 8;
  rr(g, 0, 0, size, size, size * 0.03); fill(g, "#9a6b3e"); ink(g, 2.4);
  rr(g, pad, pad, size - pad * 2, size - pad * 2, size * 0.015); fill(g, PLY);
  // wood grain
  g.strokeStyle = "rgba(160,110,60,.16)"; g.lineWidth = 1;
  for (let i = 0; i < 26; i++) {
    const y = pad + ((i * 37) % 100) / 100 * (size - pad * 2);
    g.beginPath(); g.moveTo(pad, y); g.bezierCurveTo(size * 0.3, y + 4, size * 0.6, y - 4, size - pad, y + 2); g.stroke();
  }
  // grid
  g.strokeStyle = PLY_SH; g.lineWidth = Math.max(1, cell * 0.04);
  for (let i = 1; i < 8; i++) {
    g.beginPath(); g.moveTo(pad + i * cell, pad); g.lineTo(pad + i * cell, size - pad); g.stroke();
    g.beginPath(); g.moveTo(pad, pad + i * cell); g.lineTo(size - pad, pad + i * cell); g.stroke();
  }
  // nail heads at the corners of the cells
  g.fillStyle = "rgba(120,80,40,.35)";
  for (let y = 1; y < 8; y++) for (let x = 1; x < 8; x++) { ell(g, pad + x * cell, pad + y * cell, cell * 0.04, cell * 0.04); g.fill(); }
  return c;
}

/** A sticky note square in a mover's colour. */
export function drawNote(color: number, size: number): HTMLCanvasElement {
  const [c, g] = canvas(size, size);
  const m = size * 0.1;
  g.save();
  g.translate(size / 2, size / 2);
  g.rotate(-0.06);
  rr(g, -size / 2 + m, -size / 2 + m, size - 2 * m, size - 2 * m, size * 0.05);
  g.globalAlpha = 0.82;
  fill(g, MOVER_COLORS[color % 6]!);
  g.globalAlpha = 1;
  g.lineWidth = Math.max(1, size * 0.04); g.strokeStyle = INK; g.stroke();
  g.fillStyle = "rgba(255,255,255,.55)";
  g.fillRect(-size * 0.18, -size / 2 + m - size * 0.04, size * 0.36, size * 0.12);
  g.restore();
  return c;
}

/** The app icon: the green van with a box on the roof and Pfeffer at the window (SVG data URL). */
export const ICON_SVG = "data:image/svg+xml," + encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><rect width='100' height='100' rx='22' fill='${PAPER}'/>` +
  `<rect x='30' y='18' width='26' height='18' rx='3' fill='${CARD}' stroke='${INK}' stroke-width='4'/><rect x='41' y='18' width='5' height='18' fill='${TAPE}'/>` +
  `<path d='M10 36h52v36H10z' fill='${VAN}' stroke='${INK}' stroke-width='5' stroke-linejoin='round'/>` +
  `<path d='M62 42h14q10 6 12 18v12H62z' fill='${VAN}' stroke='${INK}' stroke-width='5' stroke-linejoin='round'/>` +
  `<path d='M66 47h9q6 4 7 11H66z' fill='#cdeef2' stroke='${INK}' stroke-width='3'/>` +
  `<circle cx='71' cy='55' r='4' fill='#5a5560'/><path d='M67 52l2-4 2 3M75 52l-2-4-2 3' fill='#5a5560' stroke='${INK}' stroke-width='1.2'/>` +
  `<circle cx='26' cy='74' r='8' fill='${INK}'/><circle cx='74' cy='74' r='8' fill='${INK}'/></svg>`);
