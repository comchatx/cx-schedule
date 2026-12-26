import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Window } from "happy-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cardText, type Card } from "../extensions/board-cards.js";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const rowModule = readFileSync(join(ROOT, "page", "task-row.js"), "utf8");
const commandModule = readFileSync(join(ROOT, "page", "command-row.js"), "utf8");
const windows: Window[] = [];
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 11, 3, 10, 0)); });
afterEach(async () => { vi.useRealTimers(); for (const window of windows.splice(0)) await window.happyDOM.close(); });

const settle = async (): Promise<void> => { for (let n = 0; n < 20; n++) await new Promise((done) => setTimeout(done, 0)); };
const at = (day: number, hour: number, minute = 0): string => new Date(2026, 11, day, hour, minute).toISOString();
const card = (id: string, more: Partial<Card> = {}): Card => ({
  file: `schedule-${id}.md`, id, name: id, schedule: { type: "cron", expr: "30 8 * * 1-5" }, enabled: true, runner: "cx", next: at(4, 8, 30), runs: [], ...more,
});
type Press = { focus(): void; click(): void };

/**
 * Another package's page that places the part: the board stands in for the page's own, which reaches cx-schedule's tab by name
 * (`list({ tab })`, `read({ tab, file })`) and holds nothing in the page's own tab. The page's script is the module and one line that
 * places the element.
 */
function host(files: Card[], attrs: Record<string, string>, answer: () => Promise<string> = () => Promise.resolve("handled"), tag = "cx-schedule-tasks", extra: Record<string, string> = {}, lists: () => Promise<void> = async () => undefined) {
  const window = new Window({ url: "https://pages.invalid/", settings: { disableJavaScriptEvaluation: true } });
  windows.push(window);
  window.document.write('<!doctype html><html><head></head><body class="kit"><main id="host"><h1>Buy Box</h1><div id="here"></div><p id="stores">stores</p></main></body></html>');
  window.document.documentElement.dataset["locale"] = "zh";
  const store = new Map([...files.map((one, n) => [one.file, { text: cardText(one), modified: 1 + n }] as const), ...Object.entries(extra).map(([file, text]) => [file, { text, modified: 1 }] as const)]);
  const heard = new Map<string, (() => void)[]>();
  const asked: string[] = [];
  const ticks: (() => void)[] = [];
  const later: (() => void)[] = [];
  const called: string[] = [];
  const named = (given: unknown): string => { const one = given as { tab?: unknown; file?: unknown }; if (one?.tab !== "background-tasks") throw new Error("no_reach"); return String(one.file); };
  const cxBoard = {
    context: { locale: "zh" },
    on: (name: string, listener: () => void) => { heard.set(name, [...(heard.get(name) ?? []), listener]); },
    list: async (given?: { tab?: string }) => { asked.push(`list ${given?.tab}`); await lists(); if (given?.tab !== "background-tasks") return []; return [...store].map(([file, one]) => ({ file, modified: one.modified, size: one.text.length })); },
    read: async (given: unknown) => { const file = named(given); asked.push(`read ${file}`); const one = store.get(file); if (one === undefined) throw new Error("no_file"); return one.text; },
    command: async (name: string, text: string) => { called.push(`${name} ${text}`); return answer(); },
  };
  Object.assign(window, { cxBoard });
  const place = `const part = document.createElement("${tag}"); ${Object.entries(attrs).map(([key, value]) => `part.setAttribute(${JSON.stringify(key)}, ${JSON.stringify(value)});`).join(" ")} document.getElementById("here").append(part);`;
  new Function("window", "document", "setInterval", "setTimeout", `${rowModule}\n${commandModule}\n${place}`)(window, window.document, (tick: () => void) => { ticks.push(tick); return 0; }, (done: () => void, ms: number) => (ms === 3000 ? later.push(done) : setTimeout(done, ms)));
  const where = window.document.querySelector(`#here > ${tag}`)!;
  const names = () => [...where.querySelectorAll(".tk-row .tk-name")].map((one) => one.textContent);
  const press = (selector: string) => { const one = where.querySelector(selector) as unknown as Press | null; if (one === null) throw new Error(`no ${selector}`); one.focus(); one.click(); };
  const hear = async (name: string) => { for (const one of heard.get(name) ?? []) one(); await settle(); };
  const heardAll = (name: string) => heard.get(name) ?? [];
  return { window, document: window.document, board: cxBoard, where, store, asked, called, ticks, later, names, press, hear, heardAll };
}

