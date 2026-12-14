import { existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { OLD_TAB, TAB, takeInOld } from "../extensions/board-cards.js";
import { nth, takeIn } from "../extensions/take-in.js";

const fresh = (): string => realpathSync(mkdtempSync(join(tmpdir(), "cx-take-in-")));
const put = (path: string, text: string, at?: number): void => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
  if (at !== undefined) utimesSync(path, at / 1000, at / 1000);
};
const names = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir).sort() : []);

it("names a file's second copy before its extension", () => {
  expect([nth("a.md", 2), nth("notes", 3)]).toEqual(["a-2.md", "notes-3"]);
});

it("takes a folder in with each file's name, time and bytes, writes over nothing, and takes up a move stopped half way", () => {
  const root = fresh();
  const at = Date.UTC(2026, 10, 3, 9, 15);
  put(join(root, "old", "a.md"), "mine", at);
  put(join(root, "old", "b.md"), "B");
  put(join(root, "old", "same.md"), "S");
  put(join(root, "new", "a.md"), "theirs");
  put(join(root, "new", "same.md"), "S");
  linkSync(join(root, "old", "b.md"), join(root, "new", "b.md"));
  takeIn(join(root, "old"), join(root, "new"));
  const read = (name: string): string => readFileSync(join(root, "new", name), "utf8");
  expect([names(join(root, "new")), existsSync(join(root, "old"))]).toEqual([["a-2.md", "a.md", "b.md", "same.md"], false]);
  expect([read("a.md"), read("a-2.md"), read("b.md"), statSync(join(root, "new", "a-2.md")).mtimeMs]).toEqual(["theirs", "mine", "B", at]);
  expect(takeIn(join(root, "old"), join(root, "new")).size).toBe(0);
});

it("takes in the person's old tab and the organisation's, and leaves a board without one as it was", () => {
  const root = fresh();
  const person = join(root, "board", "seller");
  const org = join(root, "board", "org-1");
  put(join(person, OLD_TAB, "notes.md"), "Mine.");
  put(join(org, OLD_TAB, "schedule-a.md"), "A");
  takeInOld(person, org);
  expect([names(join(person, TAB)), names(join(org, TAB)), existsSync(join(person, OLD_TAB)), existsSync(join(org, OLD_TAB))]).toEqual([["notes.md"], ["schedule-a.md"], false, false]);
  takeInOld(person, undefined);
  expect(names(person)).toEqual([TAB]);
});
