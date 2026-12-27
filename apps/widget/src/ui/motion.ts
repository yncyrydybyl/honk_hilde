/** Reduced motion, live: idle life and wobble stop, tweens drop to <= 60 ms, DOM flyers are off. */
const q = typeof matchMedia !== "undefined" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
let on = !!q?.matches;
q?.addEventListener?.("change", (e) => { on = e.matches; document.documentElement.classList.toggle("reduce", on); });
if (typeof document !== "undefined") document.documentElement.classList.toggle("reduce", on);

export const reduced = () => on;
