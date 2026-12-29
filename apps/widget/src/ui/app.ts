/**
 * Screens and chrome (DOM): home, the van screen (HUD, news strip, the Pixi stage, the Curb, your
 * tray, actions), sheets (Hilde's list, notes, settings, help, full screen tip) and toasts.
 * Phone first: portrait at 380x700 (360x640 must work); landscape (>= 5/4) puts the van left and
 * the Curb, tray and actions right. Tap targets >= 48 px, safe-area insets.
 */
import {
  curbPerDay, deliveriesOn, isBox, medalDef, PIECES, packedCount, SOLO_ME, type LogEntry, type MedalId, type Note, type NotePreset, type PieceKind, type Src,
} from "@honkhilde/sim";
import { isMuted, setMuted, sfx, unlockAudio } from "../audio";
import { drawPerson, ICON_SVG, labelOf, MOVER_COLORS, pieceIcon } from "../art/draw";
import { RoomGame, SoloGame, type Game } from "../game";
import { getLang, onLang, setLang, t, tk, tn, type Key } from "../i18n";
import { medalName, reportMedal, reportProgress } from "../net/marcade";
import { VanView, type ViewInfo } from "../render/van";
import type { Store, Toast } from "../state";
import { Drag, preview, tapAnchor } from "./drag";
import { Fullscreen } from "./fullscreen";
import { reduced } from "./motion";

type Kid = Node | string | number | null | undefined | false;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, unknown> = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") el.className = String(v);
    else if (k === "text") el.textContent = String(v);
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v as EventListener);
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, String(v));
  }
  for (const c of kids) if (c !== null && c !== undefined && c !== false) el.append(typeof c === "number" ? String(c) : c);
  return el;
}

