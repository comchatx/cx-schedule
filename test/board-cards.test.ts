import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { boardCards, cardOf, cardsOf, cardText, conversationKey, dataDirOf, mirror, press, readPress, TAB } from "../extensions/board-cards.js";
import { scratch } from "./pi.js";

afterEach(() => { vi.unstubAllEnvs(); });

const A = conversationKey("conversation-a");
const B = conversationKey("conversation-b");
const T = "2026-12-03T08:30:00.000Z";
const task = (more: Record<string, unknown> = {}) => ({
  id: "3f1c2a9e-0000-4000-8000-000000000001", sessionId: "conversation-a", prompt: "Check the price of my top listing\nand tell me", type: "cron",
  schedule: "30 8 * * 1-5", intervalSeconds: 0, enabled: true, createdAt: T, updatedAt: T, runCount: 0, runHistory: [], nextRunAt: "2026-12-04T08:30:00.000Z",
  ...more,
});

/** A box's tree: the scheduler's directory, its task files by conversation, and the person's board. */
function tree(files: Record<string, unknown>) {
  const root = scratch();
  const data = join(root, ".pi", "pi-scheduler");
  const person = join(root, "board", "seller");
  mkdirSync(data, { recursive: true });
  mkdirSync(person, { recursive: true });
  for (const [key, tasks] of Object.entries(files)) writeFileSync(join(data, `tasks-${key}.json`), typeof tasks === "string" ? tasks : JSON.stringify(tasks, null, 2));
  const tab = join(person, TAB);
  const cards = (): Record<string, string> => Object.fromEntries(readdirSync(tab).filter((one) => one.endsWith(".md")).sort().map((one) => [one, readFileSync(join(tab, one), "utf8")]));
  return { root, data, person, tab, cards };
}

it("reads each row of the sheet's table from the task as the scheduler stores it, and nothing else", () => {
  // Waiting, its last run done: the name, else the prompt's first line; the schedule as stored; last at lastRunAt; next.
  expect(cardOf(task({ lastStatus: "success", lastRunAt: "2026-12-03T08:30:02.000Z" }), A, true)).toEqual({
    file: "schedule-3f1c2a9e-0000-4000-8000-000000000001.md", id: "3f1c2a9e-0000-4000-8000-000000000001", conversation: A, held: true,
    name: "Check the price of my top listing", schedule: { type: "cron", expr: "30 8 * * 1-5" }, enabled: true,
    next: "2026-12-04T08:30:00.000Z", last: { status: "success", at: "2026-12-03T08:30:02.000Z" },
  });
  // Made, never run: no last.
  expect(cardOf(task({ name: "  Price check  " }), A, false)).toMatchObject({ name: "Price check", held: false });
  expect(cardOf(task(), A, true)).not.toHaveProperty("last");
  // Its last run failed: the time is that run's own start, in its history; no lastRunAt is written for a failure.
  const failed = task({ lastStatus: "error", lastError: "x", lastRunAt: "2026-12-01T08:30:01.000Z", runHistory: [
    { id: "1", status: "success", message: "Run completed", createdAt: "2026-12-01T08:30:00.000Z" },
    { id: "2", status: "error", message: "x", createdAt: "2026-12-02T08:30:00.000Z" },
    { id: "3", status: "paused", message: "Task paused", createdAt: "2026-12-02T09:00:00.000Z" },
  ] });
  expect(cardOf(failed, A, true)?.last).toEqual({ status: "error", at: "2026-12-02T08:30:00.000Z" });
  // Handing its prompt to cx: the running entry's start.
  expect(cardOf(task({ lastStatus: "running", runHistory: [{ id: "4", status: "running", message: "Run started", createdAt: "2026-12-03T08:30:00.000Z" }] }), A, true)?.last)
    .toEqual({ status: "running", at: "2026-12-03T08:30:00.000Z" });
  // Off: no next run, whatever the file kept.
  expect(cardOf(task({ enabled: false }), A, true)).toMatchObject({ enabled: false });
  expect(cardOf(task({ enabled: false }), A, true)).not.toHaveProperty("next");
  // Any schedule is carried as stored; an interval and a once as the scheduler wrote them.
  expect(cardOf(task({ type: "interval", schedule: "2h", intervalSeconds: 7200 }), A, true)?.schedule).toEqual({ type: "interval", expr: "2h" });
  expect(cardOf(task({ type: "cron", schedule: "0 8 1 * *" }), A, true)?.schedule).toEqual({ type: "cron", expr: "0 8 1 * *" });
  // A task whose id no file name can carry has no card; a description and the run history are not carried.
  expect(cardOf(task({ id: "../x" }), A, true)).toBeUndefined();
  expect(cardText(cardOf(task({ description: "cx's own words" }), A, true)!)).not.toContain("cx's own words");
});

