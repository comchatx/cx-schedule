import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Window } from "happy-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cardOf, cardText, readHelped, type Card } from "../extensions/board-cards.js";
import { scratch } from "./pi.js";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const windows: Window[] = [];
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 11, 3, 10, 0)); });
/** The board's list as a test holds it: `held` is waited on before it answers. */
const listing: { held: Promise<unknown> | undefined } = { held: undefined };
afterEach(async () => { listing.held = undefined; vi.useRealTimers(); for (const window of windows.splice(0)) await window.happyDOM.close(); });

const settle = async (): Promise<void> => { for (let n = 0; n < 20; n++) await new Promise((done) => setTimeout(done, 0)); };
const at = (day: number, hour: number, minute = 0): string => new Date(2026, 11, day, hour, minute).toISOString();
const card = (id: string, more: Partial<Card> = {}): Card => ({
  file: `schedule-${id}.md`, id, name: id, schedule: { type: "cron", expr: "30 8 * * 1-5" }, enabled: true, runner: "cx", next: at(4, 8, 30), runs: [], ...more,
});

/** The page as the board loads it, the board's bridge stood in for: the tab's files, listed and read, the commands it calls, and what it hears. */
function page(files: Card[], locale: "zh" | "en" = "zh", extra: Record<string, string> = {}, commands = true, context: Record<string, unknown> = {}) {
  const window = new Window({ url: "https://pages.invalid/", settings: { disableJavaScriptEvaluation: true } });
  windows.push(window);
  const html = readFileSync(join(ROOT, "page", "tasks.html"), "utf8");
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]!);
  expect(scripts).toHaveLength(1);
  window.document.write(html.replace(/<script>[\s\S]*?<\/script>/g, ""));
  window.document.documentElement.dataset["locale"] = locale;
  const store = new Map<string, { text: string; modified: number }>([
    ...files.map((one, n): [string, { text: string; modified: number }] => [one.file, { text: cardText(one), modified: 1000 + n }]),
    ...Object.entries(extra).map(([file, text]): [string, { text: string; modified: number }] => [file, { text, modified: 1 }]),
  ]);
  const heard = new Map<string, (() => void)[]>();
  const called: string[] = [];
  const written: string[] = [];
  /** How pi answers the next scheduler command; "handled" unless a test says otherwise. */
  const answer = { next: (): Promise<string> => Promise.resolve("handled") };
  /** Each `/cx-schedule sync` the page called, and how the package answers it: by default the cards already stand, "handled". */
  const synced: string[] = [];
  const sync = { next: (): Promise<string> => Promise.resolve("handled") };
  const cxBoard: Record<string, unknown> = {
    context: { locale, ...context },
    on: (name: string, listener: () => void) => { heard.set(name, [...(heard.get(name) ?? []), listener]); },
    list: async () => {
      await listing.held;
      return [...store].map(([file, one]) => ({ file, modified: one.modified, size: one.text.length }));
    },
    read: async (file: string) => { const one = store.get(file); if (one === undefined) throw new Error("missing"); return one.text; },
    write: async (file: string) => { written.push(file); throw new Error("not this page's"); },
  };
  if (commands) cxBoard["command"] = (name: string, text: string, options?: { person?: string }) => {
    if (name === "cx-schedule" && text === "sync") { synced.push(`${text}${options === undefined ? "" : ` ${JSON.stringify(options)}`}`); return sync.next(); }
    called.push(`${name} ${text}${options === undefined ? "" : ` ${JSON.stringify(options)}`}`);
    return answer.next();
  };
  Object.assign(window, { cxBoard });
  new Function("window", "document", "setInterval", scripts[0]!)(window, window.document, () => 0);
  const hear = async (name: string) => { for (const one of heard.get(name) ?? []) one(); await settle(); };
  /** The package writes the card again: as the file now stands. */
  const change = async (one: Card) => { store.set(one.file, { text: cardText(one), modified: (store.get(one.file)?.modified ?? 0) + 1 }); await hear("files"); };
  const row = (id: string) => window.document.getElementById(`schedule-${id}.md`)!;
  const said = async () => { await new Promise((done) => setTimeout(done, 60)); return window.document.getElementById("said")!.textContent; };
  const key = (id: string, act: "run" | "switch") => p().row(id).querySelector(`[data-act="${act}"]`) as unknown as { click(): void; dispatchEvent(event: unknown): boolean; getAttribute(name: string): string | null } | null;
  const result = { window, document: window.document, store, hear, change, row, said, called, written, answer, synced, sync, key, cxBoard };
  const p = () => result;
  return result;
}

const rows = (document: Window["document"]) => [...document.querySelectorAll(".tk-row")].map((one) => [
  one.querySelector(".tk-name")?.textContent, one.getAttribute("data-state"),
  [...one.querySelectorAll(".tk-every, .tk-fact > span[dir]")].map((part) => part.textContent),
  [...one.querySelectorAll(".tk-mark")].map((mark) => mark.getAttribute("data-step")),
  one.querySelector('[data-act="run"]') !== null, one.querySelector('[data-act="switch"]')?.getAttribute("aria-checked"), one.querySelector('[data-act="switch"]')?.hasAttribute("disabled"),
]);

it("draws each row of the sheet's table: the name, how often in the short forms, the last run and its mark, the next run, ▶ and the switch", async () => {
  const p = page([
    card("weekday", { name: "价格检查", last: { status: "success", at: at(3, 8, 30) } }),
    card("every2h", { name: "库存", schedule: { type: "interval", expr: "2h" }, next: at(3, 12), last: { status: "error", at: at(2, 22) } }),
    card("once", { name: "周报", schedule: { type: "once", expr: at(5, 9) }, next: at(5, 9) }),
    card("hourly", { name: "评论", schedule: { type: "cron", expr: "15 * * * *" }, next: at(3, 10, 15) }),
    card("daily", { name: "广告", schedule: { type: "cron", expr: "0 9 * * *" }, next: at(4, 9) }),
    card("monday", { name: "对账", schedule: { type: "cron", expr: "0 9 * * 1" }, next: at(7, 9) }),
    card("monthly", { name: "月报", schedule: { type: "cron", expr: "0 8 1 * *" }, next: at(31, 8), enabled: false }),
  ]);
  await settle();
  expect(p.document.querySelector(".tk-head")?.textContent).toBe("定时任务7");
  expect(p.document.querySelector(".tk-head > svg")).not.toBeNull();
  expect(rows(p.document)).toEqual([
    ["评论", "waiting", ["每小时", "10:15"], ["todo"], true, "true", false],
    ["库存", "failed", ["每 2 小时", "昨天 22:00", "12:00"], ["failed", "todo"], true, "true", false],
    ["价格检查", "waiting", ["工作日 08:30", "08:30", "明天 08:30"], ["done", "todo"], true, "true", false],
    ["广告", "waiting", ["每天 09:00", "明天 09:00"], ["todo"], true, "true", false],
    ["周报", "waiting", ["不重复", "12月5日 周六 09:00"], ["todo"], true, "true", false],
    ["对账", "waiting", ["每周一 09:00", "12月7日 周一 09:00"], ["todo"], true, "true", false],
    // Off: no next run, no ▶; the switch says it. A schedule no words say is left out.
    ["月报", "off", [], [], false, "false", false],
  ]);
  expect(p.row("monthly").textContent).not.toContain("0 8 1");
  expect(p.row("monthly").querySelector(".tk-facts")!.childNodes).toHaveLength(0);
});

it("says a common cron as a person would, in both languages; a step the clock does not keep even, and any other, is left out, the next run staying", async () => {
  const said = [
    ["*/3 * * * *", "每 3 分钟", "Every 3 minutes"], ["* * * * *", "每分钟", "Every minute"], ["*/1 * * * *", "每分钟", "Every minute"],
    ["17 */2 * * *", "每 2 小时", "Every 2 hours"], ["17 */1 * * *", "每小时", "Hourly"],
    ["30 8 * * 1,3,5", "每周一、三、五 08:30", "Every Monday, Wednesday and Friday at 08:30"], ["0 9 * * 6,0", "每周六、日 09:00", "Every Saturday and Sunday at 09:00"],
    ["*/7 * * * *", undefined, undefined], ["0 */5 * * *", undefined, undefined], ["*/60 * * * *", undefined, undefined],
    ["*/3 9 * * *", undefined, undefined], ["*/3 */2 * * *", undefined, undefined], ["*/3 * 1 * *", undefined, undefined], ["0 0-7,20-23 23,24 12 *", undefined, undefined],
  ] as const;
  for (const [locale, at] of [["zh", 1], ["en", 2]] as const) {
    const p = page(said.map(([expr], n) => card(`t${n}`, { schedule: { type: "cron", expr } })), locale);
    await settle();
    expect(said.map((_, n) => p.row(`t${n}`).querySelector(".tk-every")?.textContent)).toEqual(said.map((one) => one[at]));
    // Nothing of the expression is said, and the next run stands in every row.
    expect(said.map((_, n) => p.row(`t${n}`).querySelectorAll("code").length + p.row(`t${n}`).querySelectorAll(".tk-fact.tk-end").length)).toEqual(said.map(() => 1));
  }
});

it("says an interval in the row's own words, in both languages: whole minutes and hours; seconds that make neither are left out", async () => {
  const said = [
    ["1m", "每分钟", "Every minute"], ["5m", "每 5 分钟", "Every 5 minutes"], ["90m", "每 90 分钟", "Every 90 minutes"], ["120s", "每 2 分钟", "Every 2 minutes"],
    ["1h", "每小时", "Hourly"], ["60m", "每小时", "Hourly"], ["6h", "每 6 小时", "Every 6 hours"], ["1d", "每 24 小时", "Every 24 hours"], ["45s", undefined, undefined], ["90s", undefined, undefined],
  ] as const;
  for (const [locale, at] of [["zh", 1], ["en", 2]] as const) {
    const p = page(said.map(([expr], n) => card(`t${n}`, { schedule: { type: "interval", expr } })), locale);
    await settle();
    expect(said.map((_, n) => p.row(`t${n}`).querySelector(".tk-every")?.textContent)).toEqual(said.map((one) => one[at]));
  }
});

it("draws who runs each task before its name: cx's figure, a helper's in its face's two colours, none where no report named the helper", async () => {
  const p = page([
    card("mine", { name: "价格检查" }),
    card("guard", { name: "Buy Box", runner: "buy-box", who: { title: { zh: "购物车守护", en: "Buy Box guard" }, face: 4 } }),
    card("unnamed", { name: "库存", runner: "delegate" }),
  ]);
  // The board's figure, as a page is handed it: a still copy is taken, its hands removed, and its ids made the mark's own.
  const mounted: unknown[] = [];
  Object.assign(p.window, { CxCharacter: { MARK_W: 126, BODY_BOX: { x: 1, y: 2, w: 113, h: 77 }, mount: (_at: unknown, options: unknown) => {
    mounted.push(options);
    const svg = p.document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.innerHTML = '<g class="cx-hands"></g><mask id="m"></mask><g mask="url(#m)"></g>';
    return { element: svg };
  } } });
  await settle();
  const who = (id: string) => p.row(id).querySelector(".tk-name > .tk-who");
  expect(["mine", "guard", "unnamed"].map((id) => [who(id)?.getAttribute("data-who"), who(id)?.getAttribute("aria-label"), who(id)?.getAttribute("title"), who(id)?.getAttribute("role")])).toEqual([
    ["cx", "cx", "cx", "img"], ["helper", "购物车守护", "购物车守护", "img"], [undefined, undefined, undefined, undefined],
  ]);
  expect([who("guard")?.getAttribute("data-face"), who("guard")?.getAttribute("style"), who("mine")?.getAttribute("style")]).toEqual(["cobalt-olive", "--a: var(--helper-cobalt); --b: var(--helper-olive);", null]);
  // The face stands before the name, which stays the row's words.
  expect(p.row("guard").querySelector(".tk-name")?.firstElementChild?.className).toBe("tk-who");
  expect(p.row("guard").querySelector(".tk-name")?.textContent).toBe("Buy Box");
  const svg = who("guard")!.querySelector("svg")!;
  const own = svg.querySelector("mask")?.id ?? "";
  expect([svg.getAttribute("viewBox"), svg.getAttribute("aria-hidden"), svg.querySelector(".cx-hands"), /^m-who\d+$/.test(own), svg.querySelector("[mask]")?.getAttribute("mask")]).toEqual(["1 2 113 77", "true", null, true, `url(#${own})`]);
  // Each mark's ids are its own.
  expect(who("mine")!.querySelector("mask")?.id).not.toBe(own);
  expect(mounted).toEqual([{ size: 126, state: "ready", motion: "still" }]);
});

