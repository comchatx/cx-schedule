import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FileSchedulerLock, JsonScheduledTaskStore, PersistentTaskScheduler } from "@amaster.ai/pi-task-scheduler";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { afterEach, expect, it, vi } from "vitest";
import { CHILD } from "../extensions/board-cards.js";
import scheduler, { AT, RUN_ENV } from "../extensions/scheduler.js";
import { box, until } from "./box.js";
import { scratch } from "./pi.js";

type Box = Awaited<ReturnType<typeof box>>;
type Call = readonly [tool: string, args: Parameters<typeof fauxToolCall>[1]];
type Answer = { readonly error: boolean; readonly text: string };

const CREATE = { name: "Price check", prompt: "Check the price", type: "cron", schedule: "0 9 * * *" };
/** The scheduler before 0.1.51, which asks nobody for settings. */
const older = (pi: ExtensionAPI): ExtensionAPI => Object.create(pi, { events: { value: { ...pi.events, on: pi.events.on.bind(pi.events), emit: (name: string, given: unknown) => { if (!name.endsWith(":configure")) pi.events.emit(name, given); } } } }) as ExtensionAPI;

/** Each tool's answer, called one after another by the scripted model. */
async function call(pi: Box, ...calls: readonly Call[]): Promise<readonly Answer[]> {
  const before = pi.session.messages.length;
  pi.faux.setResponses([...calls.map(([tool, args]) => fauxAssistantMessage([fauxToolCall(tool, args)], { stopReason: "toolUse" })), fauxAssistantMessage([fauxText("Noted.")])]);
  await pi.session.prompt("go");
  return pi.session.messages.slice(before).flatMap((one) => (one.role === "toolResult" ? [{ error: one.isError, text: one.content.map((part) => ("text" in part ? part.text : "")).join("") }] : []));
}

/** The tasks as the files in a scheduler's folder hold them. */
function held(pi: Box): readonly { readonly id: string; readonly name: string; readonly prompt: string; readonly schedule: string; readonly sessionId: string; readonly enabled: boolean }[] {
  try { return readdirSync(pi.data).filter((one) => /^tasks-.*\.json$/.test(one)).flatMap((one) => JSON.parse(readFileSync(join(pi.data, one), "utf8")) as []); } catch { return []; }
}

/** The pi of the helper `buy-box`, as cx Helpers starts it: with cx's environment as it stands. */
async function helper(wrap?: (pi: ExtensionAPI) => ExtensionAPI): Promise<Box> {
  const run = join(scratch(), "run");
  mkdirSync(run);
  writeFileSync(join(run, "status.json"), JSON.stringify({ agent: "buy-box" }));
  vi.stubEnv(CHILD, "1");
  vi.stubEnv(RUN_ENV, run);
  return await box([scheduler], wrap);
}

const open: Box[] = [];
const kept = async (one: Promise<Box>): Promise<Box> => { const pi = await one; open.push(pi); return pi; };
afterEach(async () => { for (const one of open.splice(0).reverse()) await one.close(); delete process.env[AT]; });

it("gives a helper cx's scheduler for its own tasks: it makes, sees, changes, switches off and deletes them, and cx's scheduler holds them, named for it", async () => {
  vi.stubEnv(CHILD, undefined);
  const cx = await kept(box([scheduler]));
  await call(cx, ["scheduler_create", { ...CREATE, name: "Cx's own", prompt: "Look at the stock" }]);
  const mine = await kept(helper());
  expect((await call(mine, ["scheduler_create", CREATE])).map((one) => one.error)).toEqual([false]);
  const made = held(cx).find((one) => one.name === "Price check")!, own = held(cx).find((one) => one.name === "Cx's own")!;
  expect(made).toMatchObject({ prompt: "helper: buy-box\nCheck the price", sessionId: own.sessionId });
  expect(held(mine)).toEqual([]);

  // The line that names it is not told to it, and no other task is there for it.
  const [listed, got, changed, others, deletes, off] = await call(mine, ["scheduler_list", {}], ["scheduler_get", { taskId: made.id }],
    ["scheduler_update", { taskId: made.id, prompt: "Check the price twice", schedule: "0 10 * * *" }], ["scheduler_get", { taskId: own.id }], ["scheduler_delete", { taskId: own.id }], ["scheduler_update", { taskId: made.id, enabled: false }]);
  expect(listed!.text).toContain("Price check");
  expect(listed!.text).not.toContain("Cx's own");
  expect(got!.text).toContain("Check the price");
  expect(got!.text).not.toContain("helper: buy-box");
  expect([changed!.error, off!.error]).toEqual([false, false]);
  for (const one of [others!, deletes!]) expect(one.text).toContain("not found");
  expect(held(cx).find((one) => one.id === made.id)).toMatchObject({ prompt: "helper: buy-box\nCheck the price twice", schedule: "0 10 * * *", enabled: false });

  // cx sees the task as it stands in the file, and one the helper deleted is gone for cx too.
  expect((await call(cx, ["scheduler_list", {}]))[0]!.text).toContain("Price check");
  expect((await call(mine, ["scheduler_delete", { taskId: made.id }]))[0]!.error).toBe(false);
  expect(held(cx).map((one) => one.name)).toEqual(["Cx's own"]);
}, 60_000);

