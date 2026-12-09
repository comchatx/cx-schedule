import { chmodSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { boardCards, cardOf, cardText, conversationKey, dataDirOf, helperCardOf, helperCards, mirror, move, movedFile, organisationDir, schedulesDir, TAB, tasksFile } from "../extensions/board-cards.js";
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
it("reads each row of the sheet's table from the task as the scheduler stores it, and nothing else", () => {
  expect(cardOf(task({ lastStatus: "success", lastRunAt: "2026-12-03T08:30:02.000Z" }))).toEqual({
    file: CARD, id: ID, name: "Check the price of my top listing", schedule: { type: "cron", expr: "30 8 * * 1-5" }, enabled: true,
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
  boardCards({ sendUserMessage: send, sendMessage: send, on: (name: string, hook: (event: unknown, ctx: unknown) => void) => hooks.set(name, hook), registerCommand: () => undefined } as never);
  return {
    start: (sessionId = "conversation-a") => hooks.get("session_start")!({}, { cwd: box.root, sessionManager: { getSessionId: () => sessionId, getSessionFile: () => undefined } }),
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

it("does nothing in a helper's process", () => {
  vi.stubEnv("PI_SUBAGENT_CHILD", "1");
  const on = vi.fn();
  boardCards({ on, registerCommand: () => undefined } as never);
  expect(on).not.toHaveBeenCalled();
});

it("a card that still holds a press from before is drawn again as the file stands: nothing is sent for it, across a stop and a start", async () => {
  const box = tree({ [A]: [task()] });
  mkdirSync(box.tab, { recursive: true });
  const raw = cardText(cardOf(task())!);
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

/** A schedule as pi-subagents keeps it (`.pi/subagents/schedules/<id>/schedule.json`), bound to the conversation whose session file it names. */
const helperSchedule = (id: string, more: Record<string, unknown> = {}) => ({
  schemaVersion: 1, id, name: "Buy Box check", cwd: "/tenant",
  trigger: { kind: "calendar", every: "day", at: "09:00", timezone: "Asia/Shanghai", nextLocalDate: "2026-12-04", nextRunAt: "2026-12-04T01:00:00.000Z" },
  target: { workflowScript: "return runs.run(\"main\", { agent: \"buy-box\", task: \"Check\" });", args: {} },
  overlap: "skip", catchUp: "latest", paused: false, sessionOnly: true, ownerSessionFile: "/tenant/.pi/sessions/a.jsonl", quiet: true, createdAt: T, updatedAt: T, ...more,
});
const put = (root: string, id: string, schedule: unknown, runs: unknown[] = []): void => {
  mkdirSync(join(root, id), { recursive: true });
  writeFileSync(join(root, id, "schedule.json"), JSON.stringify(schedule));
  writeFileSync(join(root, id, "history.json"), JSON.stringify({ schemaVersion: 1, runs }));
};

it("reads a helper's schedule as pi-subagents keeps it: its name, its trigger as stored, on or paused, its next run, and its runs as a task's", () => {
  const runs = [
    { id: "r4", state: "running", plannedAt: "2026-12-03T01:00:00.000Z", startedAt: "2026-12-03T01:00:01.000Z" },
    { id: "r3", state: "missed", plannedAt: "2026-12-02T01:00:00.000Z" },
    { id: "r2", state: "failed_launch", plannedAt: "2026-12-01T01:00:00.000Z" },
    { id: "r1", state: "completed", plannedAt: "2026-11-30T01:00:00.000Z", startedAt: "2026-11-30T01:00:02.000Z" },
    { id: "r0", state: "skipped", plannedAt: "2026-11-29T01:00:00.000Z" },
  ];
  expect(helperCardOf(helperSchedule("buy-box"), runs)).toEqual({
    file: "helper-schedule-buy-box.md", id: "buy-box", name: "Buy Box check",
    schedule: { type: "calendar", expr: "every day at 09:00 Asia/Shanghai", every: "day", at: "09:00", timezone: "Asia/Shanghai" },
    enabled: true, next: "2026-12-04T01:00:00.000Z", last: { status: "running", at: "2026-12-03T01:00:01.000Z" },
    // A skipped and a missed time are not runs; a launch that failed has no start, so its planned time stands.
    runs: [{ status: "success", at: "2026-11-30T01:00:02.000Z" }, { status: "error", at: "2026-12-01T01:00:00.000Z" }, { status: "running", at: "2026-12-03T01:00:01.000Z" }],
  });
  expect(helperCardOf(helperSchedule("w", { trigger: { kind: "calendar", every: "week", on: ["mon", "fri"], at: "08:30", timezone: "UTC", nextRunAt: T } }), [])!.schedule)
    .toEqual({ type: "calendar", expr: "every week (mon, fri) at 08:30 UTC", every: "week", at: "08:30", on: ["mon", "fri"], timezone: "UTC" });
  expect(helperCardOf(helperSchedule("i", { trigger: { kind: "interval", every: "2h", everyMs: 7_200_000, anchorAt: T, nextRunAt: T } }), [])!.schedule).toEqual({ type: "interval", expr: "2h" });
  expect(helperCardOf(helperSchedule("o", { trigger: { kind: "once", at: "+30m", nextRunAt: T } }), [])!.schedule).toEqual({ type: "once", expr: "+30m" });
  // Paused, it has no next run; with no name, its id.
  expect(helperCardOf(helperSchedule("p", { paused: true, name: " " }), [])).toMatchObject({ name: "p", enabled: false });
  expect(helperCardOf(helperSchedule("p", { paused: true }), [])).not.toHaveProperty("next");
  // At most 25 runs, the newest, the oldest first.
  const many = Array.from({ length: 30 }, (_, n) => ({ state: "completed", startedAt: new Date(Date.UTC(2026, 10, 30 - n)).toISOString() }));
  const kept = helperCardOf(helperSchedule("m"), many)!.runs;
  expect(kept).toHaveLength(25);
  expect(kept.at(-1)!.at).toBe(many[0]!.startedAt);
  expect(helperCardOf(helperSchedule("../x"), [])).toBeUndefined();
});

it("lists only the helpers' schedules this conversation made: a schedule of the whole project, or another conversation's, has no card", () => {
  const root = schedulesDir(scratch());
  put(root, "mine", helperSchedule("mine"));
  put(root, "project", helperSchedule("project", { sessionOnly: undefined, ownerSessionFile: undefined }));
  put(root, "other", helperSchedule("other", { ownerSessionFile: "/tenant/.pi/sessions/b.jsonl" }));
  mkdirSync(join(root, "broken"));
  writeFileSync(join(root, "broken", "schedule.json"), "{");
  expect(helperCards(root, "/tenant/.pi/sessions/a.jsonl").map((one) => one.id)).toEqual(["mine"]);
  expect(helperCards(join(root, "none"), "/tenant/.pi/sessions/a.jsonl")).toEqual([]);
});

it("the mirror draws this conversation's helpers' schedules beside its tasks on the person's own tab, and removes one that is gone", () => {
  const t = tree({ [A]: [task()] });
  const root = schedulesDir(t.root);
  put(root, "buy-box", helperSchedule("buy-box"));
  mkdirSync(t.tab, { recursive: true });
  writeFileSync(join(t.tab, "command-1.md"), "another package's");
  mirror(t.own, t.person, undefined, { root, session: "/tenant/.pi/sessions/a.jsonl" });
  expect(Object.keys(t.cards())).toEqual(["command-1.md", "helper-schedule-buy-box.md", CARD]);
  expect(t.cards()["helper-schedule-buy-box.md"]).toBe(cardText(helperCardOf(helperSchedule("buy-box"), [])!));
  put(root, "buy-box", helperSchedule("buy-box", { paused: true }));
  mirror(t.own, t.person, undefined, { root, session: "/tenant/.pi/sessions/a.jsonl" });
  expect(t.cards()["helper-schedule-buy-box.md"]).toContain("enabled: false");
  // Without a session file, or once the schedule is deleted, its card goes; the tab's other files stay.
  mirror(t.own, t.person);
  expect(Object.keys(t.cards())).toEqual(["command-1.md", CARD]);
});