it("writes one card a task for every conversation's file, the conversation this pi holds marked as held", () => {
  const box = tree({ [A]: [task()], [B]: [task({ id: "b-1", name: "Weekly report", type: "once", schedule: "2026-12-05T09:00:00.000Z" })] });
  mirror(box.data, box.person, A);
  const cards = box.cards();
  expect(Object.keys(cards)).toEqual(["schedule-3f1c2a9e-0000-4000-8000-000000000001.md", "schedule-b-1.md"]);
  expect(readPress(`${cards["schedule-b-1.md"]!.replace(/\n---\n$/, "\npress: \"run\"\n---\n")}`)).toEqual({ id: "b-1", conversation: B, press: "run" });
  expect(cards["schedule-3f1c2a9e-0000-4000-8000-000000000001.md"]).toContain("held: true");
  expect(cards["schedule-b-1.md"]).toContain("held: false");
  // Another conversation opened: the same cards, held the other way.
  mirror(box.data, box.person, B);
  expect(box.cards()["schedule-b-1.md"]).toContain("held: true");
  expect(box.cards()["schedule-3f1c2a9e-0000-4000-8000-000000000001.md"]).toContain("held: false");
});

it("rewrites a card when its task changes, removes one whose task is gone, and leaves the tab's other files and unchanged cards alone", () => {
  const box = tree({ [A]: [task(), task({ id: "a-2", name: "Second" })] });
  mirror(box.data, box.person, A);
  writeFileSync(join(box.tab, "command-1.md"), "another package's row\n");
  const second = join(box.tab, "schedule-a-2.md");
  const before = statSync(second).mtimeMs;
  writeFileSync(join(box.data, `tasks-${A}.json`), JSON.stringify([task({ enabled: false }), task({ id: "a-2", name: "Second" })]));
  mirror(box.data, box.person, A);
  expect(box.cards()["schedule-3f1c2a9e-0000-4000-8000-000000000001.md"]).toContain("enabled: false");
  expect(statSync(second).mtimeMs).toBe(before);
  writeFileSync(join(box.data, `tasks-${A}.json`), JSON.stringify([task({ id: "a-2", name: "Second" })]));
  mirror(box.data, box.person, A);
  expect(Object.keys(box.cards())).toEqual(["command-1.md", "schedule-a-2.md"]);
});

it("draws no card from a malformed or missing file, nor from the scheduler's backup and temporary files", () => {
  const box = tree({ [A]: "{ not json", [B]: { not: "a list" } });
  writeFileSync(join(box.data, `tasks-${A}.json.bak`), JSON.stringify([task()]));
  writeFileSync(join(box.data, `tasks-${A}.json.1234.tmp`), JSON.stringify([task()]));
  writeFileSync(join(box.data, "tasks.json"), JSON.stringify([task()]));
  expect(cardsOf(box.data, A)).toEqual([]);
  expect(cardsOf(join(box.root, "nowhere"), A)).toEqual([]);
  mirror(box.data, box.person, A);
  expect(box.cards()).toEqual({});
});

it("twenty tasks make twenty cards", () => {
  const box = tree({ [A]: Array.from({ length: 20 }, (_, n) => task({ id: `t-${n}`, name: `Task ${n}` })) });
  mirror(box.data, box.person, A);
  expect(Object.keys(box.cards())).toHaveLength(20);
});

