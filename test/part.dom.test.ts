import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Window } from "happy-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cardText, type Card } from "../extensions/board-cards.js";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const rowModule = readFileSync(join(ROOT, "page", "task-row.js"), "utf8");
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
function host(files: Card[], attrs: Record<string, string>, answer: () => Promise<string> = () => Promise.resolve("handled")) {
  const window = new Window({ url: "https://pages.invalid/", settings: { disableJavaScriptEvaluation: true } });
  windows.push(window);
  window.document.write('<!doctype html><html><head></head><body class="kit"><main id="host"><h1>Buy Box</h1><div id="here"></div><p id="stores">stores</p></main></body></html>');
  window.document.documentElement.dataset["locale"] = "zh";
  const store = new Map(files.map((one, n) => [one.file, { text: cardText(one), modified: 1 + n }]));
  const heard = new Map<string, (() => void)[]>();
  const asked: string[] = [];
  const called: string[] = [];
  const named = (given: unknown): string => { const one = given as { tab?: unknown; file?: unknown }; if (one?.tab !== "background-tasks") throw new Error("no_reach"); return String(one.file); };
  const cxBoard = {
    context: { locale: "zh" },
    on: (name: string, listener: () => void) => { heard.set(name, [...(heard.get(name) ?? []), listener]); },
    list: async (given?: { tab?: string }) => { asked.push(`list ${given?.tab}`); if (given?.tab !== "background-tasks") return []; return [...store].map(([file, one]) => ({ file, modified: one.modified, size: one.text.length })); },
    read: async (given: unknown) => { const file = named(given); asked.push(`read ${file}`); const one = store.get(file); if (one === undefined) throw new Error("no_file"); return one.text; },
    command: async (name: string, text: string) => { called.push(`${name} ${text}`); return answer(); },
  };
  Object.assign(window, { cxBoard });
  const place = `const part = document.createElement("cx-schedule-tasks"); ${Object.entries(attrs).map(([key, value]) => `part.setAttribute(${JSON.stringify(key)}, ${JSON.stringify(value)});`).join(" ")} document.getElementById("here").append(part);`;
  new Function("window", "document", "setInterval", `${rowModule}\n${place}`)(window, window.document, () => 0);
  const where = window.document.querySelector("#here > cx-schedule-tasks")!;
  const names = () => [...where.querySelectorAll(".tk-row .tk-name")].map((one) => one.textContent);
  const press = (selector: string) => { const one = where.querySelector(selector) as unknown as Press | null; if (one === null) throw new Error(`no ${selector}`); one.focus(); one.click(); };
  const hear = async (name: string) => { for (const one of heard.get(name) ?? []) one(); await settle(); };
  return { window, document: window.document, where, store, asked, called, names, press, hear };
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
