import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Window } from "happy-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cardText, type Card } from "../extensions/board-cards.js";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const windows: Window[] = [];
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 11, 3, 10, 0)); });
afterEach(async () => { vi.useRealTimers(); for (const window of windows.splice(0)) await window.happyDOM.close(); });

const settle = async (): Promise<void> => { for (let n = 0; n < 20; n++) await new Promise((done) => setTimeout(done, 0)); };
const at = (day: number, hour: number, minute = 0): string => new Date(2026, 11, day, hour, minute).toISOString();
const card = (id: string, more: Partial<Card> = {}): Card => ({
  file: `schedule-${id}.md`, id, name: id, schedule: { type: "cron", expr: "30 8 * * 1-5" }, enabled: true, next: at(4, 8, 30), ...more,
});

/** The page as the board loads it, the board's bridge stood in for: the tab's files, listed, read and written, and what it hears. */
function page(files: Card[], locale: "zh" | "en" = "zh", extra: Record<string, string> = {}) {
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
  const refuse = { write: false };
  const cxBoard = {
    context: { locale },
    on: (name: string, listener: () => void) => { heard.set(name, [...(heard.get(name) ?? []), listener]); },
    list: async () => [...store].map(([file, one]) => ({ file, modified: one.modified, size: one.text.length })),
    read: async (file: string) => { const one = store.get(file); if (one === undefined) throw new Error("missing"); return one.text; },
    write: async (file: string, text: string) => { if (refuse.write) throw new Error("box_not_running"); const one = { text, modified: (store.get(file)?.modified ?? 0) + 1 }; store.set(file, one); return { file, modified: one.modified, size: text.length }; },
  };
  Object.assign(window, { cxBoard });
  new Function("window", "document", "setInterval", scripts[0]!)(window, window.document, () => 0);
  const hear = async (name: string) => { for (const one of heard.get(name) ?? []) one(); await settle(); };
  /** The package writes the card again: as the file now stands. */
  const change = async (one: Card) => { store.set(one.file, { text: cardText(one), modified: (store.get(one.file)?.modified ?? 0) + 1 }); await hear("files"); };
  const press = (file: string) => /^press: "(.*)"$/m.exec(store.get(file)?.text ?? "")?.[1];
  const row = (id: string) => window.document.getElementById(`schedule-${id}.md`)!;
  const said = async () => { await new Promise((done) => setTimeout(done, 60)); return window.document.getElementById("said")!.textContent; };
  return { window, document: window.document, store, hear, change, press, row, said, refuse };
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
    // Off: no next run, no ▶; the switch says it. Any other schedule as it is stored, in the face for code.
    ["月报", "off", ["0 8 1 * *"], [], false, "false", false],
  ]);
  expect(p.row("monthly").querySelector(".tk-every > code")?.textContent).toBe("0 8 1 * *");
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

it("▶ writes the run press into the card and turns at once; the package's card back with the run ends it", async () => {
  const p = page([card("weekday", { name: "价格检查" })]);
  await settle();
  (p.row("weekday").querySelector('[data-act="run"]') as unknown as { click(): void }).click();
  await settle();
  expect(p.press("schedule-weekday.md")).toBe("run");
  expect(p.row("weekday").getAttribute("data-state")).toBe("running");
  expect(p.row("weekday").querySelector(".hc-spin")).not.toBeNull();
  expect(p.row("weekday").querySelector('[data-act="run"]')).toBeNull();
  await p.change(card("weekday", { name: "价格检查", last: { status: "success", at: at(3, 10) } }));
  expect(p.row("weekday").querySelector(".hc-spin")).toBeNull();
  expect(p.row("weekday").getAttribute("data-state")).toBe("waiting");
  expect(await p.said()).toBe("正在运行");
});

it("the switch turns the task off and on again, by a press and by Space, the keyboard left on it", async () => {
  const p = page([card("weekday", { name: "价格检查" })]);
  await settle();
  const toggle = () => p.row("weekday").querySelector('[data-act="switch"]') as unknown as { click(): void; dispatchEvent(event: unknown): boolean; getAttribute(name: string): string | null };
  const off = (): Card => { const { next: _next, ...rest } = card("weekday", { name: "价格检查", enabled: false }); return rest; };
  toggle().click();
  await settle();
  expect(p.press("schedule-weekday.md")).toBe("off");
  expect(toggle().getAttribute("aria-checked")).toBe("false");
  expect(p.document.activeElement).toBe(toggle());
  await p.change(off());
  // Space, twice, each after the card came back: off is turned on again, and off again, the keyboard on the switch each time.
  const space = (type: "keydown" | "keyup") => toggle().dispatchEvent(new p.window.KeyboardEvent(type, { key: " ", bubbles: true, cancelable: true }));
  space("keydown"); space("keyup");
  await settle();
  expect(p.press("schedule-weekday.md")).toBe("on");
  expect(p.document.activeElement).toBe(toggle());
  await p.change(card("weekday", { name: "价格检查" }));
  space("keydown"); space("keyup");
  await settle();
  expect(p.press("schedule-weekday.md")).toBe("off");
  await p.change(off());
  // A held Space turns it once.
  toggle().dispatchEvent(new p.window.KeyboardEvent("keydown", { key: " ", repeat: true, bubbles: true, cancelable: true }));
  await settle();
  expect(p.press("schedule-weekday.md")).toBeUndefined();
});