it("draws no face where the board hands no figure", async () => {
  const p = page([card("mine"), card("guard", { runner: "buy-box", who: { title: { zh: "购物车守护", en: "Buy Box guard" }, face: 4 } })], "en");
  await settle();
  expect(p.document.querySelectorAll(".tk-who")).toHaveLength(0);
});

it("draws the signed empty line where the tab holds no card of the package's, a malformed one or another package's file alone", async () => {
  const p = page([], "zh", { "schedule-x.md": "not a card\n", "command-1.md": "---\nkind: \"task\"\ntype: \"command\"\n---\n" });
  await settle();
  expect(p.document.querySelector(".board-empty")?.textContent).toBe("后台任务会显示在这里。");
  expect(p.document.querySelector(".tk-list")).toBeNull();
});

it("draws a row again when its card changes", async () => {
  const p = page([card("weekday", { name: "价格检查" })]);
  await settle();
  await p.change(card("weekday", { name: "价格检查", last: { status: "success", at: at(3, 9, 59) } }));
  expect(rows(p.document)[0]![2]).toEqual(["工作日 08:30", "09:59", "明天 08:30"]);
});

/** The line under a row whose press did not go through: its words and its role; null where none stands. */
const bad = (p: { row: (id: string) => { querySelector(selector: string): { textContent: string | null; getAttribute(name: string): string | null } | null } | null }, id: string) => {
  const line = p.row(id)?.querySelector(".tk-bad");
  return line === null || line === undefined ? null : [line.textContent, line.getAttribute("role")];
};

/** A call held until the test answers it, as pi answers a command a while after the press. */
function held(p: ReturnType<typeof page>) {
  const out: { resolve: (value: string) => void; reject: (error: Error) => void }[] = [];
  p.answer.next = () => new Promise((resolve, reject) => { out.push({ resolve, reject }); });
  return out;
}

it("a named task's row is drawn from its helper's runs: the one at work as not yet ended, not ✓; ✓ at the last ended run; nothing before any", async () => {
  const handed = at(3, 9, 0);
  // As the mirror writes a named card: its helper's runs, no `last` of the scheduler's.
  const named = (id: string, runs: Card["runs"]) => card(id, { name: id, runner: "buy-box", runs });
  const p = page([
    named("guard-a", [{ status: "running", at: handed }]),
    named("guard-b", [{ status: "running", at: handed }]),
    named("guard-c", []),
  ]);
  await settle();
  expect(rows(p.document).map((one) => [one[0], one[1], one[3], one[4]])).toEqual([
    ["guard-a", "running", ["now", "todo"], false], ["guard-b", "running", ["now", "todo"], false], ["guard-c", "waiting", ["todo"], true],
  ]);
  await p.change(named("guard-a", [{ status: "success", at: at(3, 9, 2) }]));
  await p.change(named("guard-c", [{ status: "error", at: at(3, 9, 5) }]));
  expect(rows(p.document).map((one) => [one[0], one[1], one[3]])).toEqual([
    ["guard-a", "waiting", ["done", "todo"]], ["guard-b", "running", ["now", "todo"]], ["guard-c", "failed", ["failed", "todo"]],
  ]);
  expect(p.row("guard-a").textContent).toContain("09:02");
  // A scheduler's `last` on a named card is not read.
  await p.change(card("guard-c", { name: "guard-c", runner: "buy-box", runs: [], last: { status: "success", at: handed } }));
  expect(rows(p.document).find((one) => one[0] === "guard-c")![3]).toEqual(["todo"]);
});

it("the reviewer's projection: a handoff skipped at 13:57 and the helper's end at 13:58, across a fresh session, are drawn at 13:58 alone, collapsed and expanded; a plain task as on main", async () => {
  // The c3 ledger's three times: the skipped fire's handoff, the scheduler's success for it, and the helper's real end.
  const skipped = "2026-12-11T13:57:50.930Z", recorded = "2026-12-11T13:57:50.931Z", end = "2026-12-11T13:58:04.614Z";
  const stored = { id: "guard1", name: "Guard", prompt: "helper: buy-box\nCheck B0A.", type: "interval", schedule: "1m", enabled: true,
    lastStatus: "success", lastRunAt: recorded, runHistory: [{ id: "h1", status: "success", message: "Run completed", createdAt: skipped }] };
  // The session before: the helper's run ended at 13:58, and its card was written.
  const before = cardOf(stored, { now: { state: "done", started: "2026-12-11T13:57:01.000Z", ended: end }, runs: [{ status: "success", at: end }] })!;
  const tab = scratch();
  writeFileSync(join(tab, before.file), cardText(before));
  // A fresh session: no present run heard; the ended runs read back from the card.
  const fresh = cardOf(stored, { runs: readHelped(tab).get("guard1")!.runs })!;
  const plain = cardOf({ ...stored, id: "plain1", name: "Plain", prompt: "Check B0A." })!;
  const p = page([fresh, plain]);
  await settle();
  const hm = (iso: string): string => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
  for (const id of ["guard1", "plain1"]) (p.row(id).querySelector('[data-act="runs"]') as unknown as { click(): void }).click();
  await settle();
  const collapsed = (id: string) => p.row(id).querySelector(".tk-facts")!.textContent!;
  const expanded = (id: string) => [...p.row(id).querySelectorAll(".tk-runs > li")].map((one) => one.textContent!);
  expect(collapsed("guard1")).toContain(hm(end));
  expect(collapsed("guard1")).not.toContain(hm(skipped));
  expect(expanded("guard1")).toHaveLength(1);
  expect(expanded("guard1")[0]).toContain(hm(end));
  expect(expanded("guard1").some((one) => one.includes(hm(skipped)))).toBe(false);
  expect([...p.row("guard1").querySelectorAll(".tk-facts .tk-mark")].map((mark) => mark.getAttribute("data-step"))[0]).toBe("done");
  // A task cx runs itself: the scheduler's record, at 13:57, as on main.
  expect(collapsed("plain1")).toContain(hm(recorded));
  expect(expanded("plain1")).toHaveLength(1);
  expect(expanded("plain1")[0]).toContain(hm(skipped));
});

it("a missed run has the mark of a stopped one and its time, and its own word for a screen reader and in the list of runs; the next run takes its place", async () => {
  const missed = { status: "stopped" as const, at: at(3, 9), missed: true as const }, ended = { status: "stopped" as const, at: at(3, 9) }, done = { status: "success" as const, at: at(3, 10) };
  const files = [card("mine", { last: missed, runs: [missed] }), card("guard", { runner: "buy-box", runs: [missed] }), card("once", { enabled: false, last: missed, runs: [missed] }), card("cut", { last: ended, runs: [ended] }), card("later", { last: done, runs: [missed, done] })];
  for (const [locale, word, cut] of [["zh", "没有运行", "已停止"], ["en", "Missed", "Stopped"]] as const) {
    const p = page(files, locale);
    await settle();
    const facts = (id: string) => [...p.row(id).querySelectorAll('.tk-fact[data-step="stopped"]')].map((one) => one.querySelector(".unseen")!.textContent!.replace(/[（）() ]/g, ""));
    expect(["mine", "guard", "once", "cut", "later"].map(facts)).toEqual([[word], [word], [word], [cut], []]);
    for (const id of ["mine", "cut", "later"]) (p.row(id).querySelector('[data-act="runs"]') as unknown as { click(): void }).click();
    await settle();
    const lines = (id: string) => [...p.row(id).querySelectorAll(".tk-runs > li")].map((one) => [one.querySelector(".tk-mark")!.getAttribute("data-step"), one.textContent!.includes(word)]);
    expect(["mine", "cut", "later"].map(lines)).toEqual([[["stopped", true]], [["stopped", false]], [["done", false], ["stopped", true]]]);
  }
});

/** The line over the tasks as drawn: its words, and whether it is a press. */
const line = (p: ReturnType<typeof page>) => { const one = p.document.querySelector(".tk-awake"); return one === null ? null : [one.textContent, one.tagName]; };
const hourly = { type: "cron", expr: "17 * * * *" };
/** The page on a platform that tells it when the computer goes off, and opens its window at a press. */
async function told(files: Card[], autoOff: unknown, locale: "zh" | "en" = "zh", more: Record<string, unknown> = {}) {
  const p = page(files, locale, {}, true, { autoOff, ...more });
  const opened: number[] = [];
  p.cxBoard["computer"] = () => { opened.push(1); return Promise.resolve(); };
  await p.hear("context"); await settle();
  return { ...p, opened };
}

it("over the tasks one line says that they run only while the computer is on, while a run falls after it goes off: a press for whom may change that, words for a member, nothing where it is kept on or not told", async () => {
  const files = [card("guard", { schedule: hourly, next: at(3, 10, 17) })];
  const p = await told(files, { minutes: 10, mayChange: true });
  expect(line(p)).toEqual(["定时任务只在 cx 的电脑开着时运行。自动关机 10 分钟 ›", "BUTTON"]);
  (p.document.querySelector(".tk-awake") as unknown as { click(): void }).click();
  expect([p.opened, p.called]).toEqual([[1], []]);
  expect(line(await told(files, { minutes: 90, mayChange: false }, "en"))).toBeNull();
  expect(line(await told(files, { minutes: 10, mayChange: false }, "en"))).toEqual(["Scheduled tasks run only while cx's computer is on.Switch off when idle 10 min", "P"]);
  for (const off of [{ minutes: null, mayChange: true }, undefined]) expect(line(await told(files, off))).toBeNull();
  // An app that tells it and has no window to open: the words alone.
  const older = page(files, "zh", {}, true, { autoOff: { minutes: 10, mayChange: true } });
  await settle();
  expect(line(older)?.[1]).toBe("P");
});

it("only a task whose own even runs keep the computer on needs no line, and it silences none for another; how long the computer still stays on is not guessed, and a task that has missed a run has no part in it", async () => {
  const said = async (files: Card[], minutes: number) => line(await told(files, { minutes, mayChange: true }))?.[0]?.replace(/^.*自动关机 /, "") ?? null;
  const cron = (id: string, expr: string, next = at(3, 10, 30)) => card(id, { schedule: { type: "cron", expr }, next });
  const guard = card("guard", { schedule: hourly, next: at(3, 10, 17) }), often = cron("often", "*/5 * * * *", at(3, 10, 5)), daily = cron("daily", "30 8 * * *", at(4, 8, 30));
  expect([await said([guard], 59), await said([guard], 60), await said([daily], 480), await said([often], 10), await said([often], 4)]).toEqual(["59 分钟 ›", null, "8 小时 ›", null, "4 分钟 ›"]);
  expect([await said([cron("six", "0 */6 * * *", at(3, 12))], 360), await said([card("span", { schedule: { type: "interval", expr: "90m" }, next: at(3, 11, 30) })], 90), await said([card("span", { schedule: { type: "interval", expr: "90m" }, next: at(3, 11, 30) })], 89)]).toEqual([null, null, "1 小时 29 分钟 ›"]);
  // By day alone, on workdays alone, uneven: a longer gap follows.
  expect([await said([cron("day", "0,30 9-17 * * *")], 60), await said([cron("work", "*/5 * * * 1-5")], 60), await said([cron("uneven", "*/7 * * * *")], 60)]).toEqual(["1 小时 ›", "1 小时 ›", "1 小时 ›"]);
  // Due once in twenty minutes, beside one every five: the line. Off: no run to come.
  const once = card("once", { schedule: { type: "once", expr: at(3, 10, 20) }, next: at(3, 10, 20) });
  expect([await said([once], 10), await said([often, once], 10), await said([card("off", { enabled: false, next: undefined as never })], 10)]).toEqual(["10 分钟 ›", "10 分钟 ›", null]);
  // On an organisation's board, another person's task every five minutes, whose cx may not even run.
  const both = await told([{ ...often, owner: "b" }, { ...once, owner: "a" }], { minutes: 10, mayChange: true }, "zh", { board: "organization" });
  expect([both.document.querySelectorAll(".tk-row").length, line(both)?.[1]]).toEqual([2, "BUTTON"]);
  // Its next run thirty seconds past, still shown as the next: it keeps nothing on.
  vi.setSystemTime(new Date(2026, 11, 3, 10, 5, 30));
  expect(await said([often], 10)).toBe("10 分钟 ›");
  vi.setSystemTime(new Date(2026, 11, 3, 10, 0));
  const missed = { status: "stopped" as const, at: at(3, 9, 17), missed: true as const };
  expect([await said([{ ...guard, last: missed, runs: [missed] }], 10), await said([{ ...guard, runs: [missed, { status: "success", at: at(3, 9, 40) }] }, daily], 10)]).toEqual([null, "10 分钟 ›"]);
});

