import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { expect, it, vi } from "vitest";
import { boardCards, RUN_STATE } from "../extensions/board-cards.js";
import { DUE, RUN_TYPE, runNotice } from "../extensions/run-notice.js";
import { box, until, users } from "./box.js";

const PROMPT = "Check my top listing's price";
const SKILL = readFileSync(new URL("../skills/cx-schedule/SKILL.md", import.meta.url), "utf8");
type Said = { role: string; customType?: string; content?: unknown };

/** A conversation in which cx made one task by the scheduler's own tool; its id, from the scheduler's file. */
async function withTask(pi: Awaited<ReturnType<typeof box>>): Promise<string> {
  pi.faux.setResponses([
    fauxAssistantMessage([fauxToolCall("scheduler_create", { name: "Price check", prompt: PROMPT, type: "cron", schedule: "30 8 * * 1-5" })], { stopReason: "toolUse" }),
    fauxAssistantMessage([fauxText("Set.")]),
  ]);
  await pi.session.prompt("check my price every weekday at 8:30");
  const file = readdirSync(pi.data).find((one) => /^tasks-[0-9a-f]{64}\.json$/.test(one))!;
  return (JSON.parse(readFileSync(join(pi.data, file), "utf8")) as { id: string }[])[0]!.id;
}
/** The scheduler's record of a run, which it saves after handing the prompt over: a test ends once its writes have. */
const recorded = (pi: Awaited<ReturnType<typeof box>>) => until(() => {
  const file = readdirSync(pi.data).find((one) => /^tasks-[0-9a-f]{64}\.json$/.test(one));
  const text = file === undefined ? "" : readFileSync(join(pi.data, file), "utf8");
  return text.includes('"lastStatus": "success"') && !text.includes('"lastStatus": "running"') ? true : undefined;
}, "the run recorded");
const answered = (pi: Awaited<ReturnType<typeof box>>, words: string) =>
  until(() => ((pi.session.messages as readonly Said[]).some((one) => one.role === "assistant" && JSON.stringify(one.content).includes(words)) ? true : undefined), `cx's answer "${words}"`);

it("a scheduled run reaches cx as the package's notice under its heading, not as the seller's message, and cx answers it", async () => {
  const pi = await box([runNotice]);
  try {
    const id = await withTask(pi);
    pi.faux.setResponses([fauxAssistantMessage([fauxText("$19.99, unchanged.")])]);
    await pi.session.prompt(`/cron run ${id}`);
    await answered(pi, "$19.99, unchanged.");
    const said = pi.session.messages as readonly Said[];
    expect(said.filter((one) => one.role === "custom").map((one) => [one.customType, one.content])).toEqual([[RUN_TYPE, PROMPT]]);
    expect(users(pi.session)).toEqual(["check my price every weekday at 8:30"]);
    await recorded(pi);
  } finally {
    await pi.close();
  }
}, 30_000);

it("the same words typed by the seller stay the seller's", async () => {
  const pi = await box([runNotice]);
  try {
    await withTask(pi);
    pi.faux.setResponses([fauxAssistantMessage([fauxText("Checking now.")])]);
    await pi.session.prompt(PROMPT);
    expect(users(pi.session)).toEqual(["check my price every weekday at 8:30", PROMPT]);
    expect((pi.session.messages as readonly Said[]).filter((one) => one.role === "custom")).toEqual([]);
  } finally {
    await pi.close();
  }
}, 30_000);

it("a run in a helper's process is left as the scheduler sends it", async () => {
  vi.stubEnv("PI_SUBAGENT_CHILD", "1");
  const pi = await box([runNotice]);
  try {
    const id = await withTask(pi);
    pi.faux.setResponses([fauxAssistantMessage([fauxText("Done there.")])]);
    await pi.session.prompt(`/cron run ${id}`);
    await answered(pi, "Done there.");
    await recorded(pi);
    expect(users(pi.session)).toEqual(["check my price every weekday at 8:30", PROMPT]);
    expect((pi.session.messages as readonly Said[]).filter((one) => one.role === "custom")).toEqual([]);
  } finally {
    await pi.close();
  }
}, 30_000);