it("draws the tasks of the helper the element names, read from cx-schedule's tab by name, the page's own words left as they were", async () => {
  const p = host([
    card("t1", { name: "每天守护 Buy Box", runner: "buy-box" }),
    card("t2", { name: "别人的", runner: "helper" }),
    card("t3", { name: "cx 自己的" }),
  ], { runner: "buy-box" });
  await settle();
  expect(p.names()).toEqual(["每天守护 Buy Box"]);
  expect(p.where.querySelector(".tk-row")?.getAttribute("data-fit")).toBe("page");
  expect([p.document.querySelector("#host > h1")?.textContent, p.document.querySelector("#stores")?.textContent]).toEqual(["Buy Box", "stores"]);
  // Every ask named cx-schedule's tab: the page's own tab was never listed or read.
  expect(p.asked.every((one) => one === "list background-tasks" || one.startsWith("read schedule-"))).toBe(true);
  expect(p.document.getElementById("cx-schedule-tasks-style")).not.toBeNull();
});

it("draws every task where the element names no helper, fitted to a card where it says so, and once however often the element is put back", async () => {
  const p = host([card("t1", { name: "甲", runner: "buy-box" }), card("t2", { name: "乙" })], { fit: "card" });
  await settle();
  expect(p.names().sort()).toEqual(["乙", "甲"]);
  expect(p.where.querySelector(".tk-row")?.getAttribute("data-fit")).toBe("card");
  const lists = p.asked.filter((one) => one === "list background-tasks").length;
  p.document.getElementById("stores")!.append(p.where);
  await settle();
  expect(p.where.querySelectorAll(".bp-rows")).toHaveLength(1);
  expect(p.asked.filter((one) => one === "list background-tasks")).toHaveLength(lists);
});

it("draws over its helper's tasks that they run only while the computer is on, reckoned with every task's runs; the press keeps the keyboard as the rows are drawn again, and a next run goes as its time passes", async () => {
  const hourly = { type: "cron", expr: "17 * * * *" }, soon = at(3, 10, 17);
  const p = host([card("mine", { runner: "buy-box", schedule: hourly, next: soon }), card("often", { schedule: { type: "cron", expr: "*/5 * * * *" }, next: at(3, 10, 5) })], { runner: "buy-box" });
  const opened: number[] = [];
  const line = () => p.where.querySelector(".tk-awake") as unknown as (Press & { tagName: string; textContent: string }) | null;
  const tell = async (minutes: number | null) => { Object.assign(p.board, { context: { locale: "zh", autoOff: { minutes, mayChange: true } }, computer: () => { opened.push(1); return Promise.reject(new Error("unavailable")); } }); await p.hear("context"); };
  await settle();
  expect(line()).toBeNull();
  // The other's run every five minutes keeps the computer on for this one's.
  await tell(10);
  expect(line()).toBeNull();
  p.store.delete("schedule-often.md");
  await p.hear("files");
  expect([line()?.tagName, line()?.textContent]).toEqual(["BUTTON", "定时任务只在 cx 的电脑开着时运行。自动关机 10 分钟 ›"]);
  p.press(".tk-awake");
  await p.hear("files");
  expect([opened, p.document.activeElement === (line() as unknown)]).toEqual([[1], true]);
  const todo = () => p.where.querySelector('.tk-fact[data-step="todo"]') !== null;
  vi.setSystemTime(new Date(Date.parse(soon) + 59_000)); for (const tick of p.ticks) tick();
  expect(todo()).toBe(true);
  vi.setSystemTime(new Date(Date.parse(soon) + 60_000)); for (const tick of p.ticks) tick();
  expect(todo()).toBe(false);
  await tell(null);
  expect(line()).toBeNull();
});

it("presses a task's keys through the page's board, and reads cx-schedule's tab again when the board says its files changed", async () => {
  const p = host([card("t1", { name: "每天守护 Buy Box", runner: "buy-box" })], { runner: "buy-box" });
  await settle();
  p.press('[data-act="run"]');
  await settle();
  p.press('[data-act="switch"]');
  await settle();
  expect(p.called).toEqual(["cron run t1", "cron disable t1"]);
  // No move key: that is the 后台任务 page's alone.
  expect(p.where.querySelector('[data-act="move"]')).toBeNull();
  p.store.set("schedule-t2.md", { text: cardText(card("t2", { name: "新的", runner: "buy-box" })), modified: 9 });
  await p.hear("files");
  expect(p.names()).toContain("新的");
});

it("prints main's line under a row whose press the page's package cannot call, and draws the row as it was", async () => {
  const p = host([card("t1", { name: "每天守护 Buy Box", runner: "buy-box" })], { runner: "buy-box" }, () => Promise.reject(new Error("not_registered")));
  await settle();
  p.press('[data-act="run"]');
  await settle();
  expect(p.called).toEqual(["cron run t1"]);
  expect(p.where.querySelector(".tk-bad")?.textContent).toBe("没有成功，请重试。");
  expect(p.where.querySelector(".tk-row")?.getAttribute("data-state")).toBe("waiting");
});