it("a run missed with the computer off says so in its row; the newest is the press while the computer still goes off by itself, and without the platform's word all is as before", async () => {
  const off = { status: "stopped" as const, at: at(3, 9, 17), missed: true as const, off: true as const };
  const files = [card("guard", { schedule: hourly, next: at(3, 10, 17), runs: [{ ...off, at: at(3, 7, 17) }, { status: "stopped", at: at(3, 8, 17), missed: true }, off] })];
  const runs = async (autoOff: unknown, locale: "zh" | "en" = "zh") => {
    const p = await told(files, autoOff, locale);
    (p.row("guard").querySelector('[data-act="runs"]') as unknown as { click(): void }).click();
    return { p, lines: [...p.row("guard").querySelectorAll(".tk-runs > li")].map((one) => [one.textContent, one.querySelector("button") !== null]) };
  };
  const { p, lines } = await runs({ minutes: 10, mayChange: true });
  expect(lines).toEqual([["09:17 没有运行当时 cx 的电脑关着›", true], ["08:17 没有运行", false], ["07:17 没有运行当时 cx 的电脑关着", false]]);
  (p.row("guard").querySelector(".tk-run-open") as unknown as { click(): void }).click();
  expect(p.opened).toEqual([1]);
  const words = [["Missed · 09:17cx's computer was off", false], ["Missed · 08:17", false], ["Missed · 07:17cx's computer was off", false]];
  expect((await runs({ minutes: 10, mayChange: false }, "en")).lines).toEqual(words);
  expect((await runs({ minutes: null, mayChange: true }, "en")).lines).toEqual(words);
  expect((await runs(undefined)).lines).toEqual([["09:17 没有运行", false], ["08:17 没有运行", false], ["07:17 没有运行", false]]);
});

it("the mark and time of a missed last run open the task's runs and close them, as its name does, and keep the keyboard; any other last run is no press", async () => {
  const missed = { status: "stopped" as const, at: at(3, 9, 17), missed: true as const }, done = { status: "success" as const, at: at(3, 9, 17) };
  for (const runner of ["cx", "buy-box"]) {
    const p = page([card("missed", { runner, last: missed, runs: [missed] }), card("done", { runner, last: done, runs: [done] })]);
    await settle();
    const key = () => p.row("missed").querySelector('[data-act="missed"]') as unknown as { focus(): void; click(): void; getAttribute(name: string): string | null; textContent: string };
    const stands = () => [key().getAttribute("aria-expanded"), p.row("missed").querySelector('[data-act="runs"]')!.getAttribute("aria-expanded"), p.row("missed").querySelector(".tk-runs") !== null, p.document.activeElement === (key() as unknown)];
    expect([key().textContent, stands()]).toEqual(["09:17（没有运行）", ["false", "false", false, false]]);
    key().focus(); key().click();
    expect(stands()).toEqual(["true", "true", true, true]);
    key().click();
    expect(stands()).toEqual(["false", "false", false, true]);
    expect(p.row("done").querySelectorAll(".tk-facts button")).toHaveLength(0);
  }
});

it("a next run whose time has passed is not drawn as the next any more", async () => {
  const p = page([card("gone", { schedule: hourly, next: at(3, 9, 17) }), card("now", { schedule: hourly, next: at(3, 10) })]);
  await settle();
  expect(["gone", "now"].map((id) => p.row(id).querySelector('.tk-fact[data-step="todo"]') !== null)).toEqual([false, true]);
});

it("a named task's runs are drawn as the card holds them, its helper's: one an older package's card has waiting as at work, ended runs done, failed, 已停止 or 已暂停, its last result the last run's and never a pause's", async () => {
  const handed = at(3, 9, 0);
  const named = (id: string, helper: Card["helper"], runs: Card["runs"]) => card(id, { name: id, runner: "buy-box", last: { status: "success", at: handed }, runs, ...(helper === undefined ? {} : { helper }) });
  const before = { status: "success" as const, at: at(3, 8, 1) };
  const p = page([
    named("waits", { state: "waiting", since: handed } as Card["helper"], [before, { status: "running", at: handed }]),
    named("ended", { state: "done", started: handed, ended: at(3, 9, 2) }, [before, { status: "success", at: at(3, 9, 2) }]),
    named("halted", { state: "stopped", started: handed, ended: at(3, 9, 3) }, [before, { status: "stopped", at: at(3, 9, 3) }]),
    named("broke", { state: "failed", started: handed, ended: at(3, 9, 3) }, [before, { status: "error", at: at(3, 9, 3) }]),
    named("held", { state: "paused", started: handed, ended: at(3, 9, 4) }, [before, { status: "paused", at: at(3, 9, 4) }]),
  ]);
  await settle();
  const open = (id: string) => (p.row(id).querySelector('[data-act="runs"]') as unknown as { click(): void }).click();
  const lines = (id: string) => [...p.row(id).querySelectorAll(".tk-runs > li")].map((one) => [one.querySelector(".tk-mark")?.getAttribute("data-step") ?? null, one.textContent]);
  for (const id of ["waits", "ended", "halted", "broke", "held"]) open(id);
  await settle();
  expect(["waits", "ended", "halted", "broke", "held"].map((id) => lines(id))).toEqual([
    [["now", "09:00 正在运行"], ["done", "08:01 已完成"]], [["done", "09:02 已完成"], ["done", "08:01 已完成"]],
    [["stopped", "09:03 已停止"], ["done", "08:01 已完成"]], [["failed", "09:03 失败"], ["done", "08:01 已完成"]], [["todo", "09:04 已暂停"], ["done", "08:01 已完成"]],
  ]);
  const facts = (id: string) => [p.row(id).getAttribute("data-state"), [...p.row(id).querySelectorAll(".tk-facts .tk-mark")].map((mark) => mark.getAttribute("data-step"))];
  expect([facts("waits"), facts("halted"), facts("broke"), facts("held")]).toEqual([["running", ["now", "todo"]], ["waiting", ["stopped", "todo"]], ["failed", ["failed", "todo"]], ["waiting", ["done", "todo"]]]);
  expect(p.row("held").querySelector(".tk-facts")?.textContent).toContain("08:01");
});

it("▶ calls the scheduler's own /cron run with the task's id and turns while pi has it; handled, the row as the tab reads it, with no sync sent, and the card says the rest", async () => {
  const p = page([card("weekday", { name: "价格检查" })]);
  await settle();
  const out = held(p);
  p.key("weekday", "run")!.click();
  await settle();
  expect(p.called).toEqual(["cron run weekday"]);
  expect(p.row("weekday").getAttribute("data-state")).toBe("running");
  expect(p.row("weekday").querySelector(".hc-spin")).not.toBeNull();
  expect(p.key("weekday", "run")).toBeNull();
  expect(await p.said()).toBe("正在运行");
  out[0]!.resolve("handled");
  await settle();
  expect(p.synced).toEqual([]);
  expect(p.row("weekday").getAttribute("data-state")).toBe("waiting");
  await p.change(card("weekday", { name: "价格检查", last: { status: "running", at: at(3, 10) } }));
  expect(p.row("weekday").querySelector(".hc-spin")).not.toBeNull();
  await p.change(card("weekday", { name: "价格检查", last: { status: "success", at: at(3, 10) } }));
  expect(p.row("weekday").querySelector(".hc-spin")).toBeNull();
  expect(p.written).toEqual([]);
});

it("keeps each task where it stood when the page opened, switched off or on by the pointer or the keyboard, and puts one that comes after them", async () => {
  const p = page([card("a", { next: at(4, 8, 0) }), card("b", { next: at(4, 9, 0) }), card("c", { next: at(4, 10, 0) })]);
  await settle();
  const order = () => [...p.document.querySelectorAll(".tk-row")].map((one) => one.id);
  const pointer = (id: string) => p.key(id, "switch")!.dispatchEvent(new p.window.MouseEvent("click", { bubbles: true, detail: 1 }));
  pointer("a");
  await settle();
  const { next: _next, ...off } = card("a", { enabled: false });
  await p.change(off);
  // The pointer going elsewhere moves nothing.
  p.document.body.dispatchEvent(new p.window.PointerEvent("pointerover", { bubbles: true }));
  expect([order(), p.key("a", "switch")!.getAttribute("aria-checked")]).toEqual([["schedule-a.md", "schedule-b.md", "schedule-c.md"], "false"]);
  // A second press at the same place turns the same task back on.
  (p.document.querySelectorAll('.tk-row [data-act="switch"]')[0] as unknown as { dispatchEvent(event: unknown): boolean }).dispatchEvent(new p.window.MouseEvent("click", { bubbles: true, detail: 1 }));
  await settle();
  expect(p.called).toEqual(["cron disable a", "cron enable a"]);
  await p.change(card("a", { next: at(4, 8, 0) }));
  // By the keyboard too, the keyboard staying on it.
  p.key("b", "switch")!.click();
  await settle();
  const { next: _later, ...bOff } = card("b", { enabled: false });
  await p.change(bOff);
  expect([order(), p.document.activeElement]).toEqual([["schedule-a.md", "schedule-b.md", "schedule-c.md"], p.key("b", "switch")]);
  // A task that comes, even one due first, is put after the rows already drawn, so none of them moves.
  await p.change(card("d", { next: at(4, 7, 0) }));
  expect(order()).toEqual(["schedule-a.md", "schedule-b.md", "schedule-c.md", "schedule-d.md"]);
});

it("sorts the tasks anew, the ones off after the rest, when the page is opened", async () => {
  const { next: _next, ...off } = card("a", { enabled: false });
  const p = page([off, card("b", { next: at(4, 9, 0) }), card("c", { next: at(4, 8, 0) })]);
  await settle();
  expect([...p.document.querySelectorAll(".tk-row")].map((one) => one.id)).toEqual(["schedule-c.md", "schedule-b.md", "schedule-a.md"]);
});

it("the switch calls /cron disable and enable, by a press and by Space, the keyboard left on it, and a held Space calls nothing", async () => {
  const p = page([card("weekday", { name: "价格检查" })]);
  await settle();
  p.key("weekday", "switch")!.click();
  await settle();
  expect(p.called).toEqual(["cron disable weekday"]);
  expect(p.document.activeElement).toBe(p.key("weekday", "switch"));
  const { next: _next, ...off } = card("weekday", { name: "价格检查", enabled: false });
  await p.change(off);
  expect(p.key("weekday", "switch")!.getAttribute("aria-checked")).toBe("false");
  const space = (type: "keydown" | "keyup", repeat = false) => p.key("weekday", "switch")!.dispatchEvent(new p.window.KeyboardEvent(type, { key: " ", repeat, bubbles: true, cancelable: true }));
  space("keydown"); space("keyup");
  await settle();
  expect(p.called).toEqual(["cron disable weekday", "cron enable weekday"]);
  expect(p.document.activeElement).toBe(p.key("weekday", "switch"));
  space("keydown", true);
  await settle();
  expect(p.called).toHaveLength(2);
  expect(p.written).toEqual([]);
});

it("a row sends each press at the press, another of its presses out or not, drawn as the last pressed with no ▶ while a switch press is out; another row's keys stay free", async () => {
  const p = page([card("one"), card("two")]);
  await settle();
  const out = held(p);
  p.key("one", "switch")!.click();
  await settle();
  expect(p.key("one", "switch")!.getAttribute("aria-checked")).toBe("false");
  p.key("one", "switch")!.click();
  await settle();
  expect([p.called, p.synced, p.key("one", "switch")!.getAttribute("aria-checked"), p.key("one", "run")]).toEqual([["cron disable one", "cron enable one"], [], "true", null]);
  p.key("two", "run")!.click();
  await settle();
  expect(p.called).toEqual(["cron disable one", "cron enable one", "cron run two"]);
  out[0]!.resolve("handled");
  await settle();
  expect([p.key("one", "switch")!.getAttribute("aria-checked"), p.key("one", "run")]).toEqual(["true", null]);
  out[1]!.resolve("handled");
  await settle();
  expect(p.key("one", "run")).not.toBeNull();
});