const NAMED = "helper: buy-box\nBuy Box check of B0EXAMPLE1.";
/** A conversation in which cx made one task naming a helper on its prompt's first line; its id. */
async function withNamedTask(pi: Awaited<ReturnType<typeof box>>): Promise<string> {
  pi.faux.setResponses([
    fauxAssistantMessage([fauxToolCall("scheduler_create", { name: "Buy Box guard", prompt: NAMED, type: "interval", schedule: "1h" })], { stopReason: "toolUse" }),
    fauxAssistantMessage([fauxText("Set.")]),
  ]);
  await pi.session.prompt("guard B0EXAMPLE1's Buy Box every hour");
  const file = readdirSync(pi.data).find((one) => /^tasks-[0-9a-f]{64}\.json$/.test(one))!;
  return (JSON.parse(readFileSync(join(pi.data, file), "utf8")) as { id: string }[])[0]!.id;
}
/** A package that runs helpers, as this package meets it on the bus: each due task it knows taken and noted. */
const helpers = (got: Record<string, unknown>[]) => (pi: ExtensionAPI): void => {
  pi.events.on(DUE, (data) => { const due = data as Record<string, unknown>; if (due["version"] !== 1) return; due["taken"] = { by: "stand-in" }; got.push({ ...due }); });
};
const assistants = (pi: Awaited<ReturnType<typeof box>>): number => (pi.session.messages as readonly Said[]).filter((one) => one.role === "assistant").length;

it("a run whose prompt names a helper is said due on this package's own event, whole, with its key and name, and a taker runs it with no turn of cx's", async () => {
  const got: Record<string, unknown>[] = [];
  const pi = await box([runNotice, helpers(got)]);
  try {
    const id = await withNamedTask(pi);
    const before = assistants(pi);
    await pi.session.prompt(`/cron run ${id}`);
    await until(() => (got.length > 0 ? true : undefined), "the helper's request");
    await recorded(pi);
    await new Promise((done) => setTimeout(done, 300));
    expect(got).toEqual([{ version: 1, key: id, prompt: NAMED, name: "Buy Box guard", taken: { by: "stand-in" } }]);
    expect(assistants(pi)).toBe(before);
    expect((pi.session.messages as readonly Said[]).filter((one) => one.role === "custom")).toEqual([]);
    expect(users(pi.session)).toEqual(["guard B0EXAMPLE1's Buy Box every hour"]);
    expect(SKILL).toContain("Where an installed plugin runs helpers, each run of such a task goes to that helper as its job, the task's name the job's title, and cx takes no turn to start it.");
    expect(SKILL).not.toMatch(/cx-subagents|cx-schedule:due|:v1/);
  } finally {
    await pi.close();
  }
}, 30_000);

/** A package that listens only to the name this package said before 0.11.0, as cx Helpers before 0.19.0 does: it takes what it hears there. */
const helpersBefore = (got: Record<string, unknown>[]) => (pi: ExtensionAPI): void => {
  pi.events.on("cx-subagents:run:v1", (data) => { const request = data as Record<string, unknown>; request["taken"] = true; got.push({ ...request }); });
};

/** The named task run once, with nobody to take it: cx is given nothing and takes no turn, and the task is still on for its next time. */
async function untaken(pi: Awaited<ReturnType<typeof box>>): Promise<string> {
  const id = await withNamedTask(pi);
  const before = assistants(pi);
  await pi.session.prompt(`/cron run ${id}`);
  await recorded(pi);
  await new Promise((done) => setTimeout(done, 300));
  expect(assistants(pi)).toBe(before);
  expect((pi.session.messages as readonly Said[]).filter((one) => one.role === "custom")).toEqual([]);
  expect(users(pi.session)).toEqual(["guard B0EXAMPLE1's Buy Box every hour"]);
  const file = readdirSync(pi.data).find((one) => /^tasks-[0-9a-f]{64}\.json$/.test(one))!;
  expect((JSON.parse(readFileSync(join(pi.data, file), "utf8")) as unknown[])[0]).toMatchObject({ id, enabled: true, nextRunAt: expect.any(String) });
  return id;
}

