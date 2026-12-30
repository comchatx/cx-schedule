import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PersistentTaskScheduler } from "@amaster.ai/pi-task-scheduler";
import { FileSchedulerLock, JsonScheduledTaskStore } from "@amaster.ai/pi-task-scheduler/stores";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import { expect, it, vi } from "vitest";
import { CHILD, conversationKey, namedHelper } from "../extensions/board-cards.js";
import { DUE, runNotice, type Due } from "../extensions/run-notice.js";
import scheduler, { AT, forHelper, RUN_ENV } from "../extensions/scheduler.js";
import { box, until } from "./box.js";
import { helperPi } from "./helper-pi.js";
import { scratch } from "./pi.js";

const CREATE = { name: "Price check", prompt: "Check the price", type: "interval", schedule: "2s" };
const LIST = { kept: "word", packages: ["npm:@amaster.ai/pi-task-scheduler@0.1.45", { source: "npm:left-pad", extensions: [] }] };
/** Each tool's answer in a pi that calls the scheduler's create and list, and the task files its scheduler holds. */
async function called(): Promise<{ readonly answers: readonly { readonly error: boolean; readonly text: string }[]; readonly files: readonly string[]; readonly list: unknown }> {
  const pi = await box([scheduler], undefined, false, [], (data) => { writeFileSync(join(data, "..", "settings.json"), JSON.stringify(LIST)); });
  try {
    pi.faux.setResponses([
      fauxAssistantMessage([fauxToolCall("scheduler_create", CREATE)], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("scheduler_list", {})], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("Noted.")]),
    ]);
    await pi.session.prompt("go");
    const answers = pi.session.messages.flatMap((one) => (one.role === "toolResult" ? [{ error: one.isError, text: one.content.map((part) => ("text" in part ? part.text : "")).join("") }] : []));
    let files: string[] = [];
    try { files = readdirSync(pi.data).filter((one) => /^tasks-.*\.json$/.test(one)); } catch { /* the scheduler wrote none */ }
    return { answers, files, list: JSON.parse(readFileSync(join(pi.data, "..", "settings.json"), "utf8")) };
  } finally {
    await pi.close();
  }
}

it("where pi loads the scheduler by its own record too, a helper's scheduler_create makes nothing and says so, with the line that makes the task its own when cx makes it", async () => {
  const run = join(scratch(), "run");
  mkdirSync(run);
  writeFileSync(join(run, "status.json"), JSON.stringify({ agent: "buy-box" }));
  vi.stubEnv(CHILD, "1");
  vi.stubEnv(RUN_ENV, run);
  const { answers, files, list } = await called();
  expect(list).toEqual(LIST);
  expect(answers.map((one) => one.error)).toEqual([true, true]);
  expect(answers[0]!.text).toMatch(/^Not made: .*`helper: buy-box`\.$/);
  expect(answers[1]!.text).toMatch(/^Not done: /);
  expect(files).toEqual([]);
}, 30_000);

it("where pi loads the scheduler by its own record too, that one stays the only one: one /cron, and it answers cx as before", async () => {
  vi.stubEnv(CHILD, undefined);
  const { answers, files, list } = await called();
  // Its record leaves the computer's list, whatever version it names; every other entry and setting stands.
  expect(list).toEqual({ kept: "word", packages: [{ source: "npm:left-pad", extensions: [] }] });
  expect(answers.map((one) => one.error)).toEqual([false, false]);
  expect(answers[1]!.text).toContain("Price check");
  expect(files).toHaveLength(1);
}, 30_000);

type Task = { id: string; name: string; prompt: string; sessionId: string; schedule: string; runCount: number; lastStatus?: string };
const tasksIn = (data: string): Task[] => { try { return readdirSync(data).filter((one) => /^tasks-.*\.json$/.test(one)).flatMap((one) => JSON.parse(readFileSync(join(data, one), "utf8")) as Task[]); } catch { return []; } };