it("two answers a millisecond apart, the tab's list taking a few: ▶ is back after one shared read, the list called a fixed few times", async () => {
  const p = page([card("one")]);
  await settle();
  const out = held(p);
  p.key("one", "switch")!.click();
  await settle();
  p.key("one", "switch")!.click();
  await settle();
  const list = p.cxBoard["list"] as () => Promise<unknown>;
  let lists = 0;
  p.cxBoard["list"] = async () => { lists++; await new Promise((done) => setTimeout(done, 5)); return list(); };
  out[0]!.resolve("handled");
  await new Promise((done) => setTimeout(done, 1));
  out[1]!.resolve("handled");
  await new Promise((done) => setTimeout(done, 300));
  expect([p.key("one", "switch")!.getAttribute("aria-checked"), p.key("one", "run") !== null, lists]).toEqual(["true", true, 2]);
});

it("says main's own line only where the call is refused, the row back as its card stands; a handled call says nothing", async () => {
  const p = page([card("weekday", { name: "价格检查" })]);
  await settle();
  p.answer.next = () => Promise.reject(new Error("command_error: Task not found: weekday"));
  p.key("weekday", "switch")!.click();
  await settle();
  expect(bad(p, "weekday")).toEqual(["没有成功，请重试。", "alert"]);
  expect(p.key("weekday", "switch")!.getAttribute("aria-checked")).toBe("true");
  p.answer.next = () => Promise.reject(new Error("box_not_running"));
  p.key("weekday", "run")!.click();
  await settle();
  expect(bad(p, "weekday")).toEqual(["没有成功，请重试。", "alert"]);
  expect(p.row("weekday").querySelector(".hc-spin")).toBeNull();
  p.document.getElementById("said")!.textContent = "";
  p.answer.next = () => Promise.resolve("handled");
  p.key("weekday", "switch")!.click();
  await settle();
  expect([await p.said(), bad(p, "weekday")]).toEqual(["", null]);
});

it("on a board that cannot call a command the cards are drawn without keys and nothing is said; a scheduled row's press answered unavailable says main's line once, then the keys go", async () => {
  const bare = page([card("one", { name: "价格检查" })], "zh", {}, false);
  await settle();
  expect(rows(bare.document)).toEqual([["价格检查", "waiting", ["工作日 08:30", "明天 08:30"], ["todo"], false, undefined, undefined]]);
  expect(await bare.said()).toBe("");
  for (const act of ["switch", "run"] as const) {
    const old = page([card("one", { name: "价格检查" })]);
    await settle();
    old.answer.next = () => Promise.reject(new Error("unavailable"));
    old.key("one", act)!.click();
    await settle();
    expect(old.document.querySelector('.tk-keys [data-act]')).toBeNull();
    expect(old.row("one").querySelector(".hc-spin")).toBeNull();
    expect([bad(old, "one"), await old.said()]).toEqual([["没有成功，请重试。", "alert"], ""]);
    expect(old.synced).toEqual([]);
  }
});

it("a key acts on the task its card's file names: a card whose own id does not agree with its file name is drawn without keys", async () => {
  const p = page([card("one")], "zh", {
    "schedule-two.md": cardText(card("other", { name: "copied" })),
    "schedule-bad name.md": cardText(card("bad name", { name: "odd" })),
  });
  await settle();
  expect(p.key("one", "run")).not.toBeNull();
  expect(p.row("two").querySelector(".tk-keys [data-act]")).toBeNull();
  expect(p.row("two").querySelector(".tk-name")?.textContent).toBe("copied");
  expect(p.document.getElementById("schedule-bad name.md")?.querySelector(".tk-keys [data-act]")).toBeNull();
  p.key("one", "switch")!.click();
  await settle();
  expect(p.called).toEqual(["cron disable one"]);
});

it("a word from the board while a read is under way is read once more after it: the row ends as the newest card stands", async () => {
  const p = page([card("one")]);
  await settle();
  const board = p.cxBoard as { read: (file: string) => Promise<string> };
  const normal = board.read;
  let late: ((raw: string) => void) | undefined;
  board.read = (file) => (late === undefined ? new Promise((done) => { late = done; }) : normal(file));
  void p.hear("files");
  const { next: _next, ...off } = card("one", { enabled: false });
  await p.change(off);
  await p.hear("files");
  expect(p.key("one", "switch")!.getAttribute("aria-checked")).toBe("true");
  late!(cardText(card("one")));
  await settle();
  expect(p.key("one", "switch")!.getAttribute("aria-checked")).toBe("false");
});

it("the name's whole text is a tip over its words alone, never over the row's blank space", async () => {
  const p = page([card("weekday", { name: "检查我店铺里所有在售商品的价格并与竞品逐一比较" })]);
  await settle();
  const name = p.row("weekday").querySelector(".tk-name")!;
  expect(name.hasAttribute("title")).toBe(false);
  expect(p.row("weekday").hasAttribute("title")).toBe(false);
  expect(name.querySelector(":scope > button")?.hasAttribute("title")).toBe(false);
  expect(name.querySelector(":scope > button > span")?.getAttribute("title")).toBe("检查我店铺里所有在售商品的价格并与竞品逐一比较");
});

it("twenty tasks make twenty rows, counted in the head", async () => {
  const p = page(Array.from({ length: 20 }, (_, n) => card(`t${n}`, { name: `任务 ${n}`, next: at(4, n % 24) })));
  await settle();
  expect(p.document.querySelectorAll(".tk-row")).toHaveLength(20);
  expect(p.document.querySelector(".tk-count")?.textContent).toBe("20");
});

it("speaks English where the board does", async () => {
  const p = page([card("weekday", { name: "Price check", last: { status: "success", at: at(3, 8, 30) } }), card("once", { name: "Report", schedule: { type: "once", expr: at(4, 9) }, next: at(4, 9) })], "en");
  await settle();
  expect(p.document.querySelector(".tk-head")?.textContent).toBe("Scheduled tasks2");
  expect(rows(p.document).map((one) => one[2])).toEqual([["Weekdays at 08:30", "08:30", "Tomorrow, 08:30"], ["Once", "Tomorrow, 09:00"]]);
  expect(p.row("weekday").querySelector('[data-act="run"]')?.getAttribute("aria-label")).toBe("Run now “Price check”");
  expect(p.document.title).toBe("Background tasks");
});

it("the name shows the task's runs under the row, the newest first: five, then all at 「显示更多」; a pause and a resume without a mark; none, 「暂无运行记录」", async () => {
  const runs: Card["runs"] = [
    { status: "success", at: at(1, 8, 30) }, { status: "error", at: at(2, 8, 30) }, { status: "paused", at: at(2, 9) },
    { status: "resumed", at: at(2, 9, 5) }, { status: "success", at: at(3, 8, 30) }, { status: "success", at: at(3, 9) }, { status: "running", at: at(3, 9, 58) },
  ];
  const p = page([card("weekday", { name: "价格检查", runs }), card("none", { name: "评论", next: at(5, 9) })]);
  await settle();
  const name = (id: string) => p.row(id).querySelector('[data-act="runs"]') as unknown as { click(): void; getAttribute(name: string): string | null };
  const lines = (id: string) => [...p.row(id).querySelectorAll(".tk-runs > li")].map((one) => [one.querySelector(".tk-mark")?.getAttribute("data-step") ?? null, one.textContent]);
  expect(p.row("weekday").querySelector(".tk-runs")).toBeNull();
  expect(name("weekday").getAttribute("aria-expanded")).toBe("false");
  name("weekday").click();
  await settle();
  expect(name("weekday").getAttribute("aria-expanded")).toBe("true");
  expect(p.row("weekday").querySelector(".tk-runs")?.getAttribute("aria-label")).toBe("运行记录");
  expect(lines("weekday")).toEqual([
    ["now", "09:58 正在运行"], ["done", "09:00 已完成"], ["done", "08:30 已完成"], ["todo", "昨天 09:05 已恢复"], ["todo", "昨天 09:00 已暂停"], [null, "显示更多"],
  ]);
  expect(p.row("weekday").querySelector('[data-run="3"] .tk-mark')?.childNodes).toHaveLength(0);
  (p.row("weekday").querySelector('[data-act="more"]') as unknown as { click(): void }).click();
  await settle();
  expect(lines("weekday").map((one) => one[1])).toEqual(["09:58 正在运行", "09:00 已完成", "08:30 已完成", "昨天 09:05 已恢复", "昨天 09:00 已暂停", "昨天 08:30 失败", "12月1日 周二 08:30 已完成"]);
  expect(p.document.activeElement).toBe(p.row("weekday").querySelector('[data-run="5"]'));
  // A change of the card keeps the runs open and draws the new one.
  await p.change(card("weekday", { name: "价格检查", runs: [...runs.slice(0, 6), { status: "success", at: at(3, 9, 58) }] }));
  expect(lines("weekday")[0]).toEqual(["done", "09:58 已完成"]);
  name("weekday").click();
  await settle();
  expect(p.row("weekday").querySelector(".tk-runs")).toBeNull();
  expect(p.document.activeElement).toBe(name("weekday"));
  name("weekday").click();
  await settle();
  expect(lines("weekday")).toHaveLength(6);
  name("none").click();
  await settle();
  expect(lines("none")).toEqual([[null, "暂无运行记录"]]);
  expect(p.called).toEqual([]);
});

it("the runs in English", async () => {
  const p = page([card("weekday", { name: "Price check", runs: [{ status: "paused", at: at(2, 9) }, { status: "error", at: at(3, 8, 30) }] }), card("none", { name: "Reviews" })], "en");
  await settle();
  for (const id of ["weekday", "none"]) (p.row(id).querySelector('[data-act="runs"]') as unknown as { click(): void }).click();
  await settle();
  expect([...p.document.querySelectorAll(".tk-runs > li")].map((one) => one.textContent)).toEqual(["Failed · 08:30", "Paused · Yesterday, 09:00", "No runs yet"]);
  expect(p.row("weekday").querySelector(".tk-runs")?.getAttribute("aria-label")).toBe("Runs");
  expect(p.row("weekday").querySelector('[data-act="delete"]')?.getAttribute("aria-label")).toBe("Delete “Price check”");
});