it("a run whose prompt names a helper does not run, and cx is not woken, where the only package that runs helpers listens to the name said before or knows another version", async () => {
  const got: Record<string, unknown>[] = [];
  const later: Record<string, unknown>[] = [];
  const pi = await box([runNotice, helpersBefore(got), (one: ExtensionAPI) => { one.events.on(DUE, (data) => { const due = data as Record<string, unknown>; later.push({ ...due }); if (due["version"] === 2) due["taken"] = { by: "later" }; }); }]);
  try {
    const id = await untaken(pi);
    expect(got).toEqual([]);
    expect(later.map((one) => [one["version"], one["key"], one["taken"]])).toEqual([[1, id, undefined]]);
  } finally {
    await pi.close();
  }
}, 30_000);

it("with no package that runs helpers, a run whose prompt names a helper does not run, and cx is not woken", async () => {
  const pi = await box([runNotice]);
  try {
    await untaken(pi);
    expect(SKILL).toContain("Where none is installed and on, such a run does not take place and cx is not woken for it; the task stays, and a `once` is spent.");
  } finally {
    await pi.close();
  }
}, 30_000);

it("the same words not from this conversation's task stay where they were sent: no helper is asked", async () => {
  const got: Record<string, unknown>[] = [];
  const pi = await box([runNotice, helpers(got)]);
  try {
    await withNamedTask(pi);
    pi.faux.setResponses([fauxAssistantMessage([fauxText("Read it.")])]);
    await pi.session.prompt(NAMED);
    expect(got).toEqual([]);
    expect(users(pi.session)).toEqual(["guard B0EXAMPLE1's Buy Box every hour", NAMED]);
  } finally {
    await pi.close();
  }
}, 30_000);

/** A taker's line for one helper as this package meets it: the first job taken runs, the rest wait, and `finish` ends the running one and starts the next. */
function line() {
  const waiting: string[] = [];
  let running: { key: string; started: number } | undefined;
  let bus: ExtensionAPI["events"] | undefined;
  const say = (key: string, state: string, at: number, started?: number): void => { bus!.emit(RUN_STATE, { version: 1, key, by: "buy-box", state, at, ...(started === undefined ? {} : { started }) }); };
  const take = (key: string): void => { running = { key, started: Date.now() }; say(key, "running", running.started); };
  return {
    extension: (pi: ExtensionAPI): void => {
      bus = pi.events;
      pi.events.on(DUE, (data) => {
        const request = data as Record<string, unknown>;
        request["taken"] = { by: "buy-box" };
        const key = String(request["key"]);
        // One occurrence of a task at a time, as the taker keeps it: one waiting or at work stands, and nothing new is said.
        if (running?.key === key || waiting.includes(key)) return;
        if (running === undefined) { say(key, "waiting", Date.now()); take(key); } else { waiting.push(key); say(key, "waiting", Date.now()); }
      });
    },
    finish: (): void => { const ended = running!; running = undefined; say(ended.key, "done", Date.now(), ended.started); const next = waiting.shift(); if (next !== undefined) take(next); },
  };
}