const command = (file: string, line: string, facts: Record<string, unknown> = {}): Record<string, string> => ({
  [file]: `---\n${Object.entries({ kind: "command", command: line, start: at(3, 9, 48), status: "running", ...facts }).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join("\n")}\n---\n`,
});
const COMMANDS = {
  ...command("command-7-bg1-1.md", "cx's own"),
  ...command("command-8-bg1-2-helper.md", "the guard's", { runner: "buy-box", who: { title: { zh: "购物车守护", en: "Buy Box guard" }, face: 4 } }),
  ...command("command-9-bg1-3-helper.md", "another's", { runner: "helper" }),
  ...command("command-10-bg1-4-helper.md", "no one named", { runner: "" }),
};

it("cx-schedule-commands draws the commands of the helper it names alone, on a card without its face, read from cx-schedule's tab, and its keys call through the page's board", async () => {
  const p = host([card("t1", { runner: "buy-box" })], { runner: "buy-box", fit: "card" }, undefined, "cx-schedule-commands", COMMANDS);
  const lines = () => [...p.where.querySelectorAll(".tk-command")].map((one) => one.textContent);
  await settle();
  expect(lines()).toEqual(["the guard's"]);
  expect(p.where.querySelector(".tk-who")).toBeNull();
  expect(p.asked.every((one) => one === "list background-tasks" || one.startsWith("read command-"))).toBe(true);
  p.press('[data-act="stop"]');
  await settle();
  p.press('[data-act="stop-yes"]');
  await settle();
  expect(p.called).toEqual(["cx-background stop 8-bg1-2-helper"]);
  p.store.set("command-8-bg1-2-helper.md", { text: command("x", "the guard's", { runner: "buy-box", status: "killed", end: at(3, 9, 59) })["x"]!, modified: 9 });
  const place = p.document.getElementById("stores")!;
  place.setAttribute("tabindex", "-1");
  Object.assign(p.where, { none: () => place });
  (p.where.querySelector('[data-act="stop"]') as unknown as Press).focus();
  await p.hear("files");
  // Ended, it leaves the helper's card, and the keyboard goes where the page says.
  expect([p.where.querySelectorAll(".tk-row").length, p.document.activeElement?.id]).toEqual([0, "stores"]);
});

it("draws no next run and no ▶ on a task whose helper is paused, and both again once it goes on; the switch stands as it is", async () => {
  const who = { title: { zh: "购物车守护", en: "Buy Box guard" }, face: 4 };
  const p = host([card("t1", { runner: "buy-box", who: { ...who, paused: true } })], { runner: "buy-box", fit: "card" });
  await settle();
  const stands = () => [p.where.querySelector('[data-act="run"]') !== null, p.where.textContent!.includes("明天"), p.where.querySelector('[role="switch"]')?.getAttribute("aria-checked")];
  expect(stands()).toEqual([false, false, "true"]);
  p.store.set("schedule-t1.md", { text: cardText(card("t1", { runner: "buy-box", who })), modified: 9 });
  await p.hear("files");
  expect(stands()).toEqual([true, true, "true"]);
});

it("a last task deleted hands the keyboard to what the page's `none` answers", async () => {
  const p = host([card("t1", { runner: "buy-box" })], { runner: "buy-box", fit: "card" });
  await settle();
  const next = p.document.getElementById("stores")!;
  next.setAttribute("tabindex", "-1");
  Object.assign(p.where, { none: () => next });
  p.press('[data-act="delete"]');
  p.press('[data-act="delete-yes"]');
  p.store.clear();
  await settle();
  expect([p.where.querySelectorAll(".tk-row").length, p.document.activeElement?.id]).toEqual([0, "stores"]);
});

it("cx-schedule-commands draws every command where it names no helper, once however often it is put back, and nothing where there is none", async () => {
  const p = host([], {}, undefined, "cx-schedule-commands", COMMANDS);
  await settle();
  expect([...p.where.querySelectorAll(".tk-command")].map((one) => one.textContent).sort()).toEqual(["another's", "cx's own", "no one named", "the guard's"]);
  const lists = p.asked.filter((one) => one === "list background-tasks").length;
  p.document.getElementById("stores")!.append(p.where);
  await settle();
  expect([p.where.querySelectorAll(".bp-rows").length, p.asked.filter((one) => one === "list background-tasks").length]).toEqual([1, lists]);
  const none = host([card("t1")], {}, undefined, "cx-schedule-commands");
  await settle();
  expect(none.where.querySelectorAll(".tk-row")).toHaveLength(0);
});