it("where the seller switched the scheduler's own record off, it stays as it is: no scheduler is loaded, for cx or a helper, and a task due every second does not run", async () => {
  const off = { packages: [{ source: "npm:@amaster.ai/pi-task-scheduler", extensions: [], skills: [], prompts: [], themes: [] }] };
  for (const child of [undefined, "1"]) {
    vi.stubEnv(CHILD, child);
    const pi = await box([scheduler], undefined, false, [], (data, sessionId) => {
      writeFileSync(join(data, "..", "settings.json"), JSON.stringify(off));
      writeFileSync(join(data, `tasks-${conversationKey(sessionId)}.json`), JSON.stringify([{ id: "t", name: "T", prompt: "Look", type: "interval", schedule: "1s", intervalSeconds: 1, enabled: true, createdAt: "2026-12-29T00:00:00.000Z", updatedAt: "2026-12-29T00:00:00.000Z", runCount: 0, sessionId }]));
    }, false);
    try {
      await new Promise((done) => setTimeout(done, 2500));
      expect(pi.session.getAllTools().filter((one) => one.name.startsWith("scheduler_"))).toEqual([]);
      expect(pi.session.messages).toEqual([]);
      expect(tasksIn(pi.data).map((one) => [one.runCount, one.lastStatus])).toEqual([[0, undefined]]);
      expect(JSON.parse(readFileSync(join(pi.data, "..", "settings.json"), "utf8"))).toEqual(off);
    } finally {
      await pi.close();
    }
  }
}, 30_000);

it("what a task's first line cannot say is refused before anything is written, in a new task and in a change: a name it does not take, a prompt with no words", async () => {
  const dir = scratch(), file = join(dir, "tasks.json"), store = new JsonScheduledTaskStore(file);
  const own = new PersistentTaskScheduler({ store, lock: new FileSchedulerLock(join(dir, "lock")), scope: { sessionId: "s" }, runner: async () => {} });
  const task = (prompt: unknown): Record<string, unknown> => ({ name: "T", prompt, type: "cron", schedule: "0 0 1 1 *", enabled: true });
  const made = await forHelper(own, "s", { agent: "buy-box", op: "create", args: [task("Look")] }) as Task;
  const before = readFileSync(file, "utf8");
  for (const agent of ["", "_stock", "-stock", "a b", "a\nb"]) {
    await expect(forHelper(own, "s", { agent, op: "create", args: [task("Look")] }), agent).rejects.toMatchObject({ code: "helper_name" });
    expect(await forHelper(own, "s", { agent, op: "update", args: [made.id, { prompt: "Look" }] }), agent).toBeUndefined();
  }
  for (const prompt of ["", "  \n\t ", undefined, 1]) {
    await expect(forHelper(own, "s", { agent: "buy-box", op: "create", args: [task(prompt)] })).rejects.toMatchObject({ code: "prompt_required" });
    if (prompt !== undefined) await expect(forHelper(own, "s", { agent: "buy-box", op: "update", args: [made.id, { prompt, enabled: false }] })).rejects.toMatchObject({ code: "prompt_required" });
  }
  expect(readFileSync(file, "utf8")).toBe(before);
  // Whatever words are taken, the task is the helper's own, and it reads back what it wrote.
  for (const prompt of ["helper: other\nLook", "helper: other\n  ", "helper:", "\n\nLook", "helper: buy-box\r\nLook"]) {
    const { id } = await forHelper(own, "s", { agent: "buy-box", op: "create", args: [task(prompt)] }) as Task;
    expect(namedHelper((await own.get(id))?.prompt)?.agent, prompt).toBe("buy-box");
    expect(await forHelper(own, "s", { agent: "buy-box", op: "get", args: [id] }), prompt).toMatchObject({ id });
  }
});