const pressed = (card: string, what: string): string => card.replace(/\n---\n$/, `\npress: ${JSON.stringify(what)}\n---\n`);

it("runs a held task by the scheduler's own /cron run, as a command pi records no message for, and leaves its card to the scheduler's write", async () => {
  const box = tree({ [A]: [task()] });
  mirror(box.data, box.person, A);
  const file = join(box.tab, "schedule-3f1c2a9e-0000-4000-8000-000000000001.md");
  const raw = pressed(readFileSync(file, "utf8"), "run");
  writeFileSync(file, raw);
  const sent: unknown[][] = [];
  await press({ sendUserMessage: async (...args: unknown[]) => { sent.push(args); } }, box.data, box.person, A, raw);
  expect(sent).toEqual([["/cron run 3f1c2a9e-0000-4000-8000-000000000001", { expandPromptTemplates: true }]]);
  expect(readFileSync(file, "utf8")).toBe(raw);
});

it("turns a held task off and on by /cron disable and enable; where the scheduler left it as it was, the card is written again without the press", async () => {
  const box = tree({ [A]: [task()] });
  mirror(box.data, box.person, A);
  const file = join(box.tab, "schedule-3f1c2a9e-0000-4000-8000-000000000001.md");
  const plain = readFileSync(file, "utf8");
  const sent: string[] = [];
  // The scheduler turns it off: its own write of the file is what rewrites the card.
  const off = pressed(plain, "off");
  writeFileSync(file, off);
  await press({ sendUserMessage: async (text: string) => { sent.push(text); writeFileSync(join(box.data, `tasks-${A}.json`), JSON.stringify([task({ enabled: false })])); } }, box.data, box.person, A, off);
  expect(readFileSync(file, "utf8")).toBe(off);
  // The scheduler does not turn it on (its task left as it was): the card is written again as the file stands.
  const on = pressed(readFileSync(file, "utf8"), "on");
  writeFileSync(file, on);
  await press({ sendUserMessage: async (text: string) => { sent.push(text); } }, box.data, box.person, A, on);
  expect(sent).toEqual(["/cron disable 3f1c2a9e-0000-4000-8000-000000000001", "/cron enable 3f1c2a9e-0000-4000-8000-000000000001"]);
  expect(readFileSync(file, "utf8")).toContain("enabled: false");
  expect(readFileSync(file, "utf8")).not.toContain("press:");
});

it("does nothing for a press on a task of a conversation this pi does not hold but write its card again without it", async () => {
  const box = tree({ [B]: [task({ id: "b-1" })] });
  mirror(box.data, box.person, A);
  const file = join(box.tab, "schedule-b-1.md");
  const raw = pressed(readFileSync(file, "utf8"), "run");
  writeFileSync(file, raw);
  const sent: string[] = [];
  await press({ sendUserMessage: async (text: string) => { sent.push(text); } }, box.data, box.person, A, raw);
  expect(sent).toEqual([]);
  expect(readFileSync(file, "utf8")).not.toContain("press:");
});

it("finds the scheduler's directory by the scheduler's own setting, else its default", () => {
  const home = scratch();
  vi.stubEnv("HOME", home);
  vi.stubEnv("PI_CODING_AGENT_DIR", join(home, "agent"));
  vi.stubEnv("PI_AGENT_HOME", join(home, "agent-home"));
  const cwd = scratch();
  expect(dataDirOf(cwd, true)).toBe(join(home, "agent-home", "data"));
  mkdirSync(join(cwd, ".pi"));
  writeFileSync(join(cwd, ".pi", "settings.json"), JSON.stringify({ "pi-scheduler": { dataDir: "/tenant/.pi/pi-scheduler" } }));
  expect(dataDirOf(cwd, true)).toBe("/tenant/.pi/pi-scheduler");
  expect(dataDirOf(cwd, false)).toBe(join(home, "agent-home", "data"));
});

it("does nothing in a helper's process", () => {
  vi.stubEnv("PI_SUBAGENT_CHILD", "1");
  const on = vi.fn();
  boardCards({ on } as never);
  expect(on).not.toHaveBeenCalled();
});
