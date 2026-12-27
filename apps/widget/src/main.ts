/*
 * Honk, Hilde! — entry. The room connection (matrix-widget-api) is created synchronously at module
 * evaluation: Element sends its single capabilities request on iframe load, before any await
 * would have finished.
 */
import "@fontsource/fredoka/600.css";
import "@fontsource/fredoka/700.css";
import "@fontsource/nunito/600.css";
import "@fontsource/nunito/800.css";
import "./ui/styles.css";
import { cellsAt, fitsWhere, linesIf } from "@honkhilde/sim";
import { getShift, initClock, setShift } from "./clock";
import { initLang, onClientLanguage } from "./i18n";
import { connectRoom, wantsMatrix } from "./net/room";
import { Store } from "./state";
import { App } from "./ui/app";

const q = new URLSearchParams(location.search);
initClock(q, !wantsMatrix(q, window.parent !== window));
initLang(q);
const room = connectRoom(q);
room.onLanguage?.((l) => onClientLanguage(l));
const store = new Store(room);

async function boot() {
  await Promise.race([
    Promise.all([document.fonts.load("600 32px Fredoka"), document.fonts.load("700 16px Nunito")]),
    new Promise((r) => setTimeout(r, 1500)),
  ]).catch(() => undefined);
  const app = new App(store);
  app.home();
  document.getElementById("splash")?.remove();
  // the store loads in the background: the home screen shows "connecting" until it is ready
  void store.load().catch((e) => console.error("[honkhilde] load", e));
  // test hook for e2e (the store and the app, read-only use)
  (window as unknown as { honkhilde: unknown }).honkhilde = {
    store, app,
    // local mode only: shift the dev clock like &clock=+48h, from a test
    clock: room.mode === "local" ? { setShift, getShift } : undefined,
    sim: { cellsAt, fitsWhere, linesIf },
  };
}

boot().catch((e) => {
  console.error(e);
  const s = document.getElementById("splash");
  if (s) s.innerHTML = `<p style="font:600 16px Nunito,sans-serif;color:#2b2420;max-width:300px;text-align:center">Could not start: ${String(e).replace(/[<>&]/g, "")}</p>`;
});