const PRESETS: NotePreset[] = ["sofa_here", "dont_block", "clock_corner", "your_turn", "lure_cat"];
const fmtDur = (ms: number) => {
  const m = Math.max(1, Math.ceil(ms / 60_000));
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ""}`.trim() : `${m} min`;
};

const FS_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>`;
const GEAR_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/></svg>`;

export class App {
  private ui = document.getElementById("ui")!;
  private view: VanView | null = null;
  private game: Game | null = null;
  private drag: Drag;
  private fs: Fullscreen;
  private sel: { src: Src; kind: PieceKind } | null = null;
  private mode: "play" | "note" | "ferdl" = "play";
  private noteCells: number[] = [];
  private offs: (() => void)[] = [];
  private screen: "home" | "van" = "home";
  private els: Record<string, HTMLElement> = {};
  private newsLine = "";
  private newsTimer = 0;
  private hudTimer = 0;
  private bootAt = Date.now();
  /** "Start a van" answered busy (others played, no van seen yet): the next tap starts anyway */
  private forceStart = false;
  private endShown = "";
  private sheetEl: HTMLElement | null = null;

  constructor(private store: Store) {
    this.fs = new Fullscreen(store.room);
    this.drag = new Drag({
      view: () => this.view,
      st: () => this.game?.st() ?? null,
      usable: (src) => this.usable(src),
      drop: (src, x, y) => this.drop(src, x, y),
      select: (sel) => { if (!sel && !this.sel) return; this.sel = sel; this.renderPanel(); },
    });
    onLang(() => { if (this.screen === "home") this.home(); else { this.renderHud(); this.renderPanel(); this.renderOverlay(); } });
    store.on((why) => this.onStore(why));
    this.fs.onChange(() => document.querySelectorAll<HTMLButtonElement>(".fs-btn").forEach((b) => this.fsLabel(b)));
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") this.closeSheet();
      if ((e.key === "f" || e.key === "F") && !(e.target instanceof HTMLInputElement)) void this.fsPress();
    });
    // the first gesture anywhere unlocks audio
    document.addEventListener("pointerdown", () => unlockAudio(), { capture: true, once: true });
  }

  // ------------------------------------------------------------ store events

  private onStore(why: string) {
    if (why === "toast") this.drainToasts();
    if (why === "load" || why === "change" || why === "van" || why === "sync" || why === "end" || why === "movers") this.progress();
    if (this.screen === "home") { if (why === "load" || why === "van" || why === "change" || why === "sync") this.renderRoomCard(); return; }
    if (this.game?.kind !== "room") return;
    if (why === "change" || why === "van") this.feed();
    if (why === "movers" || why === "names") { this.renderHud(); this.renderPanel(); }
    if (why === "end") this.showEnd();
    if (why === "load" || why === "sync") { this.feed(); this.renderOverlay(); }
  }

  private drainToasts() {
    const ts = this.store.toasts.splice(0);
    for (const x of ts) this.toastFor(x);
  }

  private toastFor(x: Toast) {
    const s = this.store;
    switch (x.k) {
      case "bounced": this.toast(x.by ? t("toast.bounced", { who: s.name(x.by) }) : t("toast.bouncedAnon"), "warn"); sfx("plop"); break;
      case "taken": this.toast(t("toast.taken"), "warn"); break;
      case "nofit": this.toast(t("toast.nofit"), "warn"); break;
      case "invalid": this.toast(t("toast.invalid"), "warn"); break;
      case "rebound": this.toast(x.lost ? tn("toast.reboundLost", x.lost, { who: s.name(x.by) }) : t("toast.rebound", { who: s.name(x.by) }), x.lost ? "warn" : "info"); break;
      case "medal": {
        reportMedal(s.room, x.id);
        this.toast(t("toast.medal", { icon: medalIcon(x.id), name: medalName(x.id) }), "medal");
        sfx("chime", 6);
        break;
      }
      case "credit": this.toast(t("toast.credit"), "medal"); break;
      case "sendFailed": this.toast(t("toast.sendFailed"), "warn"); break;
      case "openState": this.toast(t(x.r === "ok" ? "toast.openOk" : x.r === "denied" ? "toast.openDenied" : "toast.openFailed")); break;
    }
  }

  /**
   * io.marcade.progress after every change: the room's daily stars and level, or the Daily Van's
   * stars while that is open. reportProgress() skips repeats of the same values.
   */
  private progress() {
    const s = this.store, g = this.game;
    if (g instanceof SoloGame && g.kind === "daily") { reportProgress(s.room, g.stars(), s.level()); return; }
    if (s.loaded) reportProgress(s.room, s.stars(), s.level());
  }

  // ------------------------------------------------------------ home

  home() {
    this.teardown();
    this.screen = "home";
    const hilde = drawPerson("hilde", "happy", 120).toDataURL();
    const card = h("div", { class: "panel room-card", "data-testid": "room-card" });
    this.els.roomCard = card;
    this.ui.replaceChildren(h("div", { class: "screen home" },
      h("div", { class: "top" },
        h("img", { class: "logo", src: ICON_SVG, alt: "" }),
        h("div", { class: "grow" }),
        this.langBtn(), this.soundBtn(), this.iconBtn(GEAR_SVG, t("settings"), () => this.settingsSheet()), this.fsButton()),
      h("div", { class: "brand" },
        h("img", { class: "hilde", src: hilde, alt: "" }),
        h("h1", { text: t("title") }),
        h("p", { text: t("tagline") })),
      card,
      h("div", { class: "solo" },
        this.bigBtn(t("practice"), t("practiceSub"), "sky", () => this.openSolo("practice"), "btn-practice"),
        this.bigBtn(t("daily"), t("dailySub"), "sun", () => this.openSolo("daily"), "btn-daily")),
      h("button", { class: "link", onclick: () => this.helpSheet(), text: t("help") }),
      this.store.room.mode === "local" ? h("p", { class: "muted center local", text: t("local") }) : null,
    ));
    this.renderRoomCard();
    this.progress();
    this.hudTimer = window.setInterval(() => { if (!this.store.loaded) this.renderRoomCard(); }, 1000);
  }

  private renderRoomCard() {
    const card = this.els.roomCard;
    if (!card) return;
    const s = this.store;
    const kids: Kid[] = [];
    if (!s.loaded) {
      const secs = Math.floor((Date.now() - this.bootAt) / 1000);
      const noApi = s.room.mode === "matrix" && secs >= 8 && !(s.room.handshake?.() ?? true);
      kids.push(h("p", { class: "status", text: noApi ? t("bootNoApi") : t("bootWaiting", { s: secs }) }));
    } else {
      const v = s.van, st = s.rep?.st;
      if (v && st && !st.ended) {
        kids.push(h("small", { text: t("vanFor", { who: tk(`mover.${this.moverOf(v.gen)}`) }) }));
        kids.push(h("p", { class: "status", text: `${t("dayOf", { d: st.day + 1, n: v.days })} · ${t("packedOf", { p: packedCount(st), n: st.list.length })}` }));
      } else if (s.sync.syncing()) kids.push(h("p", { class: "status", text: t("syncing") }));
      else kids.push(h("h2", { text: t("noVan") }), h("p", { class: "status", text: t("noVanSub") }));
    }
    // No van in the room yet: one tap starts it (no second "No van yet" card in the van screen).
    const noVan = () => s.loaded && !s.van && !s.sync.syncing();
    kids.push(this.bigBtn(t(noVan() ? "startVan" : "letsPack"), undefined, "leaf big", () => {
      unlockAudio();
      sfx("click");
      const fresh = noVan();
      this.openRoom();
      const btn = fresh ? this.els.overlay?.querySelector<HTMLButtonElement>('[data-testid="btn-start"]') : null;
      if (btn) void this.start(btn);
    }, "btn-pack"));
    card.replaceChildren(...kids.filter(Boolean) as Node[]);
  }

  private moverOf(gen: number) { return gen <= 1 ? "hilde" : ["hilde2", "gerda", "kurt", "mia"][(gen - 1) % 4]!; }

  // ------------------------------------------------------------ the van screen

  openRoom() { this.mountVan(new RoomGame(this.store)); }

  openSolo(kind: "practice" | "daily", fresh = false) {
    unlockAudio();
    sfx("click");
    this.mountVan(new SoloGame(kind, { you: t("you") }, undefined, fresh));
  }

  private teardown() {
    this.offs.forEach((f) => f());
    this.offs = [];
    this.drag.cancel();
    this.view?.destroy();
    this.view = null;
    this.game = null;
    this.sel = null;
    this.mode = "play";
    this.noteCells = [];
    this.endShown = "";
    clearInterval(this.hudTimer);
    this.els = {};
    this.closeSheet();
  }

  private mountVan(game: Game) {
    this.teardown();
    this.screen = "van";
    this.game = game;
    const stage = h("div", { class: "stage", "data-testid": "stage" });
    const overlay = h("div", { class: "overlay" });
    stage.append(overlay);
    this.els = {
      hud: h("header", { class: "hud" }),
      news: h("div", { class: "news", "aria-live": "polite" }),
      stage, overlay,
      curb: h("section", { class: "curb", "data-testid": "curb" }),
      tray: h("section", { class: "tray", "data-testid": "tray" }),
      actions: h("div", { class: "actions" }),
      toasts: h("div", { class: "toasts", "aria-live": "polite" }),
    };
    this.els.side = h("div", { class: "side" }, this.els.curb, this.els.tray, this.els.actions);
    this.ui.replaceChildren(h("div", { class: `screen van-screen ${game.kind}` },
      this.els.hud, this.els.news,
      h("div", { class: "main" }, stage, this.els.side),
      this.els.toasts));
    const view = new VanView(stage, {
      onCellTap: (x, y) => this.cellTap(x, y),
      onCellLong: (x, y) => this.cellLong(x, y),
      onHooray: () => this.hooray(),
      reserveRight: () => (matchMedia("(min-aspect-ratio: 5/4)").matches ? this.els.side?.offsetWidth ?? 0 : 0),
    });
    this.view = view;
    void view.init().then(() => {
      if (this.view !== view) return;
      const st = game.st();
      if (st) view.jump(st, this.info());
      this.renderOverlay();
      if (game.settled()) this.showEnd(true);
    });
    if (game.kind !== "room") this.offs.push(game.on((why) => { if (why === "change") { this.feed(); this.progress(); } if (why === "end") this.showEnd(); }));
    this.progress();
    this.renderHud();
    this.renderPanel();
    this.renderOverlay();
    if (game.kind === "room") { this.sinceLastVisit(); this.store.markSeen(); }
    this.hudTimer = window.setInterval(() => this.renderHud(), 30_000);
  }

  private info(): ViewInfo {
    const g = this.game!;
    return {
      me: g.me,
      name: (u) => (u === SOLO_ME ? "★" : g.name(u)),
      color: (u) => g.color(u),
      who: ((m) => (m === "hilde2" ? "hilde" : m))(g.mover()),
      stickers: g.kind === "room" ? this.store.mover.vans : 0,
      vanLabel: `${(g.mover() === "hilde2" ? "hilde" : g.mover()).toUpperCase()} · ${t("vanMoving")}`,
      label: (k) => (isBox(k) ? tk(`label.${labelOf(k)}`) : undefined),
      note: (n) => ({ text: n.text ?? (n.preset ? tk(`preset.${n.preset}`) : ""), want: n.want ? t("noteWants", { item: tk(`kind.${n.want}`) }) : "" }),
    };
  }

  /** New state from the game: animate new log entries or jump. */
  private feed() {
    const g = this.game, v = this.view;
    if (!g) return;
    const st = g.st();
    const c = g.change();
    if (v && st) {
      if (c.k === "anim") { void v.play(c.entries, st, this.info()); this.newsFrom(c.entries, false); }
      else if (c.k === "jump") v.jump(st, this.info());
    }
    if (st && !st.ended && this.endShown) { this.endShown = ""; }
    this.renderHud();
    this.renderPanel();
    this.renderOverlay();
  }

  // ------------------------------------------------------------ HUD

  private renderHud() {
    const g = this.game, hud = this.els.hud;
    if (!g || !hud) return;
    const st = g.st(), v = g.van();
    let main = g.kind === "daily" ? t("daily") : g.kind === "practice" ? t("practice") : t("title");
    let sub = "";
    if (st && v) {
      const days = v.days;
      const day = t("dayOf", { d: Math.min(st.day + 1, days), n: days });
      const next = g.nextDayIn();
      if (st.ended) { main = g.kind === "room" ? t("title") : main; sub = st.ended.kind === "honk" ? t("vanGone") : t("vanTrip"); }
      else if (g.kind === "room") { main = day; sub = st.day >= days - 1 ? t("lastDay") : next !== null ? t("newBoxesIn", { t: fmtDur(next) }) : ""; }
      else sub = day;
    }
    const tp = st?.players[g.me]?.tp ?? 0;
    hud.replaceChildren(...[
      this.iconBtn("←", t("back"), () => { sfx("click"); this.home(); }, "back"),
      h("div", { class: "hud-title" }, h("b", { text: main }), sub ? h("small", { text: sub }) : null),
      st ? h("button", { class: "pill list-pill", onclick: () => this.listSheet(), "aria-label": t("list"), "data-testid": "list-btn" },
        h("span", { text: "📋" }), h("b", { text: `${packedCount(st)}/${st.list.length}` })) : null,
      st ? h("button", { class: "pill tp", title: t("tpName"), "aria-label": `${t("tpName")}: ${tp}`, onclick: () => this.tpSheet(), "data-testid": "tp-btn" }, h("b", { text: tp }), h("small", { text: t("tp") })) : null,
      this.fsButton(),
      this.iconBtn(GEAR_SVG, t("settings"), () => this.settingsSheet()),
    ].filter((x): x is NonNullable<typeof x> => !!x));
  }

  private newsFrom(entries: LogEntry[], summary: boolean) {
    const g = this.game;
    if (!g) return;
    const msgs: string[] = [];
    const nm = (u: string) => (u === g.me ? t("you") : g.name(u));
    for (const e of entries) for (const f of e.fx) {
      if ("by" in f && f.by === g.me && !summary) continue;
      if (f.t === "strap") msgs.push(tn("news.strap", f.lines.length, { who: nm(f.by) }));
      else if (f.t === "pack") msgs.push(t("news.pack", { who: nm(f.by), item: tk(`kind.${f.kind}`) }));
      else if (f.t === "lure") msgs.push(t("news.lure", { who: nm(f.by) }));
      else if (f.t === "catMove" && f.mode === "van") msgs.push(t("news.catMove"));
      else if (f.t === "catEscape") msgs.push(t("toast.escape"));
      else if (f.t === "ferdl") msgs.push(t("news.ferdl", { who: nm(f.by) }));
      else if (f.t === "note") msgs.push(t("news.note", { who: nm(f.by) }));
      else if (f.t === "deliver") msgs.push(f.ids.length === 1 ? t("news.deliver1") : t("news.deliver", { n: f.ids.length }));
      else if (f.t === "rescue") msgs.push(t("news.rescue", { who: nm(f.by) }));
      else if (f.t === "dashboard") msgs.push(t("toast.dashboard"));
    }
    if (!msgs.length) { if (summary) this.setNews(t("news.none")); return; }
    this.setNews(summary ? [...new Set(msgs)].slice(-3).join(" · ") : msgs[msgs.length - 1]!);
  }

  /** What happened since my last visit (from the replay log). */
  private sinceLastVisit() {
    const s = this.store, rep = s.rep;
    if (!rep || !s.seenBefore) return;
    const entries = rep.log.filter((e) => {
      if (!e.id) return false;
      const ev = s.log.events[e.id];
      return !!ev && ev.ts > s.seenBefore && ev.sender !== s.me;
    });
    this.newsFrom(entries, true);
  }

  private setNews(s: string) {
    const el = this.els.news;
    if (!el) return;
    this.newsLine = s;
    el.textContent = s;
    el.classList.remove("show");
    void el.offsetWidth;
    el.classList.add("show");
    clearTimeout(this.newsTimer);
    this.newsTimer = window.setTimeout(() => el.classList.remove("show"), 7000);
  }

  // ------------------------------------------------------------ Curb, tray, actions

  private usable(src: Src): boolean {
    const g = this.game;
    if (!g || this.mode !== "play") return false;
    const st = g.st();
    if (!st || st.ended) return false;
    if ("curb" in src && src.curb.includes("~")) return false;
    return g.placeable().some((p) => JSON.stringify(p.src) === JSON.stringify(src));
  }

  private renderPanel() {
    const g = this.game;
    if (!g || !this.els.curb) return;
    const st = g.st();
    const curb = this.els.curb, tray = this.els.tray, actions = this.els.actions;
    if (!st) { curb.replaceChildren(); tray.replaceChildren(); actions.replaceChildren(); return; }
    // the Curb
    const left = Math.max(0, (g.placeable().some((p) => "curb" in p.src) ? 1 : 0));
    const allowance = this.curbAllowance();
    const items = [...st.curb].sort((a, b) => (a.list < 0 ? 1 : 0) - (b.list < 0 ? 1 : 0) || a.seq - b.seq);
    const iconFor = (k: PieceKind) => Math.max(12, Math.min(26, Math.floor(64 / Math.max(PIECES[k].w, PIECES[k].h))));
    curb.replaceChildren(
      h("div", { class: "sec-head" }, h("b", { text: t("curb") }),
        h("small", { text: items.length ? (left ? tn("curbLeft", allowance) : t("curbNone")) : t("curbEmpty") })),
      h("div", { class: "curb-row" }, ...items.map((c) => {
        const src: Src = { curb: c.id };
        const ok = this.usable(src);
        const icon = iconFor(c.kind);
        const url = pieceIcon(c.kind, icon, isBox(c.kind) ? tk(`label.${labelOf(c.kind)}`) : undefined);
        const sel = this.sel && "curb" in this.sel.src && this.sel.src.curb === c.id;
        const b = h("button", { class: `piece curb-item${ok ? "" : " off"}${c.list >= 0 ? " furn" : ""}${sel ? " sel" : ""}`, "aria-label": c.list >= 0 ? tk(`kind.${c.kind}`) : t("kind.box"), title: c.list >= 0 ? tk(`kind.${c.kind}`) : t("kind.box"), "data-kind": c.kind },
          h("img", { src: url, alt: "", draggable: "false", style: { width: `${PIECES[c.kind].w * icon}px`, height: `${PIECES[c.kind].h * icon}px` } }),
          c.list >= 0 ? h("span", { class: "tag", text: tk(`kind.${c.kind}`) }) : null);
        this.drag.bind(b, src, c.kind, url);
        return b;
      })),
    );
    // my tray
    const trayFor = (k: PieceKind) => Math.max(14, Math.min(36, Math.floor(72 / Math.max(PIECES[k].w, PIECES[k].h))));
    const slots = [0, 1, 2].map((s) => {
      const src: Src = { slot: s as 0 | 1 | 2 };
      const p = g.placeable().find((q) => "slot" in q.src && q.src.slot === s);
      if (!p) return h("div", { class: "slot used", "aria-label": t("trayUsed") }, h("span", { text: "✓" }));
      const trayIcon = trayFor(p.kind);
      const url = pieceIcon(p.kind, trayIcon, tk(`label.${labelOf(p.kind)}`));
      const sel = this.sel && "slot" in this.sel.src && this.sel.src.slot === s;
      const b = h("button", { class: `piece slot${sel ? " sel" : ""}${this.mode !== "play" ? " off" : ""}`, "data-testid": `slot-${s}`, "data-kind": p.kind, "aria-label": t("kind.box") },
        h("img", { src: url, alt: "", draggable: "false", style: { width: `${PIECES[p.kind].w * trayIcon}px`, height: `${PIECES[p.kind].h * trayIcon}px` } }));
      this.drag.bind(b, src, p.kind, url);
      return b;
    });
    const allUsed = !g.placeable().some((p) => "slot" in p.src);
    tray.replaceChildren(
      h("div", { class: "sec-head" }, h("b", { text: t("tray") }), h("small", { text: st.ended ? t("trayGone") : allUsed ? t("trayUsed") : this.sel ? t("tapToPlace") : "" })),
      h("div", { class: "slots" }, ...slots),
    );
    // actions
    const canFerdl = g.jammed() && !g.ferdlUsed() && !st.ended;
    actions.replaceChildren(
      this.actBtn("📝", t("notes"), () => this.startNote(), !st.ended, "note-btn"),
      this.actBtn("📋", `${t("list")} ${packedCount(st)}/${st.list.length}`, () => this.listSheet(), true, "list-act"),
      this.actBtn("🧑‍🔧", t("ferdl"), () => this.startFerdl(), canFerdl, "ferdl-btn"),
      g.nextDay && g.stuck() && !st.ended ? this.actBtn("🌙", t("nextDay"), () => { g.nextDay!(); sfx("click"); }, true, "next-day") : this.actBtn("❓", t("help"), () => this.helpSheet(), true),
    );
  }

  private curbAllowance(): number {
    const g = this.game!, st = g.st()!;
    const per = curbPerDay(st.van.crew);
    return Math.max(0, per - (st.used[g.me]?.curb ?? 0));
  }

  private actBtn(icon: string, label: string, f: () => void, on: boolean, testid?: string) {
    return h("button", { class: "act", onclick: on ? f : undefined, disabled: !on, "aria-label": label, "data-testid": testid }, h("span", { class: "ico", text: icon }), h("small", { text: label }));
  }

  // ------------------------------------------------------------ placing

  private drop(src: Src, x: number, y: number) {
    const g = this.game;
    if (!g || !this.usable(src)) return;
    this.sel = null;
    g.place(src, x, y);
  }

  private cellTap(x: number, y: number) {
    const g = this.game, st = g?.st();
    if (!g || !st) return;
    if (this.mode === "note") {
      const i = y * 8 + x;
      if (this.noteCells.includes(i)) this.noteCells = this.noteCells.filter((c) => c !== i);
      else if (this.noteCells.length < 4) this.noteCells.push(i);
      sfx("tick");
      this.view?.setHilite(this.noteCells);
      this.renderOverlay();
      return;
    }
    if (this.mode === "ferdl") {
      const p = st.pieces[st.grid[y * 8 + x] ?? 0];
      if (p && isBox(p.kind) && !p.strapped) { g.ferdl(x, y); this.mode = "play"; this.renderOverlay(); this.renderPanel(); }
      else sfx("nope");
      return;
    }
    if (!this.sel) { this.showNoteAt(y * 8 + x); return; }
    const a = tapAnchor(this.sel.kind, x, y);
    const pv = preview(st, this.sel.kind, a.x, a.y);
    if (pv.ok) this.drop(this.sel.src, a.x, a.y);
    else {
      sfx("nope");
      this.view?.setGhost({ kind: this.sel.kind, x: a.x, y: a.y, ok: false, lines: [] });
      setTimeout(() => this.view?.setGhost(null), reduced() ? 200 : 600);
      this.toast(t("noFit"), "warn");
    }
  }

  /** Tapping a sticky note (with nothing picked) reads it out: who wrote it, the text, the wish. */
  private showNoteAt(i: number) {
    const g = this.game, st = g?.st();
    if (!g || !st) return;
    const n = Object.values(st.notes).find((q) => q.cells.includes(i) && !q.covered.includes(i));
    if (!n) return;
    sfx("tick");
    const who = n.by === g.me ? t("you") : g.name(n.by);
    this.toast(`📝 ${who}: ${this.noteLabel(n)}`);
  }

  /** A note's message: own text, else the quick pick; plus the wished piece. */
  private noteLabel(n: Note): string {
    const msg = n.text ?? (n.preset ? tk(`preset.${n.preset}`) : "");
    const want = n.want ? t("noteWants", { item: tk(`kind.${n.want}`) }) : "";
    return [msg, want].filter(Boolean).join(" · ");
  }

  private cellLong(x: number, y: number) {
    const st = this.game?.st();
    if (!st || st.ended) return;
    this.startNote(y * 8 + x);
  }

  private startNote(first?: number) {
    this.mode = "note";
    this.sel = null;
    this.noteCells = first !== undefined ? [first] : [];
    this.view?.setHilite(this.noteCells);
    sfx("tick");
    this.renderPanel();
    this.renderOverlay();
  }

  private startFerdl() {
    const g = this.game;
    if (!g) return;
    if (g.ferdlUsed()) { this.toast(t("ferdlUsed"), "warn"); return; }
    if (!g.jammed()) { this.toast(t("ferdlNot"), "warn"); return; }
    this.mode = "ferdl";
    this.sel = null;
    sfx("whistle");
    this.renderPanel();
    this.renderOverlay();
  }

  private cancelMode() {
    this.mode = "play";
    this.noteCells = [];
    this.view?.setHilite([]);
    this.renderPanel();
    this.renderOverlay();
  }

  private hooray() {
    if (reduced()) return;
    const s = this.els.stage;
    s?.classList.remove("hooray");
    void s?.offsetWidth;
    s?.classList.add("hooray");
  }

  // ------------------------------------------------------------ overlay in the stage

  private renderOverlay() {
    const o = this.els.overlay, g = this.game;
    if (!o || !g) return;
    o.replaceChildren();
    o.className = "overlay";
    if (this.mode === "note") {
      o.append(h("div", { class: "banner" },
        h("span", { text: `${t("notePick")} (${t("noteCells", { n: this.noteCells.length })})` }),
        h("div", { class: "row" },
          h("button", { class: "btn tiny", onclick: () => this.cancelMode(), text: t("cancel") }),
          h("button", { class: "btn tiny leaf", disabled: !this.noteCells.length, onclick: () => this.noteSheet(), text: t("ok"), "data-testid": "note-next" }))));
      return;
    }
    if (this.mode === "ferdl") {
      o.append(h("div", { class: "banner" }, h("span", { text: t("ferdlSub") }), h("button", { class: "btn tiny", onclick: () => this.cancelMode(), text: t("cancel") })));
      return;
    }
    if (g.kind === "room") {
      const s = this.store;
      if (!s.loaded) { o.append(h("div", { class: "card panel center" }, h("p", { text: t("bootWaiting", { s: Math.floor((Date.now() - this.bootAt) / 1000) }) }))); return; }
      if (!s.van) {
        o.classList.add("dim");
        const btn = this.bigBtn(t(this.forceStart ? "startAnyway" : "startVan"), undefined, "leaf big", () => void this.start(btn), "btn-start");
        o.append(h("div", { class: "card panel center" },
          h("img", { class: "hilde-sm", src: drawPerson("hilde", "happy", 90).toDataURL(), alt: "" }),
          h("h2", { text: t("noVan") }), h("p", { text: s.sync.syncing() ? t("syncing") : this.forceStart ? t("startBusy") : t("noVanSub") }), btn));
        return;
      }
    }
    const st = g.st();
    if (st?.ended && !g.settled()) o.append(h("div", { class: "banner", text: t("checking") }));
  }

  private async start(btn: HTMLButtonElement) {
    btn.disabled = true;
    btn.textContent = t("starting");
    unlockAudio();
    const r = await this.store.startVan(this.forceStart);
    if (r === "failed") { this.toast(t("startFailed"), "warn"); btn.disabled = false; btn.textContent = t("startVan"); }
    else if (r === "busy") {
      // others played here recently but their van has not reached us: a second tap starts anyway
      this.forceStart = true;
      this.toast(t("startBusy"), "warn");
    } else { this.forceStart = false; sfx("horn"); }
    this.renderOverlay();
  }

  /** The end of a van: honk (confetti, drive-off) or second trip (coffee), then a card. */
  private showEnd(quiet = false) {
    const g = this.game, st = g?.st(), v = this.view;
    if (!g || !st?.ended || !this.els.overlay) return;
    const id = `${st.van.id}:${st.ended.kind}`;
    if (this.endShown === id) return;
    this.endShown = id;
    const honk = st.ended.kind === "honk";
    const recent = g.kind !== "room" || this.store.now() - st.ended.ts < 10 * 60_000;
    const card = () => {
      const o = this.els.overlay;
      if (!o || this.game !== g) return;
      const tp = st.players[g.me]?.tp ?? 0;
      const by = st.ended?.by;
      const sub = by === g.me ? t("honkSubYou") : by ? t("honkSub", { who: g.name(by) }) : t("honkSubSolo");
      const next = g.kind === "room"
        ? this.bigBtn(t("nextVan"), undefined, "leaf big", () => void this.start(next), "btn-next-van")
        : this.bigBtn(t("again"), undefined, "leaf big", () => { (g as SoloGame).reset(); this.openSolo(g.kind as "practice" | "daily", true); }, "btn-again");
      const extra = g instanceof SoloGame && g.kind === "daily" ? h("p", { text: t("dailyStars", { n: g.stars() }) }) : null;
      this.progress();
      o.className = "overlay dim";
      o.replaceChildren(h("div", { class: `card panel center end ${honk ? "honk" : "trip"}`, "data-testid": `end-${st.ended!.kind}` },
        h("img", { class: "hilde-sm", src: drawPerson(this.info().who, honk ? "cheer" : "sip", 90).toDataURL(), alt: "" }),
        h("h2", { text: honk ? t("honk") : t("trip") }),
        h("p", { text: honk ? sub : t("tripSub", { p: packedCount(st), n: st.list.length }) }),
        extra,
        h("p", { class: "muted", text: t("yourTp", { n: tp }) }),
        next));
    };
    if (quiet || !recent || !v) { card(); return; }
    if (honk) void v.honk().then(card); else { v.trip(); setTimeout(card, reduced() ? 0 : 1200); }
  }

  // ------------------------------------------------------------ sheets

  private sheet(title: string, body: Node[], foot?: Node) {
    this.closeSheet();
    const el = h("div", { class: "sheet-wrap", onclick: (e: Event) => { if (e.target === el) this.closeSheet(); } },
      h("div", { class: "sheet panel", role: "dialog", "aria-label": title },
        h("div", { class: "sheet-head" }, h("h2", { text: title }), this.iconBtn("✕", t("done"), () => this.closeSheet(), "sheet-close")),
        h("div", { class: "sheet-body" }, ...body),
        foot ?? null));
    document.body.append(el);
    this.sheetEl = el;
    requestAnimationFrame(() => el.classList.add("open"));
  }

  private closeSheet() {
    const el = this.sheetEl;
    this.sheetEl = null;
    if (!el) return;
    el.classList.remove("open");
    setTimeout(() => el.remove(), reduced() ? 0 : 220);
  }

  private listSheet() {
    const st = this.game?.st();
    if (!st) return;
    // when does each undelivered item arrive?
    const arrives = new Map<number, number>();
    let undelivered = st.list.length - st.delivered, idx = st.delivered;
    for (let d = st.day + 1; d < st.van.days && undelivered > 0; d++) {
      const n = deliveriesOn(d, undelivered, st.van.days);
      for (let k = 0; k < n; k++) arrives.set(idx++, d);
      undelivered -= n;
    }
    const onCurb = new Set(st.curb.filter((c) => c.list >= 0).map((c) => c.list));
    const rows = st.list.map((k, i) => {
      const status = st.packed[i] ? t("listPacked") : onCurb.has(i) ? t("listCurb") : i < st.delivered ? t("listInVan") : t("listComing", { d: (arrives.get(i) ?? st.van.days - 2) + 1 });
      return h("li", { class: st.packed[i] ? "done" : "" },
        h("img", { src: pieceIcon(k, 14), alt: "" }),
        h("span", { class: "name", text: tk(`kind.${k}`) }),
        h("small", { text: status }));
    });
    this.sheet(t("listTitle"), [h("ul", { class: "paper-list" }, ...rows), h("p", { class: "muted", text: t("listHint") })]);
  }

  private noteSheet() {
    const g = this.game, st = g?.st();
    if (!g || !st || !this.noteCells.length) return;
    let preset: NotePreset | undefined;
    let want: PieceKind | undefined;
    const input = h("input", { type: "text", maxlength: "40", placeholder: t("noteOwn"), class: "text-in", "data-testid": "note-text" });
    const presetBtns = PRESETS.map((p) => {
      const b = h("button", { class: "chip-btn", text: tk(`preset.${p}`), onclick: () => { preset = preset === p ? undefined : p; presetBtns.forEach((x) => x.classList.toggle("on", x === b && !!preset)); } });
      return b;
    });
    const kinds = [...new Set(st.list.filter((_, i) => !st.packed[i]))];
    const wantBtns: HTMLButtonElement[] = kinds.map((k) => {
      const b = h("button", { class: "chip-btn kind", title: tk(`kind.${k}`), onclick: () => { want = want === k ? undefined : k; wantBtns.forEach((x) => x.classList.toggle("on", x === b && !!want)); } },
        h("img", { src: pieceIcon(k, 10), alt: "" }), h("span", { text: tk(`kind.${k}`) }));
      return b;
    });
    const pin = h("button", { class: "btn leaf", text: t("notePin"), "data-testid": "note-pin", onclick: () => {
      const text = (input as HTMLInputElement).value.trim().slice(0, 40);
      if (!preset && !text) { preset = "dont_block"; }
      g.note({ cells: this.noteCells.map((i) => [i % 8, Math.floor(i / 8)] as [number, number]), ...(preset && !text ? { preset } : {}), ...(text ? { text } : {}), ...(want ? { want } : {}) });
      this.closeSheet();
      this.cancelMode();
    } });
    this.sheet(t("noteTitle"), [
      h("h3", { text: t("noteWhat") }), h("div", { class: "chips" }, ...presetBtns), input,
      kinds.length ? h("h3", { text: t("noteWish") }) : null, kinds.length ? h("div", { class: "chips" }, ...wantBtns) : null,
      h("p", { class: "muted", text: t("noteOne") }),
    ].filter(Boolean) as Node[], h("div", { class: "sheet-foot" }, pin));
  }

  private settingsSheet() {
    const s = this.store;
    const body: Node[] = [
      h("h3", { text: t("language") }),
      h("div", { class: "row" },
        h("button", { class: `btn tiny${getLang() === "en" ? " sun" : ""}`, text: "English", onclick: () => { setLang("en"); this.settingsSheet(); } }),
        h("button", { class: `btn tiny${getLang() === "de" ? " sun" : ""}`, text: "Deutsch", onclick: () => { setLang("de"); this.settingsSheet(); } })),
      h("h3", { text: t("sound") }),
      h("div", { class: "row" },
        h("button", { class: `btn tiny${!isMuted() ? " sun" : ""}`, text: t("soundOn"), onclick: () => { setMuted(false); sfx("click"); this.settingsSheet(); } }),
        h("button", { class: `btn tiny${isMuted() ? " sun" : ""}`, text: t("soundOff"), onclick: () => { setMuted(true); this.settingsSheet(); } })),
    ];
    if (this.game?.kind !== "practice" && this.game?.kind !== "daily") {
      body.push(h("h3", { text: t("yourColor") }), h("div", { class: "row swatches" }, ...MOVER_COLORS.map((c, i) =>
        h("button", { class: `swatch${s.mover.color === i ? " on" : ""}`, style: { background: c }, "aria-label": `${t("yourColor")} ${i + 1}`, onclick: () => { s.setColor(i); this.settingsSheet(); } }))));
    }
    if (s.canOpenMoverState()) {
      body.push(h("p", { text: t("openState.why") }), h("button", { class: "btn tiny sky", text: t("openState.go"), onclick: async () => {
        const r = await s.openMoverState();
        this.toastFor({ k: "openState", r });
        this.settingsSheet();
      } }));
    }
    body.push(h("button", { class: "link", text: t("help"), onclick: () => this.helpSheet() }), h("p", { class: "muted", text: t("motion") }));
    this.sheet(t("settings"), body);
  }

  private helpSheet() {
    const cat = h("img", { class: "help-cat", alt: "" });
    void import("../art/draw").then((m) => { cat.src = m.drawCat("awake", 120).toDataURL(); });
    this.sheet(t("help"), [cat, h("ol", { class: "help" }, ...(["help.1", "help.2", "help.3", "help.4", "help.5", "help.6", "help.7"] as Key[]).map((k) => h("li", { text: t(k) })))]);
  }

  private tpSheet() {
    const g = this.game, tp = g?.st()?.players[g.me]?.tp ?? 0;
    this.sheet(t("tpName"), [h("p", { class: "tp-big", text: t("tpYou", { n: tp }) }), h("p", { text: t("tpHelp") })]);
  }

  // ------------------------------------------------------------ full screen

  private fsButton() {
    const b = h("button", { class: "icon-btn fs-btn", "data-testid": "fs-btn", onclick: () => void this.fsPress() });
    b.innerHTML = FS_SVG;
    this.fsLabel(b);
    return b;
  }

  private fsLabel(b: HTMLButtonElement) {
    const on = this.fs.isOn(), m = this.fs.mode();
    const label = m === "native" ? t(on ? "fs.exit" : "fs.enter") : m === "layout" ? t(on ? "fs.unmax" : "fs.max") : t("fs.how");
    b.title = label;
    b.setAttribute("aria-label", label);
    b.classList.toggle("on", on);
  }

  private async fsPress() {
    const m = this.fs.mode();
    if (m === "native") { const r = await this.fs.toggleNative(); if (!r.ok) this.fsTip(); return; }
    if (m === "layout") {
      if (this.fs.isOn()) { const r = await this.fs.toggleLayout(); if (!r.ok) this.toast(t(`fs.${r.reason}` as Key), "warn"); return; }
      this.sheet(t("fs.confirmTitle"), [h("p", { text: t("fs.confirmSub") })], h("div", { class: "sheet-foot" },
        h("button", { class: "btn", text: t("cancel"), onclick: () => this.closeSheet() }),
        h("button", { class: "btn leaf", text: t("fs.go"), onclick: async () => { this.closeSheet(); const r = await this.fs.toggleLayout(); if (!r.ok) this.toast(t(`fs.${r.reason}` as Key), "warn"); } })));
      return;
    }
    this.fsTip();
  }

  private fsTip() {
    const host = this.fs.host;
    const tip = host === "element" ? t("fs.tipElement") : host === "player" || host === "android" ? t("fs.tipFull") : t("fs.tipOther");
    const body: Node[] = [h("p", { text: tip })];
    if (this.fs.canOpenTab()) body.push(h("button", { class: "btn tiny", text: t("fs.newTab"), onclick: () => window.open(location.href, "_blank", "noopener") }));
    this.sheet(t("fs.how"), body);
  }

  // ------------------------------------------------------------ small pieces

  private toast(msg: string, kind: "info" | "warn" | "medal" = "info") {
    const host = this.els.toasts ?? document.body;
    const el = h("div", { class: `toast ${kind}`, text: msg, role: "status" });
    host.append(el);
    while (host.querySelectorAll(".toast").length > 3) host.querySelector(".toast")?.remove();
    setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 300); }, kind === "medal" ? 4200 : 3400);
  }

  private iconBtn(content: string, label: string, f: () => void, testid?: string) {
    const b = h("button", { class: "icon-btn", "aria-label": label, title: label, onclick: f, "data-testid": testid });
    if (content.startsWith("<svg")) b.innerHTML = content; else b.textContent = content;
    return b;
  }

  private bigBtn(label: string, sub: string | undefined, cls: string, f: () => void, testid?: string) {
    return h("button", { class: `btn ${cls}`, onclick: f, "data-testid": testid }, label, sub ? h("small", { text: sub }) : null);
  }

  private langBtn() {
    return h("button", { class: "icon-btn lang", "aria-label": t("language"), text: getLang() === "de" ? "DE" : "EN", onclick: () => setLang(getLang() === "de" ? "en" : "de") });
  }

  private soundBtn() {
    const b = h("button", { class: "icon-btn", "aria-label": t("sound"), text: isMuted() ? "🔇" : "🔊" });
    b.onclick = () => { setMuted(!isMuted()); b.textContent = isMuted() ? "🔇" : "🔊"; if (!isMuted()) sfx("click"); };
    return b;
  }
}

const medalIcon = (id: MedalId) => medalDef(id).icon;
