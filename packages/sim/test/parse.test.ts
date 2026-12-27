import { describe, expect, it } from "vitest";
import {
  cleanText, EV, ferdlContent, moverContent, noteContent, parseFerdl, parseGameEv, parseMover, parseNote, parsePlace, parseVan,
  placeContent, vanContent, type RawEvent,
} from "../src";
import { A, T0 } from "./util";

const raw = (type: string, content: unknown, o: Partial<RawEvent> = {}): RawEvent => ({ type, sender: A, event_id: "$e1", ts: T0, content, ...o });
const van = { v: 1, gen: 1, seed: 42, off: 60, days: 7, crew: 2, adj: 0 };
const pl = { v: 1, van: "$van", day: 0, src: { slot: 1 }, x: 3, y: 4 };

describe("parseVan", () => {
  it("accepts a valid van and round-trips vanContent", () => {
    const v = parseVan(raw(EV.van, van))!;
    expect(v).toMatchObject({ id: "$e1", sender: A, ts: T0, gen: 1, seed: 42, off: 60, days: 7, crew: 2, adj: 0 });
    expect(vanContent(v)).toEqual(van);
  });
  it.each([
    ["v", { ...van, v: 2 }], ["gen 0", { ...van, gen: 0 }], ["gen float", { ...van, gen: 1.5 }], ["seed neg", { ...van, seed: -1 }],
    ["seed big", { ...van, seed: 2 ** 32 }], ["off", { ...van, off: 900 }], ["days 3", { ...van, days: 3 }], ["days 11", { ...van, days: 11 }],
    ["crew 9", { ...van, crew: 9 }], ["adj", { ...van, adj: 17 }], ["string", { ...van, crew: "2" }], ["array", [van]], ["null", null],
  ])("rejects %s", (_, c) => expect(parseVan(raw(EV.van, c))).toBeNull());
  it("rejects a wrong type or a bad header", () => {
    expect(parseVan(raw(EV.place, van))).toBeNull();
    expect(parseVan(raw(EV.van, van, { event_id: "" }))).toBeNull();
    expect(parseVan(raw(EV.van, van, { ts: NaN }))).toBeNull();
    expect(parseVan(raw(EV.van, van, { event_id: "x".repeat(256) }))).toBeNull();
  });
});

describe("parsePlace", () => {
  it("accepts tray and curb sources", () => {
    expect(parsePlace(raw(EV.place, pl))).toMatchObject({ k: "place", van: "$van", day: 0, src: { slot: 1 }, x: 3, y: 4 });
    for (const curb of ["L0", "L21", "K3", "B$abc:server.org", "F$local-12"])
      expect(parsePlace(raw(EV.place, { ...pl, src: { curb } }))?.src).toEqual({ curb });
    const p = parsePlace(raw(EV.place, pl))!;
    expect(placeContent(p)).toEqual(pl);
  });
  it.each([
    ["slot 3 (forged)", { ...pl, src: { slot: 3 } }], ["slot string", { ...pl, src: { slot: "0" } }],
    ["both", { ...pl, src: { slot: 0, curb: "L0" } }], ["curb junk", { ...pl, src: { curb: "X1" } }],
    ["curb space", { ...pl, src: { curb: "B$a b" } }], ["curb long", { ...pl, src: { curb: "L123" } }],
    ["x 8", { ...pl, x: 8 }], ["y -1", { ...pl, y: -1 }], ["day neg", { ...pl, day: -1 }], ["no van", { ...pl, van: "" }],
    ["van long", { ...pl, van: "$".repeat(300) }], ["v missing", { ...pl, v: undefined }],
  ])("rejects %s", (_, c) => expect(parsePlace(raw(EV.place, c))).toBeNull());
});

describe("parseNote", () => {
  const n = { v: 1, van: "$van", cells: [[0, 0], [1, 0]], preset: "dont_block" };
  it("accepts presets, text and wishes", () => {
    expect(parseNote(raw(EV.note, n))).toMatchObject({ k: "note", cells: [[0, 0], [1, 0]], preset: "dont_block" });
    expect(parseNote(raw(EV.note, { ...n, preset: undefined, text: "  hi Grandpa!  " }))?.text).toBe("hi Grandpa!");
    expect(parseNote(raw(EV.note, { ...n, want: "sofa_l" }))?.want).toBe("sofa_l");
    const p = parseNote(raw(EV.note, { ...n, text: "x", want: "tv" }))!;
    expect(noteContent(p)).toEqual({ ...n, text: "x", want: "tv" });
  });
  it.each([
    ["no cells", { ...n, cells: [] }], ["5 cells", { ...n, cells: [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]] }],
    ["dup cells", { ...n, cells: [[0, 0], [0, 0]] }], ["cell out", { ...n, cells: [[8, 0]] }], ["cell shape", { ...n, cells: [[0]] }],
    ["unknown preset", { ...n, preset: "spam" }], ["nothing to say", { ...n, preset: undefined }],
    ["oversized text", { ...n, text: "x".repeat(41) }], ["only control chars", { ...n, preset: undefined, text: "\u0000\u0007 " }],
    ["unknown kind", { ...n, want: "rocket" }], ["proto kind", { ...n, want: "__proto__" }], ["text number", { ...n, text: 5 }],
  ])("rejects %s", (_, c) => expect(parseNote(raw(EV.note, c))).toBeNull());
  it("strips control and bidi characters", () => {
    expect(cleanText("a\u202eb\u0000c")).toBe("abc");
    expect(cleanText("😀".repeat(40))).toBe("😀".repeat(40));
    expect(cleanText("😀".repeat(41))).toBeNull();
  });
});

describe("parseFerdl and parseGameEv", () => {
  const f = { v: 1, van: "$van", day: 2, x: 1, y: 7 };
  it("accepts and dispatches", () => {
    expect(parseFerdl(raw(EV.ferdl, f))).toMatchObject({ k: "ferdl", day: 2, x: 1, y: 7 });
    expect(ferdlContent(parseFerdl(raw(EV.ferdl, f))!)).toEqual(f);
    expect(parseGameEv(raw(EV.ferdl, f))?.k).toBe("ferdl");
    expect(parseGameEv(raw(EV.place, pl))?.k).toBe("place");
    expect(parseGameEv(raw(EV.van, van))).toBeNull();
    expect(parseGameEv(raw("m.room.message", { body: "hi" }))).toBeNull();
  });
  it("rejects bad cells", () => {
    expect(parseFerdl(raw(EV.ferdl, { ...f, x: 9 }))).toBeNull();
  });
});

describe("parseMover", () => {
  const m = { v: 1, color: 2, medals: ["first_klonk", "honk_honk"], garage: 120, vans: 3, ts: T0 };
  it("accepts, drops unknown medals and duplicates", () => {
    expect(parseMover(m)).toEqual({ color: 2, medals: ["first_klonk", "honk_honk"], garage: 120, vans: 3, ts: T0 });
    expect(parseMover({ ...m, medals: ["first_klonk", "nope", "first_klonk"] })?.medals).toEqual(["first_klonk"]);
    expect(moverContent(parseMover(m)!)).toEqual(m);
  });
  it.each([
    ["color", { ...m, color: 6 }], ["garage", { ...m, garage: 1_000_000 }], ["vans", { ...m, vans: -1 }],
    ["medals", { ...m, medals: Array(33).fill("first_klonk") }], ["medals type", { ...m, medals: "x" }], ["ts", { ...m, ts: "now" }],
  ])("rejects %s", (_, c) => expect(parseMover(c)).toBeNull());
});
