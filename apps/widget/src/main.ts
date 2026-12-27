// Placeholder entry: the widget (room, store, renderer, UI) is built in a later step on top of @honkhilde/sim.
import { PIECES } from "@honkhilde/sim";

const ui = document.getElementById("ui");
if (ui) ui.textContent = `Honk, Hilde! (${Object.keys(PIECES).length} piece kinds)`;