/** cx's own hand on its tasks file, from another process as it were. */
const hand = (cx: Box): PersistentTaskScheduler => {
  const { sessionId } = held(cx)[0]!, file = join(cx.data, readdirSync(cx.data).find((one) => /^tasks-.*\.json$/.test(one))!);
  return new PersistentTaskScheduler({ store: new JsonScheduledTaskStore(file), lock: new FileSchedulerLock(join(cx.data, "hand.lock")), scope: { sessionId }, runner: async () => {} });
};

it.each([["scheduler_update", { enabled: false }], ["scheduler_delete", {}]] as const)("leaves a task alone that cx gave to another helper while this one's %s was under way", async (tool, args) => {
  vi.stubEnv(CHILD, undefined);
  const cx = await kept(box([scheduler]));
  const mine = await kept(helper());
  await call(mine, ["scheduler_create", CREATE]);
  const { id } = held(cx)[0]!, other = hand(cx), proto = JsonScheduledTaskStore.prototype;
  let given = false;
  const give = async (): Promise<void> => { if (given) return; given = true; await other.update(id, { prompt: "helper: beta\nAnother's work" }); };
  // Given away after the helper's store read the row, or right before it takes the lock, whichever comes first.
  const { get, modify } = proto;
  vi.spyOn(proto, "get").mockImplementation(async function (this: JsonScheduledTaskStore, ...asked) { const row = await get.apply(this, asked); await give(); return row; });
  vi.spyOn(proto, "modify").mockImplementation(async function (this: JsonScheduledTaskStore, ...asked) { await give(); return await modify.apply(this, asked); });
  const [answer] = await call(mine, [tool, { taskId: id, ...args }]);
  vi.restoreAllMocks();
  expect(given).toBe(true);
  expect(answer!.text).toContain("not found");
  expect(held(cx)).toEqual([expect.objectContaining({ id, enabled: true, prompt: "helper: beta\nAnother's work" })]);
}, 60_000);

it("deletes its task whole: cx, coming between, finds it gone and cannot give it to another", async () => {
  vi.stubEnv(CHILD, undefined);
  const cx = await kept(box([scheduler]));
  const mine = await kept(helper());
  await call(mine, ["scheduler_create", CREATE]);
  const { id } = held(cx)[0]!, other = hand(cx), proto = JsonScheduledTaskStore.prototype, remove = proto.delete;
  let late: unknown = "not asked";
  vi.spyOn(proto, "delete").mockImplementation(async function (this: JsonScheduledTaskStore, ...asked) { late = await other.update(id, { prompt: "helper: beta\nAnother's work" }); return await remove.apply(this, asked); });
  const [answer] = await call(mine, ["scheduler_delete", { taskId: id }]);
  vi.restoreAllMocks();
  expect([late, answer!.error, held(cx)]).toEqual([undefined, false, []]);
}, 60_000);

it("runs a task a helper made in cx's scheduler, once, though the helper is gone by then", async () => {
  vi.stubEnv(CHILD, undefined);
  const due: string[] = [];
  const cx = await kept(box([scheduler, (pi) => { pi.on("input", ({ text }) => { if (text.includes("Look now")) { due.push(text); return { action: "handled" }; } return undefined; }); }]));
  const mine = await helper();
  await call(mine, ["scheduler_create", { name: "Soon", prompt: "Look now", type: "once", schedule: new Date(Date.now() + 4000).toISOString() }]);
  await mine.close();
  await until(() => due[0], "the task's run");
  expect(due).toEqual([expect.stringContaining("helper: buy-box\nLook now")]);
  await until(() => held(cx).find((one) => one.name === "Soon" && !one.enabled), "the task switched off once it ran");
}, 60_000);

it("refuses a helper a run at once, and a prompt with no words", async () => {
  vi.stubEnv(CHILD, undefined);
  const cx = await kept(box([scheduler]));
  const mine = await kept(helper());
  await call(mine, ["scheduler_create", CREATE]);
  const id = held(cx)[0]!.id;
  const [now, empty] = await call(mine, ["scheduler_run_now", { taskId: id }], ["scheduler_update", { taskId: id, prompt: "  " }]);
  expect(now).toMatchObject({ error: true, text: expect.stringMatching(/^Not run: .*Only cx can run one at once\.$/) as unknown });
  expect(empty).toEqual({ error: true, text: "Nothing was written: the prompt has no words." });
  expect(held(cx)[0]!.prompt).toBe("helper: buy-box\nCheck the price");
}, 60_000);

it.each([
  ["cx's scheduler is an older one", older, undefined],
  ["the helper's is", undefined, older],
])("makes nothing for a helper, and says so with the line that makes the task its own when cx makes it, where %s", async (_, cxs, helpers) => {
  vi.stubEnv(CHILD, undefined);
  const cx = await kept(box([scheduler], cxs));
  const mine = await kept(helper(helpers));
  const answers = await call(mine, ["scheduler_create", CREATE], ["scheduler_list", {}]);
  expect(answers.map((one) => one.error)).toEqual([true, true]);
  expect(answers[0]!.text).toMatch(/^Not made: .*`helper: buy-box`\.$/);
  expect(answers[1]!.text).toMatch(/^Not done: /);
  expect([...held(cx), ...held(mine)]).toEqual([]);
}, 60_000);

it("leaves cx's own scheduler as it was", async () => {
  vi.stubEnv(CHILD, undefined);
  const cx = await kept(box([scheduler]));
  const answers = await call(cx, ["scheduler_create", CREATE], ["scheduler_list", {}]);
  expect(answers.map((one) => one.error)).toEqual([false, false]);
  expect(answers[1]!.text).toContain("Price check");
  expect(held(cx)[0]!.prompt).toBe("Check the price");
}, 60_000);
