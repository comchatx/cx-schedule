import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { boardCards, cardOf, cardText, helperFacts, conversationKey, dataDirOf, mirror, move, movedFile, namedHelper, readCard, helperRun, endedRun, missedAt, offBefore, readHelped, type Run, organisationDir, TAB, tasksFile } from "../extensions/board-cards.js";
import { scratch } from "./pi.js";

afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

const A = conversationKey("conversation-a");
const B = conversationKey("conversation-b");
const ID = "3f1c2a9e-0000-4000-8000-000000000001";
const CARD = `schedule-${ID}.md`;
const SKILL = readFileSync(new URL("../skills/cx-schedule/SKILL.md", import.meta.url), "utf8");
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
it("reads each row of the sheet's table from the task as the scheduler stores it, and nothing else", () => {
  expect(cardOf(task({ lastStatus: "success", lastRunAt: "2026-12-03T08:30:02.000Z" }))).toEqual({
    file: CARD, id: ID, name: "Check the price of my top listing", schedule: { type: "cron", expr: "30 8 * * 1-5" }, enabled: true, runner: "cx",
    next: "2026-12-04T08:30:00.000Z", last: { status: "success", at: "2026-12-03T08:30:02.000Z" }, runs: [],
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

it("names who runs a task: the helper its prompt's first line names, its name then from the task after that line; else cx", () => {
  expect(namedHelper("helper: buy-box\nBuy Box check of B0EXAMPLE1.\nThe seller's words are in featured-offer.md.")).toEqual({ agent: "buy-box", task: "Buy Box check of B0EXAMPLE1.\nThe seller's words are in featured-offer.md." });
  expect(namedHelper("helper:buy-box  \r\n\n  Check.")).toEqual({ agent: "buy-box", task: "Check." });
  expect(SKILL).toContain("A task whose prompt's first line is `helper: <name>`, the name in letters, digits, `.`, `_` and `-` and the word `helper` in lower case, names a helper; the rest of the prompt is its task.");
  expect(namedHelper("helper: my.helper_2-b\nCheck.")).toEqual({ agent: "my.helper_2-b", task: "Check." });
  for (const prompt of ["helper: buy-box", "helper: buy-box\n   ", "Helper: buy-box\nCheck.", "helper: buy box\nCheck.", "Check B0A.\nhelper: buy-box", 7]) expect(namedHelper(prompt)).toBeUndefined();
  const named = cardOf(task({ prompt: "helper: buy-box\nBuy Box check of B0EXAMPLE1.\nThe seller's words are in featured-offer.md." }));
  expect([named?.runner, named?.name]).toEqual(["buy-box", "Buy Box check of B0EXAMPLE1."]);
  expect(cardOf(task({ name: "Buy Box guard", prompt: "helper: buy-box\nCheck." }))).toMatchObject({ runner: "buy-box", name: "Buy Box guard" });
  expect(cardText(named!)).toContain('\nrunner: "buy-box"\n');
  expect(cardText(cardOf(task())!)).toContain('\nrunner: "cx"\n');
});

it("reads a helper's facts from a taker's report, on a run's state or alone, by `by` or the older `agent`, and writes them on that helper's tasks' cards only", () => {
  const facts = { version: 1, agent: "buy-box", helper: { title: { zh: " 购物车守护 ", en: "Buy Box guard" }, face: 4 } };
  expect(helperFacts({ version: 1, by: "buy-box", helper: facts.helper })).toEqual({ agent: "buy-box", who: { title: { zh: "购物车守护", en: "Buy Box guard" }, face: 4 } });
  expect(helperFacts(facts)).toEqual({ agent: "buy-box", who: { title: { zh: "购物车守护", en: "Buy Box guard" }, face: 4 } });
  expect(helperFacts({ ...facts, helper: { ...facts.helper, paused: true } })?.who.paused).toBe(true);
  expect(helperFacts({ ...facts, key: "t1", state: "running", at: 1 })).toEqual({ agent: "buy-box", who: { title: { zh: "购物车守护", en: "Buy Box guard" }, face: 4 } });
  for (const bad of [{ ...facts, version: 2 }, { ...facts, agent: "" }, { version: 1, agent: "buy-box" }, { ...facts, helper: { title: "Buy Box guard", face: 4 } }, { ...facts, helper: { title: { zh: "", en: "A" }, face: 4 } }, { ...facts, helper: { title: { zh: "A", en: "A" }, face: -1 } }, { ...facts, helper: { title: { zh: "A", en: "A" }, face: 1.5 } }, { ...facts, helper: { title: { zh: "A", en: "A" } } }, null]) {
    expect(helperFacts(bad)).toBeUndefined();
  }
  const faces = new Map([["buy-box", { title: { zh: "购物车守护", en: "Buy Box guard" }, face: 4 }]]);
  const named = cardOf(task({ prompt: "helper: buy-box\nCheck." }), undefined, faces)!;
  expect(named.who).toEqual({ title: { zh: "购物车守护", en: "Buy Box guard" }, face: 4 });
  expect(cardText(named)).toContain('\nwho: {"title":{"zh":"购物车守护","en":"Buy Box guard"},"face":4}\n');
  // Another helper's task, a task no report has named the helper of, and a task cx runs carry none.
  expect(cardOf(task({ prompt: "helper: delegate\nCheck." }), undefined, faces)?.who).toBeUndefined();
  expect(cardOf(task({ prompt: "helper: buy-box\nCheck." }))?.who).toBeUndefined();
  expect(cardText(cardOf(task(), undefined, faces)!)).not.toContain("\nwho:");
});

it("carries beside the scheduler's last what the named helper did with the run: running, or waiting as an older cx-subagents says it, its end, or not started", () => {
  const at = Date.parse("2026-12-11T09:00:00.000Z");
  expect(helperRun({ version: 1, key: ID, agent: "buy-box", state: "waiting", at })).toEqual({ key: ID, run: { state: "running", started: "2026-12-11T09:00:00.000Z" } });
  expect(helperRun({ version: 1, key: ID, agent: "buy-box", state: "running", at })).toEqual({ key: ID, run: { state: "running", started: "2026-12-11T09:00:00.000Z" } });
  expect(helperRun({ version: 1, key: ID, agent: "buy-box", state: "done", at: at + 60_000, started: at })).toEqual({ key: ID, run: { state: "done", started: "2026-12-11T09:00:00.000Z", ended: "2026-12-11T09:01:00.000Z" } });
  expect(helperRun({ version: 1, key: ID, agent: "buy-box", state: "not-started", at })).toEqual({ key: ID, run: { state: "not-started", at: "2026-12-11T09:00:00.000Z" } });
  for (const bad of [{ version: 2, key: ID, state: "waiting", at }, { version: 1, state: "waiting", at }, { version: 1, key: ID, state: "waiting" }, undefined]) expect(helperRun(bad)).toBeUndefined();
  const named = task({ prompt: "helper: buy-box\nCheck.", lastStatus: "success", lastRunAt: "2026-12-11T09:00:00.500Z" });
  const card = cardOf(named, { now: { state: "running", started: "2026-12-11T09:00:00.000Z" }, runs: [] })!;
  // The scheduler's record says the run was handed over: a named task's card carries none of it as its last run.
  expect([card.last, card.helper]).toEqual([undefined, { state: "running", started: "2026-12-11T09:00:00.000Z" }]);
  expect(cardText(card)).not.toMatch(/^last: /m);
  expect(cardOf(task({ lastStatus: "success", lastRunAt: "2026-12-11T09:00:00.500Z" }))!.last).toEqual({ status: "success", at: "2026-12-11T09:00:00.500Z" });
  expect(cardText(card)).toContain('\nhelper: {"state":"running","started":"2026-12-11T09:00:00.000Z"}\n');
  expect(cardOf(task(), { now: { state: "running", started: "2026-12-11T09:00:00.000Z" }, runs: [] })).not.toHaveProperty("helper");
  expect(cardOf(named)).not.toHaveProperty("helper");
});

it("a named task's runs are its helper's: the runs it ended and the one at work; the scheduler's handoffs are not drawn as runs", () => {
  const first = "2026-12-11T09:00:00.000Z", skipped = "2026-12-11T09:01:00.000Z", next = "2026-12-11T09:02:00.000Z";
  // The scheduler records a run at each minute, the skipped one too.
  const history = [first, skipped, next].map((createdAt, n) => ({ id: String(n), status: "success", message: "Run completed", createdAt }));
  const named = task({ prompt: "helper: buy-box\nCheck.", lastStatus: "success", lastRunAt: next, runHistory: history });
  expect(cardOf(named, { now: { state: "running", started: "2026-12-11T09:00:01.000Z" }, runs: [] })!.runs).toEqual([{ status: "running", at: "2026-12-11T09:00:01.000Z" }]);
  const done = { status: "success" as const, at: "2026-12-11T09:01:30.000Z" };
  expect(cardOf(named, { now: { state: "done", started: "2026-12-11T09:00:01.000Z", ended: done.at }, runs: [done] })!.runs).toEqual([done]);
  expect(cardOf(named, { now: { state: "running", started: "2026-12-11T09:02:01.000Z" }, runs: [done] })!.runs).toEqual([done, { status: "running", at: "2026-12-11T09:02:01.000Z" }]);
  // With nothing heard of its helper, a named task draws no runs; a task cx runs itself keeps the scheduler's.
  expect(cardOf(named)!.runs).toEqual([]);
  expect(cardOf(task({ runHistory: history }))!.runs).toHaveLength(3);
  expect([endedRun({ state: "failed", ended: next }), endedRun({ state: "stopped", ended: next }), endedRun({ state: "paused", ended: next }), endedRun({ state: "running", started: next })])
    .toEqual([{ status: "error", at: next }, { status: "stopped", at: next }, { status: "paused", at: next }, undefined]);
  // A task cx runs itself: its last is the last run's end, called what it was, and never a pause's.
  const own = (...runs: Run[]) => cardOf(task(), { runs })!.last;
  const stopped: Run = { status: "stopped", at: next }, pause: Run = { status: "paused", at: next };
  expect([own(done, stopped), own(done, pause), own(stopped, pause), own(pause)]).toEqual([stopped, done, stopped, undefined]);
  expect(SKILL).toContain("The task's row on 定时任务 draws the helper's runs as that plugin says them: at work, then done, stopped, paused or failed. The scheduler's own record of each hand-over is not drawn.");
  // A run its helper could not start is drawn failed, and the task is left on with its next time.
  expect(endedRun({ state: "not-started", at: next })).toEqual({ status: "error", at: next });
  const notStarted = cardOf({ ...named, nextRunAt: "2026-12-11T09:03:00.000Z" }, { now: { state: "not-started", at: next }, runs: [{ status: "error", at: next }] })!;
  expect([notStarted.enabled, notStarted.next, notStarted.runs]).toEqual([true, "2026-12-11T09:03:00.000Z", [{ status: "error", at: next }]]);
  expect(SKILL).toContain("A run the helper could not start, as where no helper of that name is installed, is drawn failed; the task stays on and runs again at its next time.");
});

it("reads back the ended runs of each task's card in a tab, a named task's and a task cx runs, not a run at work", () => {
  const { tab } = tree({});
  mkdirSync(tab, { recursive: true });
  writeFileSync(join(tab, "schedule-a1.md"), '---\nkind: "task"\nrunner: "buy-box"\nruns: [{"status":"success","at":"2026-12-11T09:00:00.000Z"},{"status":"running","at":"2026-12-11T09:02:00.000Z"}]\n---\n');
  writeFileSync(join(tab, "schedule-b2.md"), '---\nkind: "task"\nrunner: "cx"\nruns: [{"status":"success","at":"2026-12-11T09:00:00.000Z"}]\n---\n');
  writeFileSync(join(tab, "notes.md"), "a seller's file");
  expect([...readHelped(tab)].sort()).toEqual([["a1", { runs: [{ status: "success", at: "2026-12-11T09:00:00.000Z" }] }], ["b2", { runs: [{ status: "success", at: "2026-12-11T09:00:00.000Z" }] }]]);
  expect([...readHelped(join(tab, "nowhere"))]).toEqual([]);
});

it("carries the task's history as the scheduler keeps it, each entry's status and start, the oldest first; an entry it would not write is left out", () => {
  const history = [
    { id: "1", status: "success", message: "Run completed", createdAt: "2026-12-01T08:30:00.000Z", sessionId: "s" },
    { id: "2", status: "paused", message: "Task paused", createdAt: "2026-12-01T09:00:00.000Z" },
    { id: "3", status: "resumed", message: "Task resumed", createdAt: "2026-12-01T09:05:00.000Z" },
    { id: "4", status: "skipped", createdAt: "2026-12-02T08:30:00.000Z" },
    { id: "5", status: "error", message: "x", createdAt: "not a time" },
    { id: "6", status: "running", message: "Run started", createdAt: "2026-12-03T08:30:00.000Z" },
  ];
  const one = cardOf(task({ lastStatus: "running", runHistory: history }))!;
  expect(one.runs).toEqual([
    { status: "success", at: "2026-12-01T08:30:00.000Z" }, { status: "paused", at: "2026-12-01T09:00:00.000Z" },
    { status: "resumed", at: "2026-12-01T09:05:00.000Z" }, { status: "running", at: "2026-12-03T08:30:00.000Z" },
  ]);
  expect(cardText(one)).toContain(`\nruns: ${JSON.stringify(one.runs)}\n`);
  expect(cardText(one)).not.toContain("Run completed");
  expect(cardOf(task({ runHistory: "x" }))?.runs).toEqual([]);
  const full = Array.from({ length: 25 }, (_, n) => ({ id: String(n), status: "success", createdAt: new Date(Date.UTC(2026, 11, 1, n)).toISOString() }));
  expect(cardOf(task({ runHistory: full }))?.runs).toHaveLength(25);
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

/** The board of one session, as the sync is handed it: live unless said, the task file's next change a resolved wait unless said. */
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
function hooked(box: ReturnType<typeof tree>, sent: string[] = []) {
  const agent = join(box.root, "agent");
  mkdirSync(agent, { recursive: true });
  writeFileSync(join(agent, "settings.json"), JSON.stringify({ "pi-scheduler": { dataDir: box.data } }));
  vi.stubEnv("HOME", box.root);
  vi.stubEnv("PI_CODING_AGENT_DIR", agent);
  vi.stubEnv("PI_AGENT_HOME", agent);
  vi.stubEnv("CX_PERSON_FACTS", `Their board directory is ${box.person}/.`);
  const hooks = new Map<string, (event: unknown, ctx: unknown) => void>();
  const send = async (text: string): Promise<void> => { sent.push(text); };
  boardCards({ sendUserMessage: send, sendMessage: send, on: (name: string, hook: (event: unknown, ctx: unknown) => void) => hooks.set(name, hook), registerCommand: () => undefined, events: { on: () => () => undefined } } as never);
  return {
    start: (sessionId = "conversation-a") => hooks.get("session_start")!({}, { cwd: box.root, sessionManager: { getSessionId: () => sessionId } }),
    stop: (reason = "reload") => hooks.get("session_shutdown")!({ reason }, { cwd: box.root }),
  };
}

it("at session start replaces the tab's cards by this conversation's, follows the file while it watches, and stops at shutdown", async () => {
  const box = tree({ [A]: [task({ name: "first" })] });
  mkdirSync(box.tab, { recursive: true });
  writeFileSync(join(box.tab, "schedule-left-over.md"), cardText(cardOf(task({ id: "left-over" }))!));
  const ext = hooked(box);
  try {
    ext.start();
    await vi.waitFor(() => expect(Object.keys(box.cards())).toEqual([CARD]));
    // A change made the instant a watch begins can go unseen on some systems (macOS's FSEvents): the file is written again until the
    // watch is shown live by the card following it.
    await vi.waitFor(() => { box.put([task({ name: "second" })]); expect(box.cards()[CARD]).toContain('"second"'); }, { timeout: 5_000, interval: 50 });
    ext.stop();
    box.put([task({ name: "after stop" })]);
    await new Promise((done) => setTimeout(done, 80));
    expect(box.cards()[CARD]).toContain('"second"');
    ext.start();
    await vi.waitFor(() => expect(box.cards()[CARD]).toContain('"after stop"'));
  } finally {
    ext.stop();
  }
});

it("a time that passed with no run is known by the card's next run and the runs since; a run begun then, whatever became of it, is not a missed one", () => {
  const next = "2026-12-04T08:30:00.000Z", now = Date.parse("2026-12-04T11:13:00.000Z"), entry = (status: string, createdAt: string, message = "") => ({ runHistory: [{ id: "h", status, createdAt, message }] });
  const missed = (more: Record<string, unknown> = {}, runs: Run[] = [], due: string | undefined = next) => missedAt(task(more), { runs, ...(due === undefined ? {} : { next: due }) }, now);
  // Missed, of each kind: the once-only task as the scheduler leaves it, too.
  expect([missed(), missed({ type: "interval", schedule: "1h" }), missed(entry("success", "2026-12-03T08:30:00.010Z")), missed({ prompt: "helper: buy-box\nCheck." }),
    missed({ type: "once", schedule: next, enabled: false, lastStatus: "error", ...entry("error", "2026-12-04T11:12:59.000Z", `Scheduled time ${next} is in the past`) })]).toEqual([next, next, next, next, next]);
  // Not missed: still to come, no next run, one begun then that ended well or badly or was cut off, one on the card alone, a task switched off, a task gone.
  expect([missed({}, [], "2026-12-04T11:14:00.000Z"), missedAt(task(), { runs: [] }, now), missed(entry("success", "2026-12-04T08:30:00.004Z")), missed(entry("success", "2026-12-04T08:29:59.998Z")),
    missed(entry("error", "2026-12-04T08:30:00.004Z", "Process was interrupted while task was running")), missed({}, [{ status: "stopped", at: "2026-12-04T08:31:00.000Z" }]), missed({ enabled: false }), missedAt(undefined, { runs: [], next }, now)]).toEqual(Array(8).fill(undefined));
});

it("at session start a missed run is kept on the card as stopped, missed, at its time, once, and stays until a later run", async () => {
  const next = "2026-12-04T08:30:00.000Z", before = { status: "success" as const, at: "2026-12-03T08:30:05.000Z" }, box = tree({ [A]: [task({ nextRunAt: "2099-12-07T08:30:00.000Z" })] });
  mkdirSync(box.tab, { recursive: true });
  writeFileSync(join(box.tab, CARD), cardText(cardOf(task({ nextRunAt: next }), { runs: [before] })!));
  const missed = { status: "stopped", at: next, missed: true }, line = (key: string): unknown => JSON.parse(new RegExp(`^${key}: (.*)$`, "m").exec(box.cards()[CARD]!)![1]!);
  // A second start, in a new process, finds the same card and adds nothing.
  for (let n = 0; n < 2; n += 1) {
    const ext = hooked(box);
    try { ext.start(); expect([line("runs"), line("last"), line("next")]).toEqual([[before, missed], missed, "2099-12-07T08:30:00.000Z"]); } finally { ext.stop(); }
  }
  const after = cardOf(task(), { runs: [missed as Run, { status: "success", at: "2026-12-07T08:30:05.000Z" }] })!;
  expect(after.last).toEqual({ status: "success", at: "2026-12-07T08:30:05.000Z" });
});

it("a missed run says that the computer was off where cx closed before it and the computer began after it; not where the close was not written, nor in a later life of the computer", () => {
  const box = tree({ [A]: [] }), boot = Date.parse("2026-12-04T12:00:00Z"), file = join(box.data, "cx-schedule-off.json"), due = ["2026-12-04T07:59:00Z", "2026-12-04T08:30:00Z", "2026-12-04T12:00:01Z"];
  mkdirSync(box.data, { recursive: true });
  expect(due.map(offBefore(box.data, boot))).toEqual([false, false, false]);
  writeFileSync(file, JSON.stringify({ closed: Date.parse("2026-12-04T08:00:00Z") }));
  expect(due.map(offBefore(box.data, boot))).toEqual([false, true, false]);
  // The next life, whose close before it was not written: what was off before is known as before, no more.
  expect([...due, "2026-12-04T15:00:00Z"].map(offBefore(box.data, boot + 86_400_000))).toEqual([false, true, false, false]);
  // cx closed and started again while the computer stayed on.
  writeFileSync(file, JSON.stringify({ closed: boot + 60_000 }));
  expect(["2026-12-04T12:00:30Z", "2026-12-04T12:01:30Z"].map(offBefore(box.data, boot))).toEqual([false, false]);
  writeFileSync(file, "{");
  expect(due.map(offBefore(box.data, boot))).toEqual([false, false, false]);
});

it("cx's close is written as its session quits, not at a reload, and a run missed since is kept on the card with it", () => {
  const box = tree({ [A]: [task({ nextRunAt: "2099-12-07T08:30:00.000Z" })] }), file = join(box.data, "cx-schedule-off.json"), next = "2026-12-04T08:30:00.000Z";
  let ext = hooked(box);
  ext.start(); ext.stop("reload");
  expect(existsSync(file)).toBe(false);
  ext = hooked(box);
  ext.start(); ext.stop("quit");
  expect(Object.keys(JSON.parse(readFileSync(file, "utf8")) as object)).toEqual(["closed"]);
  writeFileSync(file, JSON.stringify({ closed: Date.parse(next) - 60_000, began: Date.parse(next) + 60_000 }));
  writeFileSync(join(box.tab, CARD), cardText(cardOf(task({ nextRunAt: next }), { runs: [] })!));
  ext = hooked(box);
  try { ext.start(); expect(JSON.parse(/^runs: (.*)$/m.exec(box.cards()[CARD]!)![1]!)).toEqual([{ status: "stopped", at: next, missed: true, off: true }]); } finally { ext.stop(); }
});

it("a run of cx's own that the card shows at work from before this process is kept as stopped, with its time; one begun since, and a helper's, are not", () => {
  const box = tree({ [A]: [task()] }), old = "2026-12-04T08:30:00.000Z", since = new Date().toISOString();
  mkdirSync(box.tab, { recursive: true });
  const runs = (at: string, prompt: string): unknown => {
    writeFileSync(join(box.tab, CARD), cardText(cardOf(task({ prompt, nextRunAt: "2099-12-07T08:30:00.000Z", runHistory: [{ id: "h", status: "success", createdAt: at }] }), { now: { state: "running", started: at }, runs: [] })!));
    const ext = hooked(box);
    try { ext.start(); return JSON.parse(/^runs: (.*)$/m.exec(box.cards()[CARD]!)![1]!) as unknown; } finally { ext.stop(); }
  };
  expect(runs(old, "Check.")).toEqual([{ status: "stopped", at: old }]);
  expect(runs(since, "Check.")).toEqual([]);
  box.put([task({ prompt: "helper: buy-box\nCheck." })]);
  expect(runs(old, "helper: buy-box\nCheck.")).toEqual([]);
});

it("does nothing in a helper's process", () => {
  vi.stubEnv("PI_SUBAGENT_CHILD", "1");
  const on = vi.fn();
  boardCards({ on, registerCommand: () => undefined, events: { on: () => () => undefined } } as never);
  expect(on).not.toHaveBeenCalled();
});

it("a card that still holds a press from before is drawn again as the file stands: nothing is sent for it, across a stop and a start", async () => {
  const box = tree({ [A]: [task({ nextRunAt: "2099-12-07T08:30:00.000Z" })] });
  mkdirSync(box.tab, { recursive: true });
  const raw = cardText(cardOf(task({ nextRunAt: "2099-12-07T08:30:00.000Z" }))!);
  writeFileSync(join(box.tab, CARD), raw.replace(/\n---\n$/, '\npress: "run"\n---\n'));
  const sent: string[] = [];
  const ext = hooked(box, sent);
  try {
    ext.start();
    await vi.waitFor(() => expect(box.cards()[CARD]).toBe(raw));
    ext.stop();
    writeFileSync(join(box.tab, CARD), raw.replace(/\n---\n$/, '\npress: "run"\n---\n'));
    ext.start();
    await vi.waitFor(() => expect(box.cards()[CARD]).toBe(raw));
    expect(sent).toEqual([]);
  } finally {
    ext.stop();
  }
});

const FACTS = (person: string, org?: string): string => `The person in this session asks to be called "Ann". Their board directory is ${person}/.${org === undefined ? "" : `\nThey are a member of an organization, whose board every member sees and changes alike; its directory is ${org}/.`}`;

it("reads the organisation's board from its own line of the facts, and none where the person is in none", () => {
  expect(organisationDir(FACTS("/t/board/acct-a", "/t/board/org-1"))).toBe("/t/board/org-1");
  expect(organisationDir(FACTS("/t/board/acct-a"))).toBeUndefined();
  expect(organisationDir(undefined)).toBeUndefined();
});

it("a task the record gives the organisation is drawn on its board with its owner, and leaves the person's own; another's cards there are left alone", () => {
  const box = tree({});
  const org = join(box.root, "board", "org-1");
  const second = { ...task(), id: "3f1c2a9e-0000-4000-8000-000000000002", name: "Stock" };
  box.put([task({ name: "Price check" }), second]);
  const orgTab = join(org, TAB);
  mkdirSync(orgTab, { recursive: true });
  const theirs = cardText({ ...cardOf({ ...task(), id: "other-1" })!, owner: "acct-b" });
  writeFileSync(join(orgTab, "schedule-other-1.md"), theirs);
  writeFileSync(join(orgTab, "notes.md"), "mine\n");
  const organisation = { dir: org, moved: movedFile(box.data, "conversation-a") };
  vi.stubEnv("CX_PERSON_FACTS", FACTS(box.person, org));
  mirror(box.own, box.person, organisation);
  expect(Object.keys(box.cards())).toEqual([CARD, "schedule-3f1c2a9e-0000-4000-8000-000000000002.md"]);
  expect(move(box.data, "conversation-a", ID, box.person)).toBeUndefined();
  // Answered, the organisation's card stands and the person's own has gone.
  expect(Object.keys(box.cards())).toEqual(["schedule-3f1c2a9e-0000-4000-8000-000000000002.md"]);
  expect(readdirSync(orgTab)).toContain(CARD);
  expect(move(box.data, "conversation-a", ID, box.person)).toBeUndefined();
  expect(JSON.parse(readFileSync(organisation.moved, "utf8"))).toEqual([ID]);
  mirror(box.own, box.person, organisation);
  expect(Object.keys(box.cards())).toEqual(["schedule-3f1c2a9e-0000-4000-8000-000000000002.md"]);
  const there = readFileSync(join(orgTab, CARD), "utf8");
  expect(there).toBe(cardText({ ...cardOf(task({ name: "Price check" }))!, owner: "seller" }));
  expect(there).toContain('\nowner: "seller"\n');
  // The task gone from the conversation: only this person's own card leaves the organisation's tab.
  box.put([second]);
  mirror(box.own, box.person, organisation);
  expect(readdirSync(orgTab).sort()).toEqual(["notes.md", "schedule-other-1.md"]);
  expect(readFileSync(join(orgTab, "schedule-other-1.md"), "utf8")).toBe(theirs);
});

it("move refuses, as the scheduler does, a task this conversation does not hold and a person in no organisation", () => {
  const box = tree({ [A]: [task()] });
  vi.stubEnv("CX_PERSON_FACTS", FACTS(box.person, join(box.root, "board", "org-1")));
  expect(move(box.data, "conversation-a", "no-such-task", box.person)).toBe("Task not found: no-such-task");
  expect(move(box.data, "conversation-b", ID, box.person)).toBe(`Task not found: ${ID}`);
  vi.stubEnv("CX_PERSON_FACTS", FACTS(box.person));
  expect(move(box.data, "conversation-a", ID, box.person)).toBe("Not a member of an organisation.");
  expect(() => readFileSync(movedFile(box.data, "conversation-a"))).toThrow();
});

it("a move the organisation's board does not take is refused, and the task stays on the person's own board: no record, no card lost", () => {
  const box = tree({ [A]: [task({ name: "Price check" })] });
  const org = join(box.root, "board", "org-1");
  mkdirSync(org, { recursive: true });
  // The organisation's 后台任务 cannot be made: a file holds its name.
  writeFileSync(join(org, TAB), "not a tab\n");
  vi.stubEnv("CX_PERSON_FACTS", FACTS(box.person, org));
  const organisation = { dir: org, moved: movedFile(box.data, "conversation-a") };
  mirror(box.own, box.person);
  expect(Object.keys(box.cards())).toEqual([CARD]);
  expect(move(box.data, "conversation-a", ID, box.person)).toBe("The organisation's board did not take the task.");
  expect(() => readFileSync(organisation.moved)).toThrow();
  expect(Object.keys(box.cards())).toEqual([CARD]);
  expect(readFileSync(join(org, TAB), "utf8")).toBe("not a tab\n");
  // A record written before the organisation's tab stopped taking cards: the mirror leaves the person's own card where it is.
  writeFileSync(organisation.moved, JSON.stringify([ID]));
  expect(() => mirror(box.own, box.person, organisation)).toThrow();
  expect(Object.keys(box.cards())).toEqual([CARD]);
});

it("a card read back names its task and who runs it, as cx Helpers reads its helpers' tasks; any other file reads as none", () => {
  const named = cardOf(task({ prompt: "helper: buy-box\nCheck the offer." }))!;
  expect(readCard(named.file, cardText(named))).toEqual({ file: named.file, id: named.id, name: named.name, runner: "buy-box" });
  expect(readCard(named.file, cardText({ ...named, owner: "p1" }))?.owner).toBe("p1");
  expect(readCard("schedule-other.md", cardText(named))).toBeUndefined();
  expect(readCard(named.file, "no front matter")).toBeUndefined();
  expect(readCard("command-1-bg1-2.md", '---\nkind: "command"\n---\n')).toBeUndefined();
});
