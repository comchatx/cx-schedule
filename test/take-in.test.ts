import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { cardText, OLD_TAB, readCard, TAB, takeInOld, type Card } from "../extensions/board-cards.js";

const fresh = (): string => realpathSync(mkdtempSync(join(tmpdir(), "cx-take-in-")));
const put = (path: string, text: string, at?: number): void => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
  if (at !== undefined) utimesSync(path, at / 1000, at / 1000);
};
const names = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir).sort() : []);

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

it("reads a task's card taken in from the old tab as it read there: the same bytes, time and task", () => {
  const root = fresh();
  const person = join(root, "board", "seller");
  const card: Card = { file: "schedule-1a1b1c1d-0000-4000-8000-000000000000.md", id: "1a1b1c1d-0000-4000-8000-000000000000", name: "Price check", schedule: { type: "cron", expr: "30 8 * * 1-5" }, enabled: true, runner: "cx", runs: [] };
  const at = Date.UTC(2026, 11, 8, 9, 15);
  put(join(person, OLD_TAB, card.file), cardText(card), at);
  const before = readCard(card.file, readFileSync(join(person, OLD_TAB, card.file), "utf8"));
  takeInOld(person, undefined);
  const now = join(person, TAB, card.file);
  expect([readFileSync(now, "utf8"), statSync(now).mtimeMs, readCard(card.file, readFileSync(now, "utf8"))]).toEqual([cardText(card), at, before]);
  expect(before).toEqual({ file: card.file, id: card.id, name: "Price check", runner: "cx" });
});