it("reads for all the parts of a page in one queue, eight asks out at once", async () => {
  const p = host(Array.from({ length: 41 }, (_, n) => card(`t${n}`)), {});
  const { read } = p.board;
  let out = 0, most = 0;
  p.board.read = async (given: unknown) => {
    out += 1;
    most = Math.max(most, out);
    try { await new Promise((done) => setTimeout(done, 1)); return await read(given); } finally { out -= 1; }
  };
  for (let n = 0; n < 4; n++) p.document.getElementById("stores")!.append(p.document.createElement("cx-schedule-tasks"));
  await vi.waitFor(() => expect(p.document.querySelectorAll(".tk-row")).toHaveLength(5 * 41), { timeout: 5_000 });
  expect(most).toBe(8);
});

it("the parts of six helpers share each reading, ask at most twice with the computer off, and read by themselves once it is on", async () => {
  const names = ["a", "b", "c", "d", "e", "f"];
  let why: string | undefined = "box_not_running";
  const p = host(names.map((name) => card(`t-${name}`, { runner: name })), { runner: "a" }, undefined, undefined, undefined, async () => { if (why !== undefined) throw new Error(why); });
  for (const name of names) for (const tag of ["cx-schedule-tasks", "cx-schedule-commands"]) {
    if (name === "a" && tag === "cx-schedule-tasks") continue;
    const part = p.document.createElement(tag);
    part.setAttribute("runner", name);
    p.document.getElementById("stores")!.append(part);
  }
  /** A minute by the clock: each timer the parts set, as often as they set one again. */
  const minute = async (): Promise<number> => {
    const before = p.asked.length;
    await settle();
    for (let n = 0; n < 20; n++) { for (const again of p.later.splice(0)) again(); for (const tick of p.ticks) tick(); await settle(); }
    return p.asked.length - before;
  };
  await settle();
  expect(p.asked).toEqual(["list background-tasks"]);
  expect(await minute()).toBe(0);
  // The board's word before the computer is seen to be on: that ask and one more.
  for (const one of p.heardAll("files")) one();
  expect(await minute()).toBe(2);
  // It is on, and does not answer: one ask every three seconds for all of them.
  why = "board_unreadable";
  for (const one of p.heardAll("files")) one();
  expect(await minute()).toBe(21);
  // It answers: one list, each card read once, and every helper's row is there.
  why = undefined;
  expect(await minute()).toBe(1 + names.length);
  expect(p.document.querySelectorAll(".tk-row")).toHaveLength(names.length);
  // Off again and on again.
  why = "box_not_running";
  await p.hear("files");
  await minute();
  const asked = p.asked.length;
  expect(await minute()).toBe(0);
  why = undefined;
  await p.hear("files");
  expect(p.asked.slice(asked)).toEqual(["list background-tasks", ...names.map((name) => `read schedule-t-${name}.md`)]);
});

it("draws with this package's own reader where the page has set an older copy's since", async () => {
  const p = host([card("t1", { name: "mine", runner: "buy-box" })], { runner: "nobody" });
  const old = (): never => { throw new Error("the page's older copy"); };
  Object.assign(p.window, { cxTaskRow: old, cxTaskRows: old });
  for (const tag of ["cx-schedule-tasks", "cx-schedule-commands"]) p.document.getElementById("stores")!.append(p.document.createElement(tag));
  await settle();
  expect([...p.document.querySelectorAll("#stores .tk-name")].map((one) => one.textContent)).toEqual(["mine"]);
});

it("reads and ticks no more once its element is off the page, and reads again put back", async () => {
  const p = host([card("t1", { runs: [{ status: "running", at: at(3, 9, 0) }], runner: "buy-box" })], {});
  await settle();
  const seen = p.asked.length;
  p.where.remove();
  p.store.set("schedule-t1.md", { text: cardText(card("t1", { name: "changed" })), modified: 9 });
  await p.hear("files");
  for (const tick of p.ticks) tick();
  await settle();
  expect(p.asked).toHaveLength(seen);
  p.document.getElementById("here")!.append(p.where);
  for (const tick of p.ticks) tick();
  await settle();
  expect(p.where.textContent).toContain("changed");
  const again = p.asked.length;
  for (const tick of p.ticks) tick();
  await settle();
  expect(p.asked).toHaveLength(again);
});

it("asks no more for a list it never had once its element is off the page, a read that waited included, and asks again put back", async () => {
  let fail: ((error: Error) => void) | undefined;
  const p = host([card("t1", { runner: "buy-box" })], {}, undefined, undefined, undefined, () => new Promise((_done, no) => { fail = no; }));
  await settle();
  await p.hear("files");
  expect(p.asked).toHaveLength(1);
  p.where.remove();
  fail!(new Error("unavailable"));
  await settle();
  for (const again of p.later.splice(0)) again();
  await settle();
  expect(p.asked).toHaveLength(1);
  p.document.getElementById("here")!.append(p.where);
  for (const tick of p.ticks) tick();
  await settle();
  expect(p.asked).toHaveLength(2);
});
