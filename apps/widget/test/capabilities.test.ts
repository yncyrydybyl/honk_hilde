import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { capabilitiesFor, layoutCapable, NEVER, POWER_SEND } from "../src/net/capabilities";

const doc = readFileSync(new URL("../CAPABILITIES.md", import.meta.url), "utf8");
const game = readFileSync(new URL("../../../docs/GAME.md", import.meta.url), "utf8");

describe("capabilities", () => {
  it("requests exactly the GAME.md §6.2 list (plus the Element layout pair only in Element)", () => {
    const block = /### 6\.2[\s\S]*?```\n([\s\S]*?)```/.exec(game)![1]!.trim().split("\n").map((s) => s.trim());
    const marcade = capabilitiesFor("io.element.marcade");
    expect(new Set(marcade)).toEqual(new Set(block));
    expect(marcade.length).toBe(block.length);
    const web = capabilitiesFor("io.element.web");
    expect(web.filter((c) => !marcade.includes(c)).sort()).toEqual([
      "org.matrix.msc2762.receive.state_event:io.element.widgets.layout#",
      "org.matrix.msc2762.send.state_event:io.element.widgets.layout#",
    ]);
    expect(capabilitiesFor("")).toEqual(web);
    expect(layoutCapable("io.element.android.x")).toBe(false);
  });

  it("documents every capability in CAPABILITIES.md, including the later power-levels one", () => {
    for (const c of [...capabilitiesFor("io.element.web"), POWER_SEND]) expect(doc, c).toContain(`\`${c}\``);
  });

  it("never reads the chat or encrypted payloads", () => {
    for (const c of capabilitiesFor("")) for (const n of NEVER) expect(c.endsWith(`:${n}`) || c.includes(`:${n}#`)).toBe(false);
  });

  it("has no duplicates", () => {
    const c = capabilitiesFor("");
    expect(new Set(c).size).toBe(c.length);
  });
});
