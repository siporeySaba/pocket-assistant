import { test, expect } from "bun:test";
import { dafStr, parseDaf, findMasechet, dafYomiFor, writesFor } from "./daf";

test("page strings match the site", () => {
  expect(dafStr(2)).toBe("ב׳"); expect(dafStr(15)).toBe("טו׳"); expect(dafStr(116)).toBe("קטז׳"); expect(dafStr(34)).toBe("לד׳");
});
test("parsing pages and masechtot", () => {
  expect(parseDaf("ב")).toBe(2); expect(parseDaf("ב׳")).toBe(2); expect(parseDaf("ל\"ד")).toBe(34); expect(parseDaf("טז")).toBe(16);
  expect(parseDaf("12")).toBe(12); expect(parseDaf("12א")).toBe(12); expect(() => parseDaf("xyz")).toThrow();
  expect(findMasechet("תמורה").name).toBe("תמורה");
  expect(findMasechet("מציעא").name).toBe("בבא מציעא"); expect(() => findMasechet("בבא")).toThrow("איזו מסכת");
});
test("daf yomi: cycle 14 began with Berakhot 2 on 5.1.2020", () => {
  expect(dafYomiFor(new Date("2020-01-05T12:00:00+02:00"))).toEqual({ masechet: "ברכות", num: 2 });
  expect(dafYomiFor(new Date("2020-01-06T12:00:00+02:00"))).toEqual({ masechet: "ברכות", num: 3 });
  // 2711 days later a new cycle starts
  expect(dafYomiFor(new Date(Date.UTC(2020, 0, 5) + 2711 * 86400000 + 10 * 3600000))).toEqual({ masechet: "ברכות", num: 2 });
});
test("clearing keeps a note, otherwise deletes; marking merges four fields", () => {
  const w = writesFor("תמורה", ["ב׳", "ג׳"], "clear", [{ masechet: "תמורה", daf: "ב׳", status: "learned", note: "x" }], "t", "R");
  expect(w[0]).toEqual({ update: { name: "R/תמורה_ב׳" }, updateMask: { fieldPaths: ["status", "timestamp"] } });
  expect(w[1]).toEqual({ delete: "R/תמורה_ג׳" });
  const m = writesFor("תמורה", ["ב׳"], "learned", [], "t", "R")[0] as any;
  expect(m.updateMask.fieldPaths).toEqual(["masechet", "daf", "status", "timestamp"]); expect(m.update.fields.status.stringValue).toBe("learned");
});