it("a helper's own pi makes a task cx's scheduler holds: it stands once the helper has ended, runs once as that helper, and the helper deletes it; cx's own tasks go on and are not there for a helper", async () => {
  vi.stubEnv(CHILD, undefined);
  vi.stubEnv(AT, undefined);
  const due: Due[] = [];
  const taker = (pi: ExtensionAPI): void => { pi.events.on(DUE, (one) => { due.push({ ...(one as Due) }); (one as Due).taken = true; }); };
  const old = { id: "cx-own", name: "Stock", prompt: "Look at the stock", type: "cron", schedule: "0 0 1 1 *", enabled: true, createdAt: "2026-12-29T00:00:00.000Z", updatedAt: "2026-12-29T00:00:00.000Z", runCount: 3, runHistory: [] };
  let session = "";
  const cx = await box([scheduler, runNotice, taker], undefined, false, [], (data, sessionId) => {
    session = sessionId;
    // The file all conversations once shared, from which a conversation with none of its own takes its tasks.
    writeFileSync(join(data, "tasks.json"), JSON.stringify([{ ...old, sessionId }, { ...old, id: "another's", sessionId: "another" }]));
  }, false);
  try {
    expect(cx.errors).toEqual([]);
    const made = await helperPi("buy-box", () => [
      ["scheduler_create", { name: "Once", prompt: "Look once", type: "once", schedule: new Date(Date.now() + 6000).toISOString() }],
      ["scheduler_create", { name: "Yearly", prompt: "helper: other\nLook yearly", type: "cron", schedule: "0 0 1 1 *" }],
      ["scheduler_list", {}],
      ["scheduler_get", { taskId: "cx-own" }],
      ["scheduler_update", { taskId: "cx-own", enabled: false }],
      ["scheduler_run_now", { taskId: "cx-own" }],
      ["scheduler_delete", { taskId: "cx-own" }],
      ["scheduler_create", { name: "Bad", prompt: "x", type: "cron", schedule: "nonsense" }],
    ]);
    // The helper's process is gone. Its two tasks are in cx's file, in its name; cx's own is as it was.
    const stand = tasksIn(cx.data).filter((one) => one.sessionId === session);
    expect(stand.map((one) => [one.name, one.prompt, one.schedule === old.schedule, one.runCount])).toEqual([
      ["Stock", "Look at the stock", true, 3], ["Once", "helper: buy-box\nLook once", false, 0], ["Yearly", "helper: buy-box\nLook yearly", true, 0]]);
    expect(stand[0]!.id).toBe("cx-own");
    expect(made[2]).toContain("Look once");
    expect(made[2]).toContain("Look yearly");
    expect(made[2]).not.toMatch(/helper: |Look at the stock/);
    for (const answer of made.slice(3, 7)) expect(answer).toContain("Task not found: cx-own");
    expect(made[7]).toContain("Cron schedule must have 5 or 6 fields");
    cx.faux.setResponses([fauxAssistantMessage([fauxToolCall("scheduler_list", {})], { stopReason: "toolUse" }), fauxAssistantMessage([fauxText("Noted.")])]);
    await cx.session.prompt("go");
    expect(JSON.stringify(cx.session.messages)).toMatch(/Look at the stock.*Look once.*Look yearly/);
    const once = stand[1]!, yearly = stand[2]!;
    await vi.waitFor(() => { expect(due).toHaveLength(1); }, { timeout: 15_000 });
    expect(due[0]).toMatchObject({ key: once.id, name: "Once", prompt: "helper: buy-box\nLook once" });
    await until(() => tasksIn(cx.data).find((one) => one.id === once.id)?.lastStatus === "success" || undefined, "the run's end");
    const [, changed, gone, left] = await helperPi("buy-box", () => [["scheduler_run_now", { taskId: yearly.id }], ["scheduler_update", { taskId: yearly.id, prompt: "Look anew" }], ["scheduler_delete", { taskId: yearly.id }], ["scheduler_list", {}]]);
    expect(changed).toContain("Yearly");
    expect(gone).toContain(`Deleted task: ${yearly.id}`);
    expect(left).not.toContain("Yearly");
    // Refused in words, with nothing written: a prompt with no words, and a helper whose name a task cannot carry.
    const still = readFileSync(join(cx.data, `tasks-${conversationKey(session)}.json`), "utf8");
    const [blank] = await helperPi("buy-box", () => [["scheduler_create", { name: "Blank", prompt: "  ", type: "cron", schedule: "0 0 1 1 *" }]]);
    expect(blank).toContain("Nothing was written: the prompt has no words.");
    const [unnamed, none] = await helperPi("_stock", () => [["scheduler_create", { name: "Unnamed", prompt: "Look", type: "cron", schedule: "0 0 1 1 *" }], ["scheduler_list", {}]]);
    expect(unnamed).toContain("Nothing was written: a helper's scheduled task carries the helper's name");
    expect(none).not.toContain("Look");
    expect(readFileSync(join(cx.data, `tasks-${conversationKey(session)}.json`), "utf8")).toBe(still);
    // Another helper sees none of them.
    const [others] = await helperPi("ads", () => [["scheduler_list", {}]]);
    expect(others).not.toContain("Look");
    expect(due.map((one) => one.name)).toEqual(["Once", "Yearly"]);
    expect(tasksIn(cx.data).filter((one) => one.sessionId === session).map((one) => [one.id, one.runCount])).toEqual([["cx-own", 3], [once.id, 1]]);
  } finally {
    await cx.close();
  }
  // cx's pi closed: a helper still at work is told its call did not reach the scheduler, and nothing is made.
  const [late] = await helperPi("buy-box", () => [["scheduler_create", { name: "Late", prompt: "x", type: "cron", schedule: "0 0 1 1 *" }]]);
  expect(late).not.toContain("Late");
  expect(tasksIn(cx.data).some((one) => one.name === "Late")).toBe(false);
}, 120_000);