it("a helper's facts said alone on this package's state channel, as at a taker's start, are written on its tasks' cards before any run, and follow a rename", async () => {
  let bus: ExtensionAPI["events"] | undefined;
  const pi = await box([runNotice, boardCards, (one: ExtensionAPI) => { bus = one.events; }]);
  try {
    pi.faux.setResponses([
      fauxAssistantMessage([fauxToolCall("scheduler_create", { name: "Guard A", prompt: "helper: buy-box\nBuy Box check of B0A.", type: "interval", schedule: "1h" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("Set.")]),
    ]);
    await pi.session.prompt("guard B0A every hour");
    const whoOf = (): string | undefined => { const card = Object.entries(pi.cards()).find(([name]) => name.startsWith("schedule-"))?.[1]; return card === undefined ? undefined : /^who: (.+)$/m.exec(card)?.[1] ?? ""; };
    await until(() => (whoOf() === "" ? true : undefined), "the card, with no face");
    bus!.emit(RUN_STATE, { version: 1, by: "buy-box", helper: { title: { zh: "购物车守护", en: "Buy Box guard" }, face: 4 } });
    await until(() => (whoOf() === '{"title":{"zh":"购物车守护","en":"Buy Box guard"},"face":4}' ? true : undefined), "the face written");
    bus!.emit(RUN_STATE, { version: 1, by: "buy-box", helper: { title: { zh: "购物车守护", en: "Featured offer" }, face: 4 } });
    await until(() => (whoOf() === '{"title":{"zh":"购物车守护","en":"Featured offer"},"face":4}' ? true : undefined), "the new title written");
  } finally {
    await pi.close();
  }
}, 30_000);

it("three named runs due together at a cx-subagents before 0.22.0: the two waiting in its line are held as running, each until its end", async () => {
  const helper = line();
  const pi = await box([runNotice, boardCards, helper.extension]);
  try {
    pi.faux.setResponses(["A", "B", "C"].flatMap((one) => [
      fauxAssistantMessage([fauxToolCall("scheduler_create", { name: `Guard ${one}`, prompt: `helper: buy-box\nBuy Box check of B0${one}.`, type: "interval", schedule: "1h" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("Set.")]),
    ]));
    for (const one of ["A", "B", "C"]) await pi.session.prompt(`guard B0${one} every hour`);
    const file = readdirSync(pi.data).find((one) => /^tasks-[0-9a-f]{64}\.json$/.test(one))!;
    const ids = (JSON.parse(readFileSync(join(pi.data, file), "utf8")) as { id: string; name: string }[]).map((one) => one.id);
    for (const id of ids) await pi.session.prompt(`/cron run ${id}`);
    const helperOf = (id: string): { state?: string } | undefined => {
      const body = pi.cards()[`schedule-${id}.md`];
      const line = body === undefined ? undefined : /^helper: (.+)$/m.exec(body)?.[1];
      return line === undefined ? undefined : JSON.parse(line) as { state?: string };
    };
    const lastOf = (id: string): string | undefined => /^last: (.+)$/m.exec(pi.cards()[`schedule-${id}.md`] ?? "")?.[1];
    const handedOver = (id: string): boolean => (JSON.parse(readFileSync(join(pi.data, file), "utf8")) as { id: string; lastStatus?: string }[]).find((one) => one.id === id)?.lastStatus === "success";
    await until(() => (ids.every(handedOver) && ids.every((id) => helperOf(id) !== undefined) ? true : undefined), "three runs handed over");
    // The scheduler says each was run; a named card carries none of that as its last run, and the mirror says what the helper did.
    expect(ids.map(lastOf)).toEqual([undefined, undefined, undefined]);
    expect(ids.map((id) => helperOf(id)?.state)).toEqual(["running", "running", "running"]);
    helper.finish();
    await until(() => (helperOf(ids[0]!)?.state === "done" ? true : undefined), "the first done");
    expect(ids.map((id) => helperOf(id)?.state)).toEqual(["done", "running", "running"]);
    helper.finish();
    helper.finish();
    await until(() => (ids.every((id) => helperOf(id)?.state === "done") ? true : undefined), "all three done");
    expect(helperOf(ids[0]!)).toMatchObject({ state: "done", started: expect.any(String), ended: expect.any(String) });
  } finally {
    await pi.close();
  }
}, 30_000);

it("a named task's skipped fire is never drawn as a run: running, then done, then the next real run; a task cx runs keeps the scheduler's runs", async () => {
  const helper = line();
  const pi = await box([runNotice, boardCards, helper.extension]);
  try {
    pi.faux.setResponses([
      fauxAssistantMessage([fauxToolCall("scheduler_create", { name: "Guard A", prompt: "helper: buy-box\nBuy Box check of B0A.", type: "interval", schedule: "1m" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("Set.")]),
      fauxAssistantMessage([fauxToolCall("scheduler_create", { name: "Plain", prompt: PROMPT, type: "interval", schedule: "1m" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("Set.")]),
    ]);
    await pi.session.prompt("guard B0A every minute");
    await pi.session.prompt("check my price every minute");
    const file = readdirSync(pi.data).find((one) => /^tasks-[0-9a-f]{64}\.json$/.test(one))!;
    const stored = () => JSON.parse(readFileSync(join(pi.data, file), "utf8")) as { id: string; name: string; runHistory?: { status: string; createdAt: string }[] }[];
    const [a, plain] = ["Guard A", "Plain"].map((name) => stored().find((one) => one.name === name)!.id) as [string, string];
    const runs = (id: string): { status: string; at: string }[] => JSON.parse(/^runs: (.+)$/m.exec(pi.cards()[`schedule-${id}.md`] ?? "")?.[1] ?? "[]") as { status: string; at: string }[];
    const handoffs = (id: string): string[] => (stored().find((one) => one.id === id)!.runHistory ?? []).filter((one) => one.status === "success").map((one) => one.createdAt);
    const skippedNever = (): void => { const skipped = handoffs(a)[1]; if (skipped !== undefined) expect(runs(a).some((one) => one.status === "success" && one.at === skipped)).toBe(false); };
    await pi.session.prompt(`/cron run ${a}`);
    await until(() => (runs(a).map((one) => one.status).join() === "running" ? true : undefined), "the first check at work");
    // The next minute's fire, while the first check works: the scheduler records a handoff; the helper starts nothing.
    await new Promise((done) => setTimeout(done, 1_100));
    await pi.session.prompt(`/cron run ${a}`);
    await until(() => (handoffs(a).length === 2 ? true : undefined), "the skipped fire recorded by the scheduler");
    await new Promise((done) => setTimeout(done, 200));
    expect(runs(a).map((one) => one.status)).toEqual(["running"]);
    skippedNever();
    helper.finish();
    await until(() => (runs(a).map((one) => one.status).join() === "success" ? true : undefined), "the first check done");
    skippedNever();
    // A later real occurrence: done, then the new one at work, then both done; the skipped minute is never a run.
    await new Promise((done) => setTimeout(done, 1_100));
    await pi.session.prompt(`/cron run ${a}`);
    await until(() => (runs(a).map((one) => one.status).join() === "success,running" ? true : undefined), "the next check at work");
    skippedNever();
    helper.finish();
    await until(() => (runs(a).map((one) => one.status).join() === "success,success" ? true : undefined), "the next check done");
    skippedNever();
    // The scheduler writes its record after handing the run over, apart from the card the helper draws: waited for as the second was.
    await until(() => (handoffs(a).length === 3 ? true : undefined), "the third handoff recorded");
    // A task cx runs itself is drawn from its own run: done once cx has answered, never before its hand-over.
    pi.faux.setResponses([fauxAssistantMessage([fauxText("$19.99.")])]);
    await pi.session.prompt(`/cron run ${plain}`);
    await answered(pi, "$19.99.");
    await recorded(pi);
    await until(() => (runs(plain).map((one) => one.status).join() === "success" ? true : undefined), "the plain task's run");
    expect(Date.parse(runs(plain)[0]!.at)).toBeGreaterThanOrEqual(Date.parse(handoffs(plain)[0]!));
  } finally {
    await pi.close();
  }
}, 40_000);

/** A tool that holds cx's turn until the test lets it go, as a long answer does. */
function slow(): { readonly extension: (pi: ExtensionAPI) => void; readonly started: () => boolean; readonly finish: () => void } {
  let release: (() => void) | undefined;
  return {
    extension: (pi: ExtensionAPI): void => {
      pi.registerTool({ name: "slow", label: "Slow", description: "Waits.", parameters: { type: "object", properties: {} } as never,
        execute: (_id, _params, signal) => new Promise<never>((done) => {
          release = () => done({ content: [{ type: "text", text: "ok" }], details: {} } as never);
          // A stop ends the wait, as a tool that heeds pi's signal does.
          signal?.addEventListener("abort", () => { release!(); });
        }) });
    },
    started: () => release !== undefined,
    finish: () => { release!(); },
  };
}
const lastOf = (pi: Awaited<ReturnType<typeof box>>, id: string): { status: string; at: string } | undefined =>
  JSON.parse(/^last: (.+)$/m.exec(pi.cards()[`schedule-${id}.md`] ?? "")?.[1] ?? "null") ?? undefined;

it("a run due while cx answers stands running until cx has answered it, then done at that answer's end", async () => {
  const hold = slow();
  const pi = await box([runNotice, boardCards, hold.extension]);
  try {
    const id = await withTask(pi);
    pi.faux.setResponses([
      fauxAssistantMessage([fauxToolCall("slow", {})], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("Your report is ready.")]),
      fauxAssistantMessage([fauxText("$19.99, unchanged.")]),
    ]);
    const busy = pi.session.prompt("make my weekly report");
    await until(() => (hold.started() ? true : undefined), "cx at work");
    const due = Date.now();
    await pi.session.prompt(`/cron run ${id}`);
    await recorded(pi);
    await new Promise((done) => setTimeout(done, 200));
    // The scheduler has recorded the run done at its hand-over; cx has not begun it.
    expect(lastOf(pi, id)?.status).toBe("running");
    expect(Date.parse(lastOf(pi, id)!.at)).toBeGreaterThanOrEqual(due);
    const freed = Date.now();
    hold.finish();
    await busy;
    await answered(pi, "$19.99, unchanged.");
    await until(() => (lastOf(pi, id)?.status === "success" ? true : undefined), "the run done");
    expect(Date.parse(lastOf(pi, id)!.at)).toBeGreaterThanOrEqual(freed);
  } finally {
    await pi.close();
  }
}, 30_000);

it("a run whose answer ends in an error is drawn failed", async () => {
  const pi = await box([runNotice, boardCards]);
  try {
    const id = await withTask(pi);
    pi.faux.setResponses([fauxAssistantMessage([fauxText("")], { stopReason: "error", errorMessage: "provider down" })]);
    await pi.session.prompt(`/cron run ${id}`);
    await until(() => (lastOf(pi, id)?.status === "error" ? true : undefined), "the run failed");
  } finally {
    await pi.close();
  }
}, 30_000);

it("a run the seller stops while cx answers it is drawn as stopped", async () => {
  const hold = slow();
  const pi = await box([runNotice, boardCards, hold.extension]);
  try {
    const id = await withTask(pi);
    pi.faux.setResponses([fauxAssistantMessage([fauxToolCall("slow", {})], { stopReason: "toolUse" })]);
    await pi.session.prompt(`/cron run ${id}`);
    await until(() => (hold.started() ? true : undefined), "cx at work on the run");
    expect(lastOf(pi, id)?.status).toBe("running");
    await pi.session.abort();
    await until(() => (lastOf(pi, id)?.status === "stopped" ? true : undefined), "the stopped run drawn stopped");
  } finally {
    await pi.close();
  }
}, 30_000);

it("a task due again while its run waits behind cx's answer is not handed over again: one run waits, not five", async () => {
  const hold = slow();
  const pi = await box([runNotice, boardCards, hold.extension]);
  try {
    const id = await withTask(pi);
    pi.faux.setResponses([
      fauxAssistantMessage([fauxToolCall("slow", {})], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("Your report is ready.")]),
      fauxAssistantMessage([fauxText("$19.99, unchanged.")]),
      fauxAssistantMessage([fauxText("Again.")]),
    ]);
    const busy = pi.session.prompt("make my weekly report");
    await until(() => (hold.started() ? true : undefined), "cx at work");
    const file = readdirSync(pi.data).find((one) => /^tasks-[0-9a-f]{64}\.json$/.test(one))!;
    const count = (): number => (JSON.parse(readFileSync(join(pi.data, file), "utf8")) as { runCount: number }[])[0]!.runCount;
    // Five times due while cx is busy: the scheduler hands each over and records each.
    for (let n = 1; n <= 5; n++) {
      await pi.session.prompt(`/cron run ${id}`);
      await until(() => (count() === n ? true : undefined), `the scheduler's run ${n}`);
    }
    expect(lastOf(pi, id)?.status).toBe("running");
    hold.finish();
    await busy;
    await answered(pi, "$19.99, unchanged.");
    await new Promise((done) => setTimeout(done, 300));
    const said = pi.session.messages as readonly Said[];
    expect(said.filter((one) => one.role === "custom" && one.customType === RUN_TYPE)).toHaveLength(1);
    await until(() => (lastOf(pi, id)?.status === "success" ? true : undefined), "the run done");
    expect(said.some((one) => one.role === "assistant" && JSON.stringify(one.content).includes("Again."))).toBe(false);
    expect(users(pi.session)).toEqual(["check my price every weekday at 8:30", "make my weekly report"]);
    expect(JSON.parse(/^runs: (.+)$/m.exec(pi.cards()[`schedule-${id}.md`] ?? "")?.[1] ?? "[]").map((one: { status: string }) => one.status)).toEqual(["success"]);
  } finally {
    await pi.close();
  }
}, 30_000);

const notices = (pi: Awaited<ReturnType<typeof box>>): number =>
  (pi.session.messages as readonly Said[]).filter((one) => one.role === "custom" && one.customType === RUN_TYPE).length;

it("a run waiting behind an answer the seller stops is let go: the task's next time is handed over and answered", async () => {
  const hold = slow();
  const pi = await box([runNotice, boardCards, hold.extension]);
  try {
    const id = await withTask(pi);
    pi.faux.setResponses([fauxAssistantMessage([fauxToolCall("slow", {})], { stopReason: "toolUse" })]);
    const busy = pi.session.prompt("make my weekly report");
    await until(() => (hold.started() ? true : undefined), "cx at work");
    await pi.session.prompt(`/cron run ${id}`);
    await until(() => (lastOf(pi, id)?.status === "running" ? true : undefined), "the run waiting");
    // The seller's Stop, as the steward sends it: the queue cleared, then the turn stopped.
    pi.session.clearQueue();
    await pi.session.abort();
    await busy;
    await until(() => (lastOf(pi, id)?.status === "stopped" ? true : undefined), "the waiting run drawn stopped");
    expect(notices(pi)).toBe(0);
    // The task's next time, at rest: handed over and answered.
    pi.faux.setResponses([fauxAssistantMessage([fauxText("$19.99, unchanged.")])]);
    await new Promise((done) => setTimeout(done, 1_100));
    await pi.session.prompt(`/cron run ${id}`);
    await answered(pi, "$19.99, unchanged.");
    expect(notices(pi)).toBe(1);
    await until(() => (lastOf(pi, id)?.status === "success" ? true : undefined), "the next run done");
  } finally {
    await pi.close();
  }
}, 30_000);

it("a run waiting behind an answer that ends in an error: cx still answers it, or it is let go, and the task runs again", async () => {
  const hold = slow();
  const pi = await box([runNotice, boardCards, hold.extension]);
  try {
    const id = await withTask(pi);
    pi.faux.setResponses([
      fauxAssistantMessage([fauxToolCall("slow", {})], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("")], { stopReason: "error", errorMessage: "provider down" }),
      fauxAssistantMessage([fauxText("$19.99, after the error.")]),
    ]);
    const busy = pi.session.prompt("make my weekly report");
    await until(() => (hold.started() ? true : undefined), "cx at work");
    await pi.session.prompt(`/cron run ${id}`);
    await until(() => (lastOf(pi, id)?.status === "running" ? true : undefined), "the run waiting");
    hold.finish();
    await busy;
    await pi.session.waitForIdle?.();
    await new Promise((done) => setTimeout(done, 300));
    // Whichever pi does with a follow-up behind an error, the card ends, as no stop of the seller's, and the task is not held.
    expect(["success", "error"]).toContain(lastOf(pi, id)?.status);
    const before = notices(pi);
    pi.faux.setResponses([fauxAssistantMessage([fauxText("$19.99, next time.")])]);
    await new Promise((done) => setTimeout(done, 1_100));
    await pi.session.prompt(`/cron run ${id}`);
    await answered(pi, "$19.99, next time.");
    expect(notices(pi)).toBe(before + 1);
  } finally {
    await pi.close();
  }
}, 30_000);

it("two tasks with the same words due together are each handed over once, each under its own task", async () => {
  const pi = await box([runNotice, boardCards]);
  try {
    pi.faux.setResponses([
      fauxAssistantMessage([fauxToolCall("scheduler_create", { name: "One", prompt: PROMPT, type: "interval", schedule: "1m" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("Set.")]),
      fauxAssistantMessage([fauxToolCall("scheduler_create", { name: "Two", prompt: PROMPT, type: "interval", schedule: "1m" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("Set.")]),
    ]);
    await pi.session.prompt("check my price every minute");
    await pi.session.prompt("and again every minute");
    const file = readdirSync(pi.data).find((one) => /^tasks-[0-9a-f]{64}\.json$/.test(one))!;
    const [one, two] = (JSON.parse(readFileSync(join(pi.data, file), "utf8")) as { id: string }[]).map((task) => task.id) as [string, string];
    pi.faux.setResponses([fauxAssistantMessage([fauxText("First.")]), fauxAssistantMessage([fauxText("Second.")])]);
    await Promise.all([pi.session.prompt(`/cron run ${one}`), pi.session.prompt(`/cron run ${two}`)]);
    await answered(pi, "Second.");
    await until(() => (lastOf(pi, one)?.status === "success" && lastOf(pi, two)?.status === "success" ? true : undefined), "both runs done");
    expect(notices(pi)).toBe(2);
  } finally {
    await pi.close();
  }
}, 30_000);

it("a message the seller writes while a scheduled run uses its tools joins the run: done only once cx has answered", async () => {
  const hold = slow();
  const pi = await box([runNotice, boardCards, hold.extension]);
  try {
    const id = await withTask(pi);
    pi.faux.setResponses([
      fauxAssistantMessage([fauxToolCall("slow", {})], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("slow", {})], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("Your price is unchanged, with the discount.")]),
    ]);
    await pi.session.prompt(`/cron run ${id}`);
    await until(() => (hold.started() ? true : undefined), "the run's first tool");
    await pi.session.prompt("include the discount", { streamingBehavior: "steer" });
    const first = hold;
    first.finish();
    await until(() => ((pi.session.messages as readonly Said[]).filter((one) => one.role === "toolResult").length === 1 ? true : undefined), "the first tool's result");
    await new Promise((done) => setTimeout(done, 300));
    // The seller's words are in the run, and its second tool is at work: the run is not done.
    expect(users(pi.session)).toContain("include the discount");
    expect(lastOf(pi, id)?.status).toBe("running");
    hold.finish();
    await answered(pi, "Your price is unchanged, with the discount.");
    await until(() => (lastOf(pi, id)?.status === "success" ? true : undefined), "the run done at its answer");
  } finally {
    await pi.close();
  }
}, 30_000);
