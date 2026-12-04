import { chmodSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { boardCards, cardOf, cardText, conversationKey, dataDirOf, mirror, press, readPress, TAB, tasksFile, type Presser } from "../extensions/board-cards.js";
import { scratch } from "./pi.js";

afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

const A = conversationKey("conversation-a");
const B = conversationKey("conversation-b");
const ID = "3f1c2a9e-0000-4000-8000-000000000001";
const CARD = `schedule-${ID}.md`;
const T = "2026-12-03T08:30:00.000Z";
const task = (more: Record<string, unknown> = {}) => ({
  id: ID, sessionId: "conversation-a", prompt: "Check the price of my top listing\nand tell me", type: "cron",
  schedule: "30 8 * * 1-5", intervalSeconds: 0, enabled: true, createdAt: T, updatedAt: T, runCount: 0, runHistory: [], nextRunAt: "2026-12-04T08:30:00.000Z",
  ...more,
});

/** A box's tree: the scheduler's directory, its task files by conversation key, and the person's board. */
function tree(files: Record<string, unknown>) {
  const root = scratch();
  const data = join(root, ".pi", "pi-scheduler");
  const person = join(root, "board", "seller");
  mkdirSync(data, { recursive: true });
  mkdirSync(person, { recursive: true });
  for (const [key, tasks] of Object.entries(files)) writeFileSync(join(data, `tasks-${key}.json`), typeof tasks === "string" ? tasks : JSON.stringify(tasks, null, 2));
  const tab = join(person, TAB);
  const own = tasksFile(data, "conversation-a");
  const put = (tasks: unknown[]): void => { writeFileSync(`${own}.tmp`, JSON.stringify(tasks)); renameSync(`${own}.tmp`, own); };
  const cards = (): Record<string, string> => { try { return Object.fromEntries(readdirSync(tab).filter((one) => one.endsWith(".md")).sort().map((one) => [one, readFileSync(join(tab, one), "utf8")])); } catch { return {}; } };
  return { root, data, person, tab, own, put, cards };
}
const pressed = (card: string, what: string): string => card.replace(/\n---\n$/, `\npress: ${JSON.stringify(what)}\n---\n`);
/** pi as the press needs it: `/cron` registered unless said otherwise, and what the command does to the file. */
const pi = (does: (text: string) => void = () => {}, commands = [{ name: "cron", source: "extension" }]) => {
  const sent: string[] = [];
  return { sent, pi: { sendUserMessage: async (text: string) => { sent.push(text); does(text); }, getCommands: () => commands } as unknown as Presser["pi"] };
};

it("reads each row of the sheet's table from the task as the scheduler stores it, and nothing else", () => {
  expect(cardOf(task({ lastStatus: "success", lastRunAt: "2026-12-03T08:30:02.000Z" }))).toEqual({
    file: CARD, id: ID, name: "Check the price of my top listing", schedule: { type: "cron", expr: "30 8 * * 1-5" }, enabled: true,
    next: "2026-12-04T08:30:00.000Z", last: { status: "success", at: "2026-12-03T08:30:02.000Z" },
  });
  expect(cardOf(task({ name: "  Price check  " }))).toMatchObject({ name: "Price check" });
  expect(cardOf(task())).not.toHaveProperty("last");
  // Its last run failed: the time is that run's own start, in its history; no lastRunAt is written for a failure.
  const failed = task({ lastStatus: "error", lastError: "x", lastRunAt: "2026-12-01T08:30:01.000Z", runHistory: [
    { id: "1", status: "success", message: "Run completed", createdAt: "2026-12-01T08:30:00.000Z" },
    { id: "2", status: "error", message: "x", createdAt: "2026-12-02T08:30:00.000Z" },
    { id: "3", status: "paused", message: "Task paused", createdAt: "2026-12-02T09:00:00.000Z" },
  ] });
  expect(cardOf(failed)?.last).toEqual({ status: "error", at: "2026-12-02T08:30:00.000Z" });
  expect(cardOf(task({ lastStatus: "running", runHistory: [{ id: "4", status: "running", message: "Run started", createdAt: "2026-12-03T08:30:00.000Z" }] }))?.last)
    .toEqual({ status: "running", at: "2026-12-03T08:30:00.000Z" });
  expect(cardOf(task({ enabled: false }))).toMatchObject({ enabled: false });
  expect(cardOf(task({ enabled: false }))).not.toHaveProperty("next");
  expect(cardOf(task({ type: "interval", schedule: "2h", intervalSeconds: 7200 }))?.schedule).toEqual({ type: "interval", expr: "2h" });
  expect(cardOf(task({ type: "cron", schedule: "0 8 1 * *" }))?.schedule).toEqual({ type: "cron", expr: "0 8 1 * *" });
  expect(cardOf(task({ id: "../x" }))).toBeUndefined();
  expect(cardText(cardOf(task({ description: "cx's own words" }))!)).not.toContain("cx's own words");
});

it("draws only this conversation's task file, found by the scheduler's own name for it: another file in the directory is never read", () => {
  const box = tree({ [A]: [task()], [B]: [task({ id: "b-1", name: "Another member's task" })] });
  expect(tasksFile(box.data, "conversation-a")).toBe(join(box.data, `tasks-${A}.json`));
  // The directory can be entered but not listed: a scan would find nothing, the conversation's own file is still read by its name.
  chmodSync(box.data, 0o300);
  try {
    mirror(box.own, box.person);
  } finally {
    chmodSync(box.data, 0o700);
  }
  expect(Object.keys(box.cards())).toEqual([CARD]);
  expect(JSON.stringify(box.cards())).not.toContain("Another member's task");
});

it("rewrites a card when its task changes, removes one whose task is gone, and leaves the tab's other files and unchanged cards alone", () => {
  const box = tree({ [A]: [task(), task({ id: "a-2", name: "Second" })] });
  mirror(box.own, box.person);
  writeFileSync(join(box.tab, "command-1.md"), "another package's row\n");
  const second = join(box.tab, "schedule-a-2.md");
  const before = statSync(second).mtimeMs;
  box.put([task({ enabled: false }), task({ id: "a-2", name: "Second" })]);
  mirror(box.own, box.person);
  expect(box.cards()[CARD]).toContain("enabled: false");
  expect(statSync(second).mtimeMs).toBe(before);
  box.put([task({ id: "a-2", name: "Second" })]);
  mirror(box.own, box.person);
  expect(Object.keys(box.cards())).toEqual(["command-1.md", "schedule-a-2.md"]);
});

it("draws no card from a malformed or missing file, and twenty tasks make twenty cards", () => {
  const box = tree({ [A]: "{ not json" });
  mirror(box.own, box.person);
  expect(box.cards()).toEqual({});
  box.put(Array.from({ length: 20 }, (_, n) => task({ id: `t-${n}`, name: `Task ${n}` })));
  mirror(box.own, box.person);
  expect(Object.keys(box.cards())).toHaveLength(20);
  mirror(join(box.data, "tasks-missing.json"), box.person);
  expect(box.cards()).toEqual({});
});

/** The press as the extension takes it: the card with the press written in, and the task file's next change a resolved wait. */
async function pressing(box: ReturnType<typeof tree>, what: string, p: ReturnType<typeof pi>, file = CARD) {
  mirror(box.own, box.person);
  const raw = pressed(readFileSync(join(box.tab, CARD), "utf8"), what);
  writeFileSync(join(box.tab, file), raw);
  await press({ pi: p.pi, tasks: box.own, person: box.person, changed: async () => {} }, file, raw);
}

it("turns a task off and on by the scheduler's /cron disable and enable, acknowledged by the file, the card then without the press", async () => {
  const box = tree({ [A]: [task()] });
  const p = pi((text) => box.put([task({ enabled: !text.startsWith("/cron disable") })]));
  await pressing(box, "off", p);
  expect(box.cards()[CARD]).toContain("enabled: false");
  expect(box.cards()[CARD]).not.toContain("press:");
  await pressing(box, "on", p);
  expect(p.sent).toEqual([`/cron disable ${ID}`, `/cron enable ${ID}`]);
  expect(box.cards()[CARD]).toContain("enabled: true");
});

it("ends a switch the scheduler left as it was: the card back as the file stands, without the press", async () => {
  const box = tree({ [A]: [task()] });
  const p = pi();
  await pressing(box, "off", p);
  expect(p.sent).toEqual([`/cron disable ${ID}`]);
  expect(box.cards()[CARD]).toContain("enabled: true");
  expect(box.cards()[CARD]).not.toContain("press:");
});

it("acknowledges a run by the run the scheduler records, which it writes after its command returns", async () => {
  const box = tree({ [A]: [task()] });
  const p = pi();
  mirror(box.own, box.person);
  const raw = pressed(readFileSync(join(box.tab, CARD), "utf8"), "run");
  writeFileSync(join(box.tab, CARD), raw);
  // The scheduler records the run at the file's next change after its command returned.
  let waits = 0;
  const changed = async () => { waits++; box.put([task({ lastStatus: "running", runHistory: [{ id: "r", status: "running", message: "Run started", createdAt: T }] })]); };
  await press({ pi: p.pi, tasks: box.own, person: box.person, changed }, CARD, raw);
  expect([p.sent, waits]).toEqual([[`/cron run ${ID}`], 1]);
  expect(box.cards()[CARD]).toContain('"status":"running"');
  expect(box.cards()[CARD]).not.toContain("press:");
});

it("ends a run the scheduler never records once its wait is over, and does not send it again", async () => {
  vi.useFakeTimers();
  const box = tree({ [A]: [task({ enabled: false })] });
  const p = pi();
  mirror(box.own, box.person);
  const raw = pressed(readFileSync(join(box.tab, CARD), "utf8"), "run");
  writeFileSync(join(box.tab, CARD), raw);
  const changed = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
  const done = press({ pi: p.pi, tasks: box.own, person: box.person, changed }, CARD, raw);
  await vi.advanceTimersByTimeAsync(3_000);
  await done;
  expect(p.sent).toEqual([`/cron run ${ID}`]);
  expect(box.cards()[CARD]).not.toContain("press:");
});

it("ends a press whose command throws as one the file did not acknowledge", async () => {
  const box = tree({ [A]: [task()] });
  const p = pi(() => { throw new Error("fixture command error"); });
  await pressing(box, "off", p);
  expect(box.cards()[CARD]).not.toContain("press:");
});

it("sends nothing where the card's file is not the one its id names, the id is not a task of this conversation, or /cron is not registered", async () => {
  const cases: [string, Record<string, unknown>, ReturnType<typeof pi>, string][] = [
    ["a card whose file names another task", { [A]: [task(), task({ id: "other" })] }, pi(), "schedule-other.md"],
    ["an id no task of this conversation holds", { [A]: [task()], [B]: [task({ id: ID })] }, pi(), CARD],
    ["no /cron command", { [A]: [task()] }, pi(() => {}, []), CARD],
    ["another extension's cron", { [A]: [task()] }, pi(() => {}, [{ name: "cron", source: "prompt" }]), CARD],
  ];
  for (const [what, files, p, file] of cases) {
    const box = tree(files);
    if (what === "an id no task of this conversation holds") {
      mirror(box.own, box.person);
      const raw = pressed(readFileSync(join(box.tab, CARD), "utf8"), "off");
      box.put([task({ id: "else" })]);
      await press({ pi: p.pi, tasks: box.own, person: box.person, changed: async () => {} }, CARD, raw);
    } else {
      await pressing(box, "off", p, file);
    }
    expect([what, p.sent]).toEqual([what, []]);
    expect(Object.values(box.cards()).some((one) => one.includes("press:"))).toBe(false);
  }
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

/** The extension on a stand-in pi, its hooks by name, in a box whose settings point the scheduler at the fixture's directory. */
function hooked(box: ReturnType<typeof tree>, sessionId = "conversation-a") {
  const agent = join(box.root, "agent");
  mkdirSync(agent, { recursive: true });
  writeFileSync(join(agent, "settings.json"), JSON.stringify({ "pi-scheduler": { dataDir: box.data } }));
  vi.stubEnv("HOME", box.root);
  vi.stubEnv("PI_CODING_AGENT_DIR", agent);
  vi.stubEnv("PI_AGENT_HOME", agent);
  vi.stubEnv("CX_PERSON_FACTS", `Their board directory is ${box.person}/.`);
  const hooks = new Map<string, (event: unknown, ctx: unknown) => void>();
  boardCards({ on: (name: string, hook: (event: unknown, ctx: unknown) => void) => hooks.set(name, hook), sendUserMessage: async () => {}, getCommands: () => [] } as never);
  return {
    start: () => hooks.get("session_start")!({}, { cwd: box.root, sessionManager: { getSessionId: () => sessionId } }),
    stop: () => hooks.get("session_shutdown")!({}, {}),
  };
}

it("at session start replaces the tab's cards by this conversation's, follows the file while it watches, and stops at shutdown", async () => {
  const box = tree({ [A]: [task({ name: "first" })] });
  mkdirSync(box.tab, { recursive: true });
  writeFileSync(join(box.tab, "schedule-left-over.md"), cardText(cardOf(task({ id: "left-over" }))!));
  const ext = hooked(box);
  try {
    ext.start();
    expect(Object.keys(box.cards())).toEqual([CARD]);
    // A change made the instant a watch begins can go unseen on some systems (macOS's FSEvents): the file is written again until the
    // watch is shown live by the card following it.
    await vi.waitFor(() => { box.put([task({ name: "second" })]); expect(box.cards()[CARD]).toContain('"second"'); }, { timeout: 5_000, interval: 50 });
    ext.stop();
    box.put([task({ name: "after stop" })]);
    await new Promise((done) => setTimeout(done, 80));
    expect(box.cards()[CARD]).toContain('"second"');
    ext.start();
    expect(box.cards()[CARD]).toContain('"after stop"');
  } finally {
    ext.stop();
  }
});

it("does nothing in a helper's process", () => {
  vi.stubEnv("PI_SUBAGENT_CHILD", "1");
  const on = vi.fn();
  boardCards({ on } as never);
  expect(on).not.toHaveBeenCalled();
});

it("a press is read with the id it names, and an unknown press is none", () => {
  const raw = cardText(cardOf(task())!);
  expect(readPress(pressed(raw, "run"))).toEqual({ id: ID, press: "run" });
  expect(readPress(pressed(raw, "preview"))).toBeUndefined();
  expect(readPress(raw)).toBeUndefined();
});