it("× asks the sheet's question first, 取消 and Escape keep the task; 删除 sends /cron delete with its id, the row goes, and the keyboard goes on", async () => {
  const p = page([card("one", { name: "价格检查", next: at(3, 11) }), card("two", { name: "评论", next: at(3, 12) })]);
  await settle();
  const press = (id: string, act: string) => (p.row(id).querySelector(`[data-act="${act}"]`) as unknown as { click(): void }).click();
  press("one", "delete");
  await settle();
  const ask = p.row("one").querySelector(".hc-ask")!;
  expect(ask.getAttribute("role")).toBe("group");
  expect(ask.querySelector("p")?.textContent).toBe("删除“价格检查”？其运行记录会一并删除。此操作无法撤销。");
  expect([...ask.querySelectorAll("button")].map((one) => one.textContent)).toEqual(["取消", "删除"]);
  expect(p.document.activeElement).toBe(ask.querySelector('[data-act="keep"]'));
  press("one", "keep");
  await settle();
  expect(p.row("one").querySelector(".hc-ask")).toBeNull();
  expect(p.document.activeElement).toBe(p.row("one").querySelector('[data-act="delete"]'));
  press("one", "delete");
  await settle();
  p.row("one").querySelector(".hc-ask")!.dispatchEvent(new p.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  await settle();
  expect(p.row("one").querySelector(".hc-ask")).toBeNull();
  expect(p.document.activeElement).toBe(p.row("one").querySelector('[data-act="delete"]'));
  expect(p.called).toEqual([]);
  const out = held(p);
  press("one", "delete");
  await settle();
  press("one", "delete-yes");
  await settle();
  expect(p.called).toEqual(["cron delete one"]);
  // While pi has the call, the row stays, its × under the keyboard, and nothing is said.
  expect(p.row("one").querySelector(".hc-ask")).toBeNull();
  expect(p.document.activeElement).toBe(p.row("one").querySelector('[data-act="delete"]'));
  press("one", "delete");
  await settle();
  expect(p.row("one").querySelector(".hc-ask")).toBeNull();
  expect(await p.said()).toBe("");
  out[0]!.resolve("handled");
  await settle();
  expect(p.document.getElementById("schedule-one.md")).toBeNull();
  expect(p.document.activeElement).toBe(p.row("two").querySelector('[data-act="delete"]'));
  expect(await p.said()).toBe("已删除定时任务");
  // Answered, the row stays away while the package has not yet removed its card, and the keyboard stays where it went.
  await p.hear("files");
  expect(p.document.getElementById("schedule-one.md")).toBeNull();
  expect(p.document.activeElement).toBe(p.row("two").querySelector('[data-act="delete"]'));
  p.store.delete("schedule-one.md");
  await p.hear("files");
  expect(p.document.querySelectorAll(".tk-row")).toHaveLength(1);
  p.answer.next = () => Promise.resolve("handled");
  press("two", "delete");
  await settle();
  press("two", "delete-yes");
  await settle();
  expect(p.called).toEqual(["cron delete one", "cron delete two"]);
  expect(p.document.activeElement).toBe(p.document.querySelector(".board-empty"));
  expect(p.written).toEqual([]);
});

it("a delete pi refuses keeps the row as its card stands and says main's line alone, never 已删除", async () => {
  const p = page([card("one", { name: "价格检查" })]);
  await settle();
  const heard: string[] = [];
  new p.window.MutationObserver(() => { const now = p.document.getElementById("said")!.textContent; if (now !== "") heard.push(now); })
    .observe(p.document.getElementById("said")!, { childList: true, characterData: true, subtree: true });
  p.answer.next = () => Promise.reject(new Error("command_error: Task not found: one"));
  (p.row("one").querySelector('[data-act="delete"]') as unknown as { click(): void }).click();
  await settle();
  (p.row("one").querySelector('[data-act="delete-yes"]') as unknown as { click(): void }).click();
  await settle();
  expect(p.called).toEqual(["cron delete one"]);
  expect(p.row("one").querySelector(".tk-name")?.textContent).toBe("价格检查");
  expect(p.row("one").querySelector(".hc-ask")).toBeNull();
  expect(bad(p, "one")).toEqual(["没有成功，请重试。", "alert"]);
  expect(heard).toEqual([]);
  expect(p.document.activeElement).toBe(p.row("one").querySelector('[data-act="delete"]'));
});

it("a task that is off has no ▶, its × and its runs still there", async () => {
  const { next: _next, ...off } = card("off", { name: "月报", enabled: false, runs: [{ status: "paused", at: at(3, 9) }] });
  const p = page([off]);
  await settle();
  expect(p.key("off", "run")).toBeNull();
  expect(p.row("off").querySelector(".tk-slot")).not.toBeNull();
  expect([...p.row("off").querySelectorAll(".tk-keys [data-act]")].map((one) => one.getAttribute("data-act"))).toEqual(["switch", "delete"]);
});

const PEOPLE = [{ person: "acct-li", name: "李娜", letter: "李" }, { person: "acct-wang", name: "Wang Wei", letter: "W" }];
const ORG = { person: "acct-wang", people: PEOPLE, organization: { letter: "A" } };

it("on one's own board, in an organisation, the move key stands before ▶: the organisation's letter; answered, the row leaves and the keyboard goes on", async () => {
  const p = page([card("one", { name: "价格检查", next: at(3, 11) }), card("two", { name: "评论", next: at(3, 12) })], "zh", {}, true, { ...ORG, board: "own" });
  await settle();
  const keys = (id: string) => [...p.row(id).querySelectorAll(".tk-keys [data-act]")].map((one) => one.getAttribute("data-act"));
  expect(keys("one")).toEqual(["move", "run", "switch", "delete"]);
  const move = p.row("one").querySelector('[data-act="move"]')!;
  expect([move.getAttribute("title"), move.getAttribute("aria-label"), move.querySelector(".tk-org")?.textContent]).toEqual(["移到组织看板", "移到组织看板“价格检查”", "A"]);
  expect(p.row("one").querySelector(".tk-person")).toBeNull();
  const out = held(p);
  (move as unknown as { focus(): void; click(): void }).focus();
  (move as unknown as { click(): void }).click();
  await settle();
  expect(p.called).toEqual(["cx-schedule move one"]);
  expect(p.row("one")).not.toBeNull();
  expect(await p.said()).toBe("");
  out[0]!.resolve("handled");
  await settle();
  expect(p.document.getElementById("schedule-one.md")).toBeNull();
  expect(await p.said()).toBe("已移到组织看板");
  expect(p.document.activeElement).toBe(p.row("two").querySelector('[data-act="move"]'));
  // Refused, the row stays and main's line alone is said.
  p.answer.next = () => Promise.reject(new Error("command_error: Not a member of an organisation."));
  (p.row("two").querySelector('[data-act="move"]') as unknown as { click(): void }).click();
  await settle();
  expect(p.row("two")).not.toBeNull();
  expect(bad(p, "two")).toEqual(["没有成功，请重试。", "alert"]);
});

it("no move key where the board is the organisation's, where it says no organisation, or where it does not say which board it is", async () => {
  for (const context of [{ ...ORG, board: "organization" }, { person: "acct-wang", people: [PEOPLE[1]], board: "own" }, { person: "acct-wang", people: PEOPLE, organization: { letter: "A" } }]) {
    const p = page([card("one")], "zh", {}, true, context);
    await settle();
    expect(p.row("one").querySelector('[data-act="move"]')).toBeNull();
  }
});

it("on the organisation's board a row carries its maker's letter, and ▶, the switch and × act on the maker's task: the presses name its owner", async () => {
  const p = page([card("li", { name: "Buy Box 检查", owner: "acct-li" }), card("wang", { name: "评论", owner: "acct-wang", next: at(5, 9) }), card("gone", { name: "旧任务", owner: "acct-left", next: at(6, 9) })],
    "zh", {}, true, { ...ORG, board: "organization" });
  await settle();
  const mark = (id: string) => p.row(id).querySelector(".tk-person");
  expect([mark("li")?.textContent, mark("li")?.getAttribute("title"), mark("li")?.getAttribute("aria-label")]).toEqual(["李", "由李娜创建", "由李娜创建"]);
  expect([mark("wang")?.textContent, mark("wang")?.getAttribute("title")]).toEqual(["W", "由 Wang Wei 创建"]);
  // A maker the board does not name has no mark; the row is still the task's.
  expect(mark("gone")).toBeNull();
  expect([...p.row("li").querySelectorAll(".tk-keys > *")].map((one) => one.getAttribute("data-act") ?? one.className)).toEqual(["tk-person", "run", "switch", "delete"]);
  p.key("li", "run")!.click();
  await settle();
  // The run's card, once the owner's mirror writes it, lets the row take its next press.
  await p.change(card("li", { name: "Buy Box 检查", owner: "acct-li", last: { status: "success", at: at(3, 10) } }));
  p.key("li", "switch")!.click();
  await settle();
  (p.row("wang").querySelector('[data-act="delete"]') as unknown as { click(): void }).click();
  await settle();
  (p.row("wang").querySelector('[data-act="delete-yes"]') as unknown as { click(): void }).click();
  await settle();
  expect(p.called).toEqual(['cron run li {"person":"acct-li"}', 'cron disable li {"person":"acct-li"}', 'cron delete wang {"person":"acct-wang"}']);
  expect(p.synced).toEqual([]);
});

it("on the organisation's board a task whose maker the board no longer names is drawn off, with no ▶ and no switch, its × kept; invited back, as its card says", async () => {
  const p = page([card("li", { name: "Buy Box 检查", owner: "acct-li", next: at(4, 9) }), card("left", { name: "旧任务", owner: "acct-left", next: at(3, 11) })],
    "zh", {}, true, { ...ORG, board: "organization" });
  await settle();
  const keys = (id: string) => [...p.row(id).querySelectorAll(".tk-keys > *")].map((one) => one.getAttribute("data-act") ?? one.className);
  expect(rows(p.document).map((one) => [one[0], one[1], one[4], one[5]])).toEqual([["Buy Box 检查", "waiting", true, "true"], ["旧任务", "off", false, undefined]]);
  expect(keys("left")).toEqual(["tk-slot", "delete"]);
  expect(p.row("left").querySelector(".tk-end")).toBeNull();
  expect(keys("li")).toEqual(["tk-person", "run", "switch", "delete"]);
  (p.row("left").querySelector('[data-act="delete"]') as unknown as { click(): void }).click();
  await settle();
  // The maker's pi is stopped: the words say nothing of past runs.
  expect(p.row("left").querySelector(".hc-ask > p")?.textContent).toBe("删除“旧任务”？此操作无法撤销。");
  (p.row("left").querySelector('[data-act="delete-yes"]') as unknown as { click(): void }).click();
  await settle();
  expect(p.called).toEqual(['cron delete left {"person":"acct-left"}']);
  // Invited back, the maker is named again and the row is drawn as its card says.
  const back = page([card("left", { name: "旧任务", owner: "acct-left", next: at(3, 11) })], "zh", {}, true, { ...ORG, board: "organization" });
  await settle();
  expect(back.row("left").querySelector('[data-act="switch"]')).toBeNull();
  back.cxBoard["context"] = { locale: "zh", ...ORG, people: [...PEOPLE, { person: "acct-left", name: "Zhao", letter: "Z" }], board: "organization" };
  await back.hear("context");
  expect(rows(back.document).map((one) => [one[1], one[4], one[5]])).toEqual([["waiting", true, "true"]]);
});

it("before the board names its members, and on one's own board, a task is drawn as its card says", async () => {
  const before = page([card("left", { name: "旧任务", owner: "acct-left" })], "zh", {}, true, { organization: { letter: "A" }, people: [], board: "organization" });
  await settle();
  expect(rows(before.document).map((one) => [one[1], one[4], one[5]])).toEqual([["waiting", true, "true"]]);
  const own = page([card("mine", { name: "评论" })], "zh", {}, true, { person: "acct-me", people: [{ person: "acct-me", letter: "M" }], board: "own" });
  await settle();
  expect(rows(own.document).map((one) => [one[1], one[4], one[5]])).toEqual([["waiting", true, "true"]]);
});

it("the maker's mark in English; a card with an owner is drawn on the organisation's board alone: on one's own, or where the board does not say which it is, its row is left out", async () => {
  const en = page([card("li", { name: "Buy Box check", owner: "acct-li" })], "en", {}, true, { ...ORG, board: "organization" });
  await settle();
  expect(en.row("li").querySelector(".tk-person")?.getAttribute("title")).toBe("Created by 李娜");
  for (const context of [{ ...ORG, board: "own" }, {}, { person: "acct-wang", people: PEOPLE, organization: { letter: "A" } }]) {
    const p = page([card("li", { owner: "acct-li" }), card("mine", { name: "评论" })], "zh", {}, true, context);
    await settle();
    expect(p.document.getElementById("schedule-li.md")).toBeNull();
    expect(rows(p.document).map((one) => one[0])).toEqual(["评论"]);
    p.key("mine", "run")!.click();
    await settle();
    expect(p.called).toEqual(["cron run mine"]);
  }
});

it("answered, a press draws the row as its card now stands, with no word from the board that its files changed", async () => {
  const p = page([card("one", { name: "每分钟回复 OK", schedule: { type: "interval", expr: "1m" }, next: at(3, 10, 1) })]);
  await settle();
  const out = held(p);
  p.key("one", "switch")!.click();
  await settle();
  expect(p.key("one", "switch")!.getAttribute("aria-checked")).toBe("false");
  // The package writes the card off while pi's answer is on its way; the board says nothing of it, as when cx is not at work.
  const { next: _next, ...off } = card("one", { name: "每分钟回复 OK", schedule: { type: "interval", expr: "1m" }, enabled: false });
  p.store.set(off.file, { text: cardText(off), modified: 2000 });
  out[0]!.resolve("handled");
  await settle();
  expect(p.key("one", "switch")!.getAttribute("aria-checked")).toBe("false");
  expect(p.key("one", "run")).toBeNull();
  expect(p.row("one").querySelector(".tk-end")).toBeNull();
});

it("answered, a switched-off row is never drawn on while the read after the answer is out; a press then is drawn as asked and sent at once", async () => {
  const on = card("one", { name: "每分钟回复 OK", schedule: { type: "interval", expr: "1m" }, next: at(3, 10, 1) });
  const p = page([on]);
  await settle();
  const out = held(p);
  p.key("one", "switch")!.click();
  await settle();
  // The package has written the card off before pi answers; the read the answer asks for is held open.
  const { next: _next, ...off } = { ...on, enabled: false };
  p.store.set(off.file, { text: cardText(off), modified: 2000 });
  const list = p.cxBoard["list"] as () => Promise<unknown>;
  let release!: () => void;
  p.cxBoard["list"] = () => new Promise((done) => { release = () => done(list()); });
  out[0]!.resolve("handled");
  for (let n = 0; n < 5; n++) {
    await settle();
    expect(p.key("one", "switch")!.getAttribute("aria-checked")).toBe("false");
    expect(p.key("one", "run")).toBeNull();
    expect(p.row("one").querySelector(".tk-end")).toBeNull();
  }
  p.answer.next = () => Promise.resolve("handled");
  p.key("one", "switch")!.click();
  await settle();
  expect([p.called, p.key("one", "switch")!.getAttribute("aria-checked")]).toEqual([["cron disable one", "cron enable one"], "true"]);
  release();
  await settle();
  expect(p.called).toEqual(["cron disable one", "cron enable one"]);
});

it("the card written after the answer's read: the row is drawn as that read finds it, and as the card stands when the board says it changed", async () => {
  const on = card("one", { name: "每分钟回复 OK", schedule: { type: "interval", expr: "1m" }, next: at(3, 10, 1) });
  const p = page([on]);
  await settle();
  p.key("one", "switch")!.click();
  await settle();
  expect([p.synced, p.key("one", "switch")!.getAttribute("aria-checked")]).toEqual([[], "true"]);
  const { next: _next, ...off } = { ...on, enabled: false };
  await p.change(off);
  expect(p.key("one", "switch")!.getAttribute("aria-checked")).toBe("false");
  expect(p.key("one", "run")).toBeNull();
  p.key("one", "switch")!.click();
  await settle();
  expect(p.called).toEqual(["cron disable one", "cron enable one"]);
});

it("a word from the board for another card while a press is out: the pressed row is never drawn on", async () => {
  const on = card("one", { name: "每分钟回复 OK", schedule: { type: "interval", expr: "1m" }, next: at(3, 10, 1) });
  const p = page([on, card("two", { name: "评论" })]);
  await settle();
  const out = held(p);
  p.key("one", "switch")!.click();
  await settle();
  await p.change(card("two", { name: "评论", last: { status: "success", at: at(3, 10) } }));
  expect(p.key("one", "switch")!.getAttribute("aria-checked")).toBe("false");
  expect(p.key("one", "run")).toBeNull();
  expect(p.row("one").querySelector(".tk-end")).toBeNull();
  const { next: _next, ...off } = { ...on, enabled: false };
  p.store.set(off.file, { text: cardText(off), modified: 2000 });
  out[0]!.resolve("handled");
  await settle();
  expect(p.key("one", "switch")!.getAttribute("aria-checked")).toBe("false");
  expect(p.key("one", "run")).toBeNull();
});

it("a pressed row whose card the read after the answer cannot read is not drawn from the card before the press: it is left out until a read finds it", async () => {
  const on = card("one", { name: "每分钟回复 OK", schedule: { type: "interval", expr: "1m" }, next: at(3, 10, 1) });
  const p = page([on, card("two", { name: "评论" })]);
  await settle();
  const read = p.cxBoard["read"] as (file: string) => Promise<string>;
  p.cxBoard["read"] = (file: string) => (file === on.file ? Promise.reject(new Error("unreadable")) : read(file));
  p.key("one", "switch")!.click();
  await settle();
  expect(p.document.getElementById(on.file)).toBeNull();
  expect(p.row("two")).not.toBeNull();
  p.cxBoard["read"] = read;
  const { next: _next, ...off } = { ...on, enabled: false };
  await p.change(off);
  expect(p.key("one", "switch")!.getAttribute("aria-checked")).toBe("false");
});

it("a list of the tab that cannot be read keeps the rows as drawn, an answered press still over its card, until a read finds the tab", async () => {
  const on = card("one", { name: "每分钟回复 OK", schedule: { type: "interval", expr: "1m" }, next: at(3, 10, 1) });
  const p = page([on]);
  await settle();
  const list = p.cxBoard["list"] as () => Promise<unknown>;
  p.cxBoard["list"] = () => Promise.reject(new Error("box_not_running"));
  p.key("one", "switch")!.click();
  await settle();
  expect(p.called).toEqual(["cron disable one"]);
  expect(p.document.querySelector(".board-empty")).toBeNull();
  expect([p.key("one", "switch")!.getAttribute("aria-checked"), p.key("one", "run")]).toEqual(["false", null]);
  await p.hear("files");
  expect(p.document.querySelector(".board-empty")).toBeNull();
  expect(p.key("one", "switch")!.getAttribute("aria-checked")).toBe("false");
  p.cxBoard["list"] = list;
  const { next: _next, ...off } = { ...on, enabled: false };
  await p.change(off);
  expect(p.key("one", "switch")!.getAttribute("aria-checked")).toBe("false");
  p.key("one", "switch")!.click();
  await settle();
  expect(p.called).toEqual(["cron disable one", "cron enable one"]);
});

it("a press the scheduler answers without changing the card is released all the same: the row as the read finds it, its keys live", async () => {
  const p = page([card("one", { name: "价格检查" })]);
  await settle();
  p.key("one", "run")!.click();
  await settle();
  expect(p.synced).toEqual([]);
  expect(p.row("one").getAttribute("data-state")).toBe("waiting");
  p.key("one", "switch")!.click();
  await settle();
  p.key("one", "run")!.click();
  await settle();
  expect(p.called).toEqual(["cron run one", "cron disable one", "cron run one"]);
});

it("a maker with no display name is named by the mark's letter, in both languages: never undefined, never empty", async () => {
  for (const [locale, said] of [["zh", "由 S 创建"], ["en", "Created by S"]] as const) {
    const p = page([card("s", { name: "价格检查", owner: "acct-s" }), card("blank", { name: "评论", owner: "acct-blank" })], locale, {}, true,
      { ...ORG, people: [...PEOPLE, { person: "acct-s", letter: "S" }, { person: "acct-blank", name: " ", letter: "B" }], board: "organization" });
    await settle();
    const mark = p.row("s").querySelector(".tk-person")!;
    expect([mark.textContent, mark.getAttribute("title"), mark.getAttribute("aria-label")]).toEqual(["S", said, said]);
    const blank = p.row("blank").querySelector(".tk-person")!;
    expect(blank.getAttribute("aria-label")).toBe(locale === "zh" ? "由 B 创建" : "Created by B");
  }
});

it("a record with no helper, or a plain task, is drawn as before: no 排队中", async () => {
  const p = page([card("plain", { name: "价格检查", last: { status: "running", at: at(3, 9, 50) } }), card("named", { name: "守护", runner: "buy-box", runs: [{ status: "running", at: at(3, 9, 50) }] })]);
  await settle();
  expect([p.row("plain").getAttribute("data-state"), p.row("named").getAttribute("data-state")]).toEqual(["running", "running"]);
  expect(p.document.querySelector('[data-step="queued"]')).toBeNull();
});

it("under reduced motion the ring stands", () => {
  const html = readFileSync(join(ROOT, "page", "tasks.html"), "utf8");
  expect(html).toContain("@media (prefers-reduced-motion: reduce) { .hc-spin { animation: none; } }");
});

// ---- The background commands, read from the cards @comchatx/cx-background writes in the tab ----

/** A card of cx-background's, its facts one a line as JSON, as that package writes it. */
const command = (pid: number, job: string, start: string, facts: Record<string, unknown> = {}): [string, string] => {
  const file = `command-${pid}-${job}-${Date.parse(start)}.md`;
  const all = { kind: "command", log: `/tmp/${job}.log`, pid, job, command: `python3 ${job}.py`, start, status: "running", ...facts };
  return [file, `---\n${Object.entries(all).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join("\n")}\n---\n`];
};
const commandRows = (document: Window["document"]) => [...document.querySelectorAll('.tk-row[data-kind="command"]')].map((one) => [
  one.querySelector(".tk-command")?.textContent, one.getAttribute("data-state"),
  [...one.querySelectorAll(".tk-fact > span[dir], .tk-age")].map((part) => part.textContent),
  [...one.querySelectorAll(".tk-mark")].map((mark) => mark.getAttribute("data-step")),
  [...one.querySelectorAll(".tk-keys [data-act]")].map((key) => key.getAttribute("data-act")),
]);

it("draws the commands under the scheduled tasks as the sheet signs them: running first, then the newest start; each its mark, start and how long", async () => {
  const p = page([card("weekday", { name: "价格检查" })], "zh", Object.fromEntries([
    command(7, "bg1", at(3, 9, 48)),
    command(7, "bg2", at(3, 9, 0), { status: "exited", exit: 0, end: at(3, 9, 6) }),
    command(7, "bg3", at(3, 8, 0), { status: "exited", exit: 2, end: at(3, 8, 3) }),
    command(7, "bg4", at(3, 7, 0), { status: "killed", end: at(3, 7, 12) }),
    command(6, "bg1", at(2, 18, 31), { status: "cut", cause: "quit", told: true }),
    command(5, "bg9", at(3, 9, 30), { status: "failed", end: at(3, 9, 31) }),
  ]));
  await settle();
  const heads = [...p.document.querySelectorAll(".tk-head")].map((one) => one.textContent);
  expect(heads).toEqual(["定时任务1", "后台命令6"]);
  expect(p.document.querySelectorAll(".tk-head > svg")).toHaveLength(2);
  expect(commandRows(p.document)).toEqual([
    ["python3 bg1.py", "running", ["09:48", "12 分钟"], ["now"], ["stop"]],
    ["python3 bg9.py", "failed", ["09:30", "1 分钟"], ["failed"], ["remove"]],
    ["python3 bg2.py", "done", ["09:00", "6 分钟"], ["done"], ["remove"]],
    ["python3 bg3.py", "failed", ["08:00", "3 分钟"], ["failed"], ["remove"]],
    ["python3 bg4.py", "stopped", ["07:00", "12 分钟"], ["stopped"], ["remove"]],
    // Cut with cx's computer: no end, so no span.
    ["python3 bg1.py", "stopped", ["昨天 18:31"], ["stopped"], ["remove"]],
  ]);
  const running = p.document.getElementById(command(7, "bg1", at(3, 9, 48))[0])!;
  expect(running.querySelector(".tk-command")?.getAttribute("title")).toBe("python3 bg1.py");
  expect(running.querySelector(".tk-age")?.getAttribute("data-since")).toBe(String(Date.parse(at(3, 9, 48))));
  expect(running.querySelector(".tk-age")?.getAttribute("aria-label")).toBe("已运行 12 分钟");
  expect(running.querySelector('[data-act="stop"]')?.getAttribute("aria-label")).toBe("停止“python3 bg1.py”");
  expect(running.querySelector('[data-act="stop"]')?.getAttribute("title")).toBe("停止");
  expect(p.document.getElementById(command(7, "bg2", at(3, 9, 0))[0])!.querySelector('[data-act="remove"]')?.getAttribute("aria-label")).toBe("移除“python3 bg2.py”");
});

it("in English, the heading and the keys' words are the sheet's", async () => {
  const p = page([], "en", Object.fromEntries([command(7, "bg1", at(3, 9, 48)), command(7, "bg2", at(3, 9, 0), { status: "exited", exit: 0, end: at(3, 9, 6) })]));
  await settle();
  expect([...p.document.querySelectorAll(".tk-head")].map((one) => one.textContent)).toEqual(["Background commands2"]);
  expect(commandRows(p.document).map((one) => one[2])).toEqual([["09:48", "12 min"], ["09:00", "6 min"]]);
  expect(p.document.querySelector('[data-act="stop"]')?.getAttribute("aria-label")).toBe("Stop “python3 bg1.py”");
  expect(p.document.querySelector('[data-act="remove"]')?.getAttribute("title")).toBe("Remove");
});

it("no commands list and no heading for it without a command card; a file it cannot read, or not named as cx-background names its cards, draws no row", async () => {
  const p = page([card("weekday", { name: "价格检查" })], "zh", {
    "command-7-bg1.md": command(7, "bg1", at(3, 9))[1],
    [command(7, "bg2", at(3, 9))[0]]: "not a card\n",
    [command(7, "bg3", at(3, 9))[0]]: command(7, "bg3", at(3, 9), { status: "lost" })[1],
  });
  await settle();
  expect([...p.document.querySelectorAll(".tk-head")].map((one) => one.textContent)).toEqual(["定时任务1"]);
  expect(p.document.querySelectorAll('[data-kind="command"]')).toHaveLength(0);
});

it("■ asks the signed question first; 取消 and Escape keep it running; 停止 calls pi-background's own /bg kill, the ring stands until the card ends, then ⊖, × and 已停止", async () => {
  const [file, text] = command(7, "bg3", at(3, 9, 48));
  const p = page([], "zh", { [file]: text });
  await settle();
  const press = (act: string) => (p.document.getElementById(file)!.querySelector(`[data-act="${act}"]`) as unknown as { click(): void }).click();
  press("stop");
  await settle();
  const ask = p.document.getElementById(file)!.querySelector(".hc-ask")!;
  expect(ask.querySelector("p")?.textContent).toBe("停止“python3 bg3.py”？停止后无法继续。");
  expect([...ask.querySelectorAll("button")].map((one) => one.textContent)).toEqual(["取消", "停止"]);
  expect(p.document.activeElement).toBe(ask.querySelector('[data-act="keep"]'));
  press("keep");
  await settle();
  expect(p.document.activeElement).toBe(p.document.getElementById(file)!.querySelector('[data-act="stop"]'));
  press("stop");
  await settle();
  p.document.getElementById(file)!.querySelector(".hc-ask")!.dispatchEvent(new p.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  await settle();
  expect(p.document.getElementById(file)!.querySelector(".hc-ask")).toBeNull();
  expect(p.called).toEqual([]);
  const out = held(p);
  press("stop");
  await settle();
  press("stop-yes");
  await settle();
  expect(p.called).toEqual(["bg kill bg3"]);
  expect(p.synced).toEqual([]);
  // While the kill is out the row is as its card says, running: the ring in ■'s place, no ×, nothing said.
  const ringed = () => p.document.getElementById(file)!.querySelector('[data-act="stop"] .hc-spin') !== null;
  expect(commandRows(p.document)).toEqual([["python3 bg3.py", "running", ["09:48", "12 分钟"], ["now"], ["stop"]]]);
  expect(ringed()).toBe(true);
  expect(p.document.activeElement).toBe(p.document.getElementById(file)!.querySelector('[data-act="stop"]'));
  expect(await p.said()).toBe("");
  out[0]!.resolve("handled");
  await settle();
  // Handled, and cx-background has not yet written the end: still running, the ring standing.
  expect(commandRows(p.document)[0]![1]).toBe("running");
  expect(ringed()).toBe(true);
  await p.hear("files");
  expect(commandRows(p.document)[0]![1]).toBe("running");
  expect(await p.said()).toBe("");
  // The card ends: ⊖, × under the keyboard, and the page says so.
  p.store.set(file, { text: command(7, "bg3", at(3, 9, 48), { status: "killed", end: at(3, 9, 59) })[1], modified: 2 });
  await p.hear("files");
  expect(commandRows(p.document)).toEqual([["python3 bg3.py", "stopped", ["09:48", "11 分钟"], ["stopped"], ["remove"]]]);
  expect(p.document.activeElement).toBe(p.document.getElementById(file)!.querySelector('[data-act="remove"]'));
  expect(await p.said()).toBe("已停止");
});

it("a handled ■ whose card still says running is not stopped: no 已停止, no ×; after 10 s ■ returns and the page says main's line", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(new Date(2026, 11, 3, 10, 0));
  const tick = async (ms = 0) => { for (let n = 0; n < 20; n++) await vi.advanceTimersByTimeAsync(n === 0 ? ms : 0); };
  const [file, text] = command(7, "bg3", at(3, 9, 48));
  const p = page([], "zh", { [file]: text });
  await tick();
  const press = (act: string) => (p.document.getElementById(file)!.querySelector(`[data-act="${act}"]`) as unknown as { click(): void }).click();
  const said = () => p.document.getElementById("said")!.textContent;
  // pi-background answers a kill for a job it no longer has with a warning: the platform hands that back as handled.
  press("stop");
  await tick();
  press("stop-yes");
  await tick(100);
  expect(p.called).toEqual(["bg kill bg3"]);
  // The board says the files changed, and the card still says running. (`hear` waits on real timers, which this case fakes.)
  void p.hear("files");
  await tick(9_000);
  expect(commandRows(p.document)).toEqual([["python3 bg3.py", "running", ["09:48", "12 分钟"], ["now"], ["stop"]]]);
  expect(p.document.getElementById(file)!.querySelector('[data-act="stop"] .hc-spin')).not.toBeNull();
  expect(p.document.querySelector('[data-act="remove"]')).toBeNull();
  expect(said()).not.toBe("已停止");
  await tick(1_100);
  expect(commandRows(p.document)).toEqual([["python3 bg3.py", "running", ["09:48", "12 分钟"], ["now"], ["stop"]]]);
  expect(p.document.getElementById(file)!.querySelector('[data-act="stop"] .hc-spin')).toBeNull();
  expect(p.document.activeElement).toBe(p.document.getElementById(file)!.querySelector('[data-act="stop"]'));
  expect(said()).toBe("没有成功，请重试。");
});

it("a handled × whose file is still listed keeps the row with the ring; it goes when a read no longer finds the file", async () => {
  const [one, oneText] = command(7, "bg2", at(3, 9, 0), { status: "exited", exit: 0, end: at(3, 9, 6) });
  const p = page([], "zh", { [one]: oneText });
  await settle();
  (p.document.getElementById(one)!.querySelector('[data-act="remove"]') as unknown as { click(): void }).click();
  await settle();
  expect(p.called).toEqual([`cx-background remove 7-bg2-${Date.parse(at(3, 9, 0))}`]);
  expect(p.document.getElementById(one)!.querySelector('[data-act="remove"] .hc-spin')).not.toBeNull();
  p.store.delete(one);
  await p.hear("files");
  expect(p.document.getElementById(one)).toBeNull();
});

it("a refused ■ leaves the command running, ■ back under the keyboard, and says main's line", async () => {
  const [file, text] = command(7, "bg3", at(3, 9, 48));
  const p = page([], "zh", { [file]: text });
  await settle();
  const press = (act: string) => (p.document.getElementById(file)!.querySelector(`[data-act="${act}"]`) as unknown as { click(): void }).click();
  p.answer.next = () => Promise.reject(new Error("command_error"));
  press("stop");
  await settle();
  press("stop-yes");
  await settle();
  expect(p.called).toEqual(["bg kill bg3"]);
  expect(commandRows(p.document)).toEqual([["python3 bg3.py", "running", ["09:48", "12 分钟"], ["now"], ["stop"]]]);
  expect(p.document.activeElement).toBe(p.document.getElementById(file)!.querySelector('[data-act="stop"]'));
  expect(await p.said()).toBe("没有成功，请重试。");
});

it("a confirmed 停止 answered unavailable says main's line once, then the keys go; the command runs on as its card says", async () => {
  const [file, text] = command(7, "bg3", at(3, 9, 48));
  const p = page([], "zh", { [file]: text });
  await settle();
  const press = (act: string) => (p.document.getElementById(file)!.querySelector(`[data-act="${act}"]`) as unknown as { click(): void }).click();
  p.answer.next = () => Promise.reject(new Error("unavailable"));
  press("stop");
  await settle();
  press("stop-yes");
  await settle();
  expect(p.called).toEqual(["bg kill bg3"]);
  expect(await p.said()).toBe("没有成功，请重试。");
  expect(commandRows(p.document)).toEqual([["python3 bg3.py", "running", ["09:48", "12 分钟"], ["now"], []]]);
  expect(p.document.querySelector(".tk-keys .hc-spin")).toBeNull();
});

it("× calls cx-background's own remove with the row's key; answered, the row goes and the keyboard goes on; refused, it stays and the page says so", async () => {
  const [one, oneText] = command(7, "bg2", at(3, 9, 0), { status: "exited", exit: 0, end: at(3, 9, 6) });
  const [two, twoText] = command(7, "bg1", at(3, 8, 0), { status: "exited", exit: 1, end: at(3, 8, 6) });
  const p = page([], "zh", { [one]: oneText, [two]: twoText });
  await settle();
  const press = (file: string, act: string) => (p.document.getElementById(file)!.querySelector(`[data-act="${act}"]`) as unknown as { click(): void }).click();
  p.answer.next = () => Promise.reject(new Error("command_error"));
  press(one, "remove");
  await settle();
  expect(p.called).toEqual([`cx-background remove 7-bg2-${Date.parse(at(3, 9, 0))}`]);
  expect(p.document.getElementById(one)).not.toBeNull();
  expect(await p.said()).toBe("没有成功，请重试。");
  p.answer.next = () => { p.store.delete(one); return Promise.resolve("handled"); };
  press(one, "remove");
  await settle();
  expect(p.document.getElementById(one)).toBeNull();
  expect(p.document.activeElement).toBe(p.document.getElementById(two)!.querySelector('[data-act="remove"]'));
  expect([...p.document.querySelectorAll(".tk-head")].map((head) => head.textContent)).toEqual(["后台命令1"]);
  p.answer.next = () => { p.store.delete(two); return Promise.resolve("handled"); };
  press(two, "remove");
  await settle();
  expect(p.document.activeElement).toBe(p.document.querySelector(".board-empty"));
  expect(p.synced).toEqual([]);
  expect(p.written).toEqual([]);
});

it("no ■ and no × on a board that cannot call a command", async () => {
  const p = page([], "zh", Object.fromEntries([command(7, "bg1", at(3, 9, 48)), command(7, "bg2", at(3, 9, 0), { status: "exited", exit: 0, end: at(3, 9, 6) })]), false);
  await settle();
  expect(commandRows(p.document).map((one) => one[4])).toEqual([[], []]);
});

it("a key whose command is out shows the page's ring and takes no second press: Delete, Move, and a command's × behind ■ and its own", async () => {
  const [file, text] = command(7, "bg3", at(3, 9, 48));
  const [ended, endedText] = command(7, "bg2", at(3, 9, 0), { status: "exited", exit: 0, end: at(3, 9, 6) });
  const p = page([card("one", { name: "价格检查", next: at(3, 11) }), card("two", { name: "评论", next: at(3, 12) })], "zh", { [file]: text, [ended]: endedText }, true, { ...ORG, board: "own" });
  await settle();
  const key = (id: string, act: string) => p.document.getElementById(id)!.querySelector(`[data-act="${act}"]`)!;
  const press = (id: string, act: string) => (key(id, act) as unknown as { click(): void }).click();
  const waiting = (id: string, act: string) => [key(id, act).querySelector(".hc-spin") !== null, key(id, act).getAttribute("aria-disabled")];
  const out = held(p);
  press("schedule-one.md", "delete");
  await settle();
  press("schedule-one.md", "delete-yes");
  await settle();
  expect(waiting("schedule-one.md", "delete")).toEqual([true, "true"]);
  expect(key("schedule-one.md", "delete").querySelector("svg")).toBeNull();
  press("schedule-one.md", "delete");
  await settle();
  expect(p.document.getElementById("schedule-one.md")!.querySelector(".hc-ask")).toBeNull();
  press("schedule-two.md", "move");
  await settle();
  expect(waiting("schedule-two.md", "move")).toEqual([true, "true"]);
  expect(key("schedule-two.md", "move").querySelector(".tk-org")).toBeNull();
  press("schedule-two.md", "move");
  await settle();
  expect(p.called).toEqual(["cron delete one", "cx-schedule move two"]);
  // Refused, the key returns.
  out[1]!.reject(new Error("command_error"));
  await settle();
  expect(waiting("schedule-two.md", "move")).toEqual([false, null]);
  expect(key("schedule-two.md", "move").querySelector(".tk-org")?.textContent).toBe("A");
  press(file, "stop");
  await settle();
  press(file, "stop-yes");
  await settle();
  expect(waiting(file, "stop")).toEqual([true, "true"]);
  expect(key(file, "stop").querySelector("svg")).toBeNull();
  press(file, "stop");
  await settle();
  expect(p.document.getElementById(file)!.querySelector(".hc-ask")).toBeNull();
  expect(p.document.getElementById(file)!.querySelector('[data-act="remove"]')).toBeNull();
  press(ended, "remove");
  await settle();
  expect(waiting(ended, "remove")).toEqual([true, "true"]);
  expect(p.called).toEqual(["cron delete one", "cx-schedule move two", "bg kill bg3", `cx-background remove 7-bg2-${Date.parse(at(3, 9, 0))}`]);
  out[2]!.resolve("handled");
  await settle();
  // Handled, the card still running: the ring stands.
  expect(waiting(file, "stop")).toEqual([true, "true"]);
  p.store.set(file, { text: command(7, "bg3", at(3, 9, 48), { status: "killed", end: at(3, 9, 59) })[1], modified: 2 });
  await p.hear("files");
  expect(waiting(file, "remove")).toEqual([false, null]);
  expect(commandRows(p.document).find((one) => one[0] === "python3 bg3.py")![1]).toBe("stopped");
});

it("the page names its language at first paint, before the board says anything more", async () => {
  const p = page([], "en");
  expect(p.document.documentElement.getAttribute("lang")).toBe("en");
  expect(p.document.title).toBe("Background tasks");
});

it("until the tab's first read answers it is drawn loading, with main's 正在加载, never the empty line; a word from the board before it changes nothing", async () => {
  let release: () => void = () => undefined;
  listing.held = new Promise<void>((done) => { release = done; });
  const p = page([]);
  await settle();
  const shape = p.document.querySelector(".tk-sk");
  expect(shape?.getAttribute("aria-busy")).toBe("true");
  expect(shape?.querySelector('.unseen[role="status"]')?.textContent).toBe("正在加载");
  expect(p.document.querySelector(".board-empty")).toBeNull();
  await p.hear("context");
  expect(p.document.querySelector(".tk-sk")).not.toBeNull();
  expect(p.document.querySelector(".board-empty")).toBeNull();
  release();
  await settle();
  expect(p.document.querySelector(".tk-sk")).toBeNull();
  expect(p.document.querySelector(".board-empty")?.textContent).toBe("后台任务会显示在这里。");
});

it("a switch or a delete refused late, with the board's reads failing after it, puts the row back as the last whole read had it", async () => {
  const p = page([card("hourly", { name: "评论", schedule: { type: "cron", expr: "15 * * * *" }, next: at(3, 10, 15) })]);
  await settle();
  const out = held(p);
  p.key("hourly", "switch")!.click();
  await settle();
  expect(p.key("hourly", "switch")!.getAttribute("aria-checked")).toBe("false");
  // The board stops answering: every list after this fails, and the command comes back refused.
  const unreadable = Promise.reject(new Error("board_unreadable"));
  unreadable.catch(() => {});
  listing.held = unreadable;
  out[0]!.reject(new Error("board_unreadable"));
  await settle();
  expect(bad(p, "hourly")).toEqual(["没有成功，请重试。", "alert"]);
  expect(p.key("hourly", "switch")!.getAttribute("aria-checked")).toBe("true");
  (p.row("hourly").querySelector('[data-act="delete"]') as unknown as { click(): void }).click();
  await settle();
  (p.row("hourly").querySelector('[data-act="delete-yes"]') as unknown as { click(): void } | null)?.click();
  await settle();
  out[1]?.reject(new Error("board_unreadable"));
  await settle();
  expect([p.row("hourly")?.querySelector(".hc-spin"), p.row("hourly")?.querySelector('[data-act="delete"]')?.getAttribute("aria-disabled") ?? null]).toEqual([null, null]);
});

/** A row's look a seller reads: the switch, whether ▶ and × turn, the move's ring, and whether the row stands. */
const look = (p: ReturnType<typeof page>, id: string) => {
  const row = p.document.getElementById(`schedule-${id}.md`);
  return row === null ? "gone" : [row.querySelector('[data-act="switch"]')?.getAttribute("aria-checked"), row.querySelectorAll(".hc-spin").length, row.querySelector('[data-act="delete"]')?.getAttribute("aria-disabled") ?? null].join(" ");
};
/** The press, through its question where it asks one. */
async function pressKey(p: ReturnType<typeof page>, id: string, press: "switch" | "delete" | "run" | "move"): Promise<void> {
  (p.row(id).querySelector(`[data-act="${press}"]`) as unknown as { click(): void }).click();
  await settle();
  if (press === "delete") { (p.row(id).querySelector('[data-act="delete-yes"]') as unknown as { click(): void }).click(); await settle(); }
}

for (const press of ["switch", "delete", "run", "move"] as const) {
  for (const when of ["at once", "late, the board's reads failing after it"] as const) {
    it(`a ${press} refused ${when} puts the row back as the last whole read had it, at once, and prints main's line under it`, async () => {
      const p = page([card("one", { name: "价格检查" })], "zh", {}, true, { ...ORG, board: "own" });
      await settle();
      const before = look(p, "one");
      const out = held(p);
      await pressKey(p, "one", press);
      if (when !== "at once") {
        const unreadable = Promise.reject(new Error("board_unreadable"));
        unreadable.catch(() => {});
        listing.held = unreadable;
      }
      out[0]!.reject(new Error(when === "at once" ? "command_error: Task not found: one" : "board_unreadable"));
      await settle();
      expect(look(p, "one")).toBe(before);
      expect(bad(p, "one")).toEqual(["没有成功，请重试。", "alert"]);
    });
  }
  it(`a ${press} never answered keeps the row as pressed, the press still out, through a read of the tab`, async () => {
    const p = page([card("one", { name: "价格检查" })], "zh", {}, true, { ...ORG, board: "own" });
    await settle();
    const before = look(p, "one");
    held(p);
    await pressKey(p, "one", press);
    const pressed = look(p, "one");
    await p.hear("files");
    expect(look(p, "one")).toBe(pressed);
    expect(press === "run" || pressed !== before).toBe(true);
  });
}

it("two presses on one row, the first refused: the second stays drawn over the row until it is answered", async () => {
  const p = page([card("one", { name: "价格检查" })]);
  await settle();
  const out = held(p);
  await pressKey(p, "one", "switch");
  await pressKey(p, "one", "switch");
  expect(p.called).toEqual(["cron disable one", "cron enable one"]);
  out[0]!.reject(new Error("board_unreadable"));
  await settle();
  expect(p.key("one", "switch")!.getAttribute("aria-checked")).toBe("true");
  out[1]!.resolve("handled");
  await settle();
  expect(p.key("one", "switch")!.getAttribute("aria-checked")).toBe("true");
});

it("prints the refused press's line under its row as an alert once: a draw after it keeps the line without the role, the next press and its card changed take it away", async () => {
  const p = page([card("one", { name: "Price check" }), card("two", { name: "Stock" })], "en");
  await settle();
  p.answer.next = () => Promise.reject(new Error("board_unreadable"));
  p.key("one", "switch")!.click();
  await settle();
  expect([bad(p, "one"), bad(p, "two")]).toEqual([["That did not go through. Try again.", "alert"], null]);
  // Drawn again for another row's press: the line stands, not said again.
  p.key("two", "run")!.click();
  await settle();
  expect([bad(p, "one"), bad(p, "two")]).toEqual([["That did not go through. Try again.", null], ["That did not go through. Try again.", "alert"]]);
  // The next press on the row takes its line away while it is out.
  const out = held(p);
  p.key("one", "switch")!.click();
  await settle();
  expect(bad(p, "one")).toBeNull();
  out[0]!.resolve("handled");
  await settle();
  // A read alone leaves the other's line to be read; its card changed takes it away.
  await p.hear("files");
  expect([bad(p, "one"), bad(p, "two")]).toEqual([null, ["That did not go through. Try again.", null]]);
  await p.change(card("two", { name: "Stock", enabled: false }));
  expect(bad(p, "two")).toBeNull();
});

/** The board's reads of one card failing while the rest are read, until the test lets them through. */
function unreadable(p: ReturnType<typeof page>, file: string) {
  const read = p.cxBoard["read"] as (file: string) => Promise<string>;
  p.cxBoard["read"] = async (one: string) => { if (one === file) throw new Error("board_unreadable"); return read(one); };
  return () => { p.cxBoard["read"] = read; };
}

for (const second of ["switch", "delete"] as const) {
  it(`off granted with its card not read, then a ${second} on that row refused: said at once, and its line drawn as an alert when a read brings the row back`, async () => {
    const price = card("price", { name: "Check the Buy Box price" });
    const p = page([price], "en");
    await settle();
    const out = held(p);
    await pressKey(p, "price", "switch");
    await pressKey(p, "price", second);
    expect(p.called).toEqual(["cron disable price", second === "switch" ? "cron enable price" : "cron delete price"]);
    p.store.set(price.file, { text: cardText({ ...price, enabled: false }), modified: p.store.get(price.file)!.modified + 1 });
    const back = unreadable(p, price.file);
    out[0]!.resolve("handled");
    await settle();
    expect(p.document.getElementById(price.file)).toBeNull();
    out[1]!.reject(new Error("command_error: refused"));
    await settle();
    expect([p.document.getElementById(price.file), await p.said()]).toEqual([null, "That did not go through. Try again."]);
    back();
    await p.hear("files");
    expect([p.key("price", "switch")!.getAttribute("aria-checked"), bad(p, "price")]).toEqual(["false", ["That did not go through. Try again.", "alert"]]);
    // Drawn, it stays through a read of the same card.
    await p.hear("files");
    expect(bad(p, "price")).toEqual(["That did not go through. Try again.", null]);
  });
}

it("a refused press's line stays through a read begun before the refusal, even one that finds the card changed by an earlier press", async () => {
  const one = card("one", { name: "Price check" });
  const p = page([one], "en");
  await settle();
  const out = held(p);
  await pressKey(p, "one", "switch");
  out[0]!.resolve("handled");
  await settle();
  // A read under way: the list held; meanwhile the card changes and a second press is refused.
  let release = (): void => {};
  listing.held = new Promise<void>((done) => { release = done; });
  p.store.set(one.file, { text: cardText({ ...one, enabled: false }), modified: p.store.get(one.file)!.modified + 1 });
  void p.hear("files");
  await settle();
  await pressKey(p, "one", "switch");
  out[1]!.reject(new Error("command_error: refused"));
  await settle();
  expect(bad(p, "one")).toEqual(["That did not go through. Try again.", "alert"]);
  release();
  listing.held = undefined;
  await settle();
  expect([p.key("one", "switch")!.getAttribute("aria-checked"), bad(p, "one")]).toEqual(["false", ["That did not go through. Try again.", null]]);
  await p.hear("files");
  expect(bad(p, "one")).toEqual(["That did not go through. Try again.", null]);
  await p.change({ ...one, enabled: true });
  expect(bad(p, "one")).toBeNull();
});

it("draws a helper's command among cx's with the helper's face before it, and ■ on it asks cx-background to stop it in the helper's pi, never cx's own job of the same id", async () => {
  const start = at(3, 9, 48);
  const own = command(7, "bg1", at(3, 9, 40)), helped = command(8, "bg1", start, { runner: "buy-box", who: { title: { zh: "购物车守护", en: "Buy Box guard" }, face: 4 } });
  const file = helped[0].replace(/\.md$/, "-helper.md");
  const p = page([], "zh", { [own[0]]: own[1], [file]: helped[1] });
  Object.assign(p.window, { CxCharacter: { MARK_W: 126, BODY_BOX: { x: 1, y: 2, w: 113, h: 77 }, mount: () => ({ element: p.document.createElementNS("http://www.w3.org/2000/svg", "svg") }) } });
  await settle();
  const row = () => p.document.getElementById(file)!;
  expect([...p.document.querySelectorAll('[data-kind="command"]')].map((one) => [one.id, one.querySelector(".tk-who")?.getAttribute("aria-label")])).toEqual([[file, "购物车守护"], [own[0], undefined]]);
  expect([row().querySelector(".tk-who")?.getAttribute("data-face"), row().querySelector(".tk-command")?.textContent]).toEqual(["cobalt-olive", "python3 bg1.py"]);
  (row().querySelector('[data-act="stop"]') as unknown as { click(): void }).click();
  await settle();
  (row().querySelector('[data-act="stop-yes"]') as unknown as { click(): void }).click();
  await settle();
  expect(p.called).toEqual([`cx-background stop 8-bg1-${Date.parse(start)}-helper`]);
  p.store.set(file, { text: command(8, "bg1", start, { runner: "buy-box", status: "killed", end: at(3, 9, 59) })[1], modified: 9 });
  await p.hear("files");
  expect(row().getAttribute("data-state")).toBe("stopped");
  (row().querySelector('[data-act="remove"]') as unknown as { click(): void }).click();
  await settle();
  expect(p.called.at(-1)).toBe(`cx-background remove 8-bg1-${Date.parse(start)}-helper`);
});

it("draws every row of a tab with more cards than the board takes asks at once, the ended commands before the tasks", async () => {
  // As main has them: a tab's files by name, and a page's 33rd ask out at once refused.
  const p = page([], "zh", Object.fromEntries([
    ...Array.from({ length: 32 }, (_, n) => command(100 + n, "bg1", at(2, 9, n), { status: "exited", exit: 0, end: at(2, 10, n) })),
    ...Array.from({ length: 9 }, (_, n) => [`schedule-t${n}.md`, cardText(card(`t${n}`))] as [string, string]),
  ]));
  const { read } = p.cxBoard as { read: (file: string) => Promise<string> };
  let out = 0, refused = 0;
  p.cxBoard["read"] = async (file: string) => {
    if (out >= 32) { refused += 1; throw new Error("busy"); }
    out += 1;
    try { await new Promise((done) => setTimeout(done, 1)); return await read(file); } finally { out -= 1; }
  };
  await vi.waitFor(() => expect(p.document.querySelectorAll(".tk-row").length).toBeGreaterThan(0));
  await settle();
  expect([p.document.querySelectorAll('.tk-row[data-kind="command"]').length, p.document.querySelectorAll('.tk-row:not([data-kind="command"])').length, refused]).toEqual([32, 9, 0]);
});