it("a row takes one press at a time: a second press before the card came back without the first is not taken", async () => {
  const p = page([card("one")]);
  await settle();
  const board = (p.window as unknown as { cxBoard: { read: (file: string) => Promise<string> } }).cxBoard;
  let first!: (raw: string) => void;
  const normal = board.read;
  board.read = () => new Promise((done) => { first = done; });
  const click = () => (p.row("one").querySelector('[data-act="switch"]') as unknown as { click(): void }).click();
  click();
  board.read = normal;
  click();
  await settle();
  expect(p.press("schedule-one.md")).toBeUndefined();
  first(cardText(card("one")));
  await settle();
  expect(p.press("schedule-one.md")).toBe("off");
  // Nor the run key: the row waits for its card.
  expect(p.row("one").querySelector('[data-act="run"]')).toBeNull();
});

it("a run not yet answered stays turning across the board's reads, a read of the card before the press was written included", async () => {
  const p = page([card("one")]);
  await settle();
  const board = (p.window as unknown as { cxBoard: { write: (file: string, text: string) => Promise<unknown> } }).cxBoard;
  let release!: () => void;
  const normal = board.write;
  board.write = (file, text) => new Promise((done) => { release = () => done(normal(file, text)); });
  (p.row("one").querySelector('[data-act="run"]') as unknown as { click(): void }).click();
  await settle();
  await p.change(card("one"));
  expect(p.row("one").querySelector(".hc-spin")).not.toBeNull();
  expect(await p.said()).toBe("正在运行");
  release();
  await settle();
  await p.hear("files");
  expect(p.press("schedule-one.md")).toBe("run");
  expect(p.row("one").querySelector(".hc-spin")).not.toBeNull();
});

it("says main's own line where a press did not go through: the card back as it stood, or the press not written", async () => {
  const p = page([card("weekday", { name: "价格检查" })]);
  await settle();
  (p.row("weekday").querySelector('[data-act="switch"]') as unknown as { click(): void }).click();
  await settle();
  await p.change(card("weekday", { name: "价格检查" }));
  expect(p.row("weekday").querySelector('[data-act="switch"]')?.getAttribute("aria-checked")).toBe("true");
  expect(await p.said()).toBe("没有成功，请重试。");
  // The task off, as pressed: nothing is said.
  (p.row("weekday").querySelector('[data-act="switch"]') as unknown as { click(): void }).click();
  await settle();
  p.document.getElementById("said")!.textContent = "";
  const { next: _next, ...off } = card("weekday", { name: "价格检查", enabled: false });
  await p.change(off);
  expect(await p.said()).toBe("");
  p.refuse.write = true;
  (p.row("weekday").querySelector('[data-act="switch"]') as unknown as { click(): void }).click();
  await settle();
  expect(await p.said()).toBe("没有成功，请重试。");
  expect(p.row("weekday").querySelector('[data-act="switch"]')?.getAttribute("aria-checked")).toBe("false");
});

it("the name's whole text is a tip over its words alone, never over the row's blank space", async () => {
  const p = page([card("weekday", { name: "检查我店铺里所有在售商品的价格并与竞品逐一比较" })]);
  await settle();
  const name = p.row("weekday").querySelector(".tk-name")!;
  expect(name.hasAttribute("title")).toBe(false);
  expect(p.row("weekday").hasAttribute("title")).toBe(false);
  expect(name.querySelector(":scope > span")?.getAttribute("title")).toBe("检查我店铺里所有在售商品的价格并与竞品逐一比较");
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

it("a row is free once its card comes back without the press, whatever time the board gives the card", async () => {
  const p = page([card("one")]);
  await settle();
  (p.row("one").querySelector('[data-act="switch"]') as unknown as { click(): void }).click();
  await settle();
  expect(p.press("schedule-one.md")).toBe("off");
  // The package writes the card again, clean, and the board reports the same time as for the page's own write.
  const { next: _next, ...off } = card("one", { enabled: false });
  const same = p.store.get("schedule-one.md")!.modified;
  p.store.set("schedule-one.md", { text: cardText(off), modified: same });
  await p.hear("files");
  expect(p.row("one").querySelector('[data-act="switch"]')?.getAttribute("aria-checked")).toBe("false");
  expect(await p.said()).toBe("");
  (p.row("one").querySelector('[data-act="switch"]') as unknown as { click(): void }).click();
  await settle();
  expect(p.press("schedule-one.md")).toBe("on");
});

it("a row whose card is gone under its press says main's failure line and leaves", async () => {
  const p = page([card("one"), card("two")]);
  await settle();
  (p.row("one").querySelector('[data-act="run"]') as unknown as { click(): void }).click();
  await settle();
  expect(p.press("schedule-one.md")).toBe("run");
  p.store.delete("schedule-one.md");
  await p.hear("files");
  expect(p.document.getElementById("schedule-one.md")).toBeNull();
  expect(await p.said()).toBe("没有成功，请重试。");
});
