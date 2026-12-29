import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseShift } from "../src/clock";
import { DICTS, getLang, initLang, onClientLanguage, setLang, t, tn, type Key } from "../src/i18n";
import { medalName, reportMedal, reportProgress, resetReported } from "../src/net/marcade";
import { canSendState, creatorsOf, hasPrivilegedCreators, openStateFor, stateLevel, userLevel } from "../src/net/power";
import { installStorage } from "./helpers";

beforeEach(() => { installStorage(); resetReported(); setLang("en"); localStorage.clear(); });

describe("dev clock", () => {
  it("parses shifts", () => {
    expect(parseShift("+48h")).toBe(48 * 3600_000);
    expect(parseShift("-2d")).toBe(-2 * 86_400_000);
    expect(parseShift("90m")).toBe(90 * 60_000);
    expect(parseShift("15s")).toBe(15_000);
    expect(parseShift("48")).toBeNull();
    expect(parseShift("+1y")).toBeNull();
    expect(parseShift(null)).toBeNull();
  });
});

describe("power levels", () => {
  const pl = { users: { "@admin:x": 100 }, users_default: 0, state_default: 50, events: { "m.room.power_levels": 100 } };
  it("reads levels and whether a state event may be sent", () => {
    expect(userLevel(pl, "@admin:x")).toBe(100);
    expect(userLevel(pl, "@u:x")).toBe(0);
    expect(stateLevel(pl, "io.honkhilde.mover")).toBe(50);
    expect(canSendState(pl, "@u:x", "io.honkhilde.mover")).toBe(false);
    expect(canSendState(pl, "@admin:x", "io.honkhilde.mover")).toBe(true);
    expect(canSendState(null, "@u:x", "io.honkhilde.mover")).toBeNull();
  });
  it("opens the mover type to level 0, and only when needed", () => {
    const next = openStateFor(pl, "io.honkhilde.mover")!;
    expect((next.events as Record<string, number>)["io.honkhilde.mover"]).toBe(0);
    expect((next.events as Record<string, number>)["m.room.power_levels"]).toBe(100);
    expect(openStateFor(next, "io.honkhilde.mover")).toBeNull();
    expect(canSendState(next, "@u:x", "io.honkhilde.mover")).toBe(true);
  });
  it("room v12: the creator and additional_creators outrank everyone without being in users", () => {
    const create = { sender: "@alice:x", content: { room_version: "12", additional_creators: ["@carol:x", 5] } };
    const creators = new Set(creatorsOf(create));
    expect([...creators].sort()).toEqual(["@alice:x", "@carol:x"]);
    const v12 = { users: { "@mod:x": 50 }, users_default: 0, state_default: 50, events: { "m.room.power_levels": 100 } };
    // regression: the creator got users_default (0) and could not "Let everyone save"
    expect(userLevel(v12, "@alice:x")).toBe(0);
    expect(userLevel(v12, "@alice:x", creators)).toBe(Infinity);
    expect(canSendState(v12, "@alice:x", "m.room.power_levels", creators)).toBe(true);
    expect(canSendState(v12, "@carol:x", "io.honkhilde.mover", creators)).toBe(true);
    expect(canSendState(v12, "@mod:x", "m.room.power_levels", creators)).toBe(false);
    expect(canSendState(null, "@alice:x", "io.honkhilde.mover", creators)).toBe(true);
    // older room versions: the creator is a normal user listed in power_levels.users
    expect(creatorsOf({ sender: "@alice:x", content: { room_version: "11" } })).toEqual([]);
    expect(creatorsOf({ sender: "@alice:x", content: {} })).toEqual([]);
    expect(hasPrivilegedCreators("13")).toBe(true);
    expect(hasPrivilegedCreators("org.matrix.hydra.11")).toBe(true);
    expect(hasPrivilegedCreators("9")).toBe(false);
  });
  it("survives junk", () => {
    expect(userLevel({ users: "x" } as never, "@u:x")).toBe(0);
    expect(stateLevel({ events: [1] } as never, "t")).toBe(50);
  });
});

describe("Marcade medals and progress", () => {
  it("reports a medal once with its localised name and icon, and swallows a refusing host", async () => {
    const marcade = vi.fn().mockRejectedValue(new Error("unknown action"));
    expect(reportMedal({ marcade }, "first_klonk")).toBe(true);
    expect(reportMedal({ marcade }, "first_klonk")).toBe(false);
    expect(marcade).toHaveBeenCalledTimes(1);
    expect(marcade.mock.calls[0]).toEqual(["io.marcade.medal", { id: "first_klonk", name: "First Klonk", icon: "📦" }]);
    setLang("de");
    reportMedal({ marcade }, "honk_honk");
    expect(marcade.mock.calls[1]![1]).toMatchObject({ name: "Hup Hup!" });
    expect(medalName("cat_whisperer")).toBe("Katzenflüsterer");
  });

  it("reports progress clamped to stars 0..3 and level >= 1, skipping repeats", () => {
    const marcade = vi.fn().mockResolvedValue({});
    reportProgress({ marcade }, 5, 0);
    expect(marcade.mock.calls[0]).toEqual(["io.marcade.progress", { stars: 3, level: 1 }]);
    reportProgress({ marcade }, 3, 1);
    expect(marcade).toHaveBeenCalledTimes(1);
    reportProgress({ marcade }, 2, 1);
    expect(marcade).toHaveBeenCalledTimes(2);
  });

  it("does nothing without a Marcade host", () => {
    expect(reportMedal({}, "garage_500")).toBe(false);
    expect(reportProgress({}, 1, 1)).toBe(false);
  });
});

describe("i18n", () => {
  it("has the same {params} in English and German for every key", () => {
    const p = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
    for (const k of Object.keys(DICTS.en) as Key[]) expect(p(DICTS.de[k]), k).toBe(p(DICTS.en[k]));
  });
  it("picks ?lang= over the client language, and keeps a player's choice", () => {
    initLang(new URLSearchParams("lang=de&clientLanguage=en"));
    expect(getLang()).toBe("de");
    localStorage.clear();
    initLang(new URLSearchParams("clientLanguage=de-AT"));
    expect(getLang()).toBe("de");
    onClientLanguage("en");
    expect(getLang()).toBe("en");
    setLang("de");
    onClientLanguage("en");
    expect(getLang()).toBe("de");
    expect(t("vanFor", { who: "X" })).toBe("Wagen für X");
    localStorage.clear();
    initLang(new URLSearchParams("matrix_client_language=de")); // the Marcade Player's catalog template
    expect(getLang()).toBe("de");
  });

  it("uses the singular for one (regression: \"Heute noch 1 Teile vom Bordstein\")", () => {
    setLang("de");
    expect(tn("curbLeft", 1)).toBe("Heute noch 1 Teil vom Bordstein");
    expect(tn("curbLeft", 2)).toBe("Heute noch 2 Teile vom Bordstein");
    expect(tn("news.strap", 1, { who: "Uschi" })).toBe("Uschi hat eine Reihe festgezurrt");
    expect(tn("news.strap", 3, { who: "Uschi" })).toBe("Uschi hat 3 Reihen festgezurrt");
    setLang("en");
    expect(tn("curbLeft", 1)).toBe("1 curb piece left today");
    expect(tn("curbLeft", 0)).toBe("0 curb pieces left today");
    expect(tn("dayOf", 1, { d: 1 })).toBe("Day 1 of 1"); // no singular form: the plain key
  });
});
