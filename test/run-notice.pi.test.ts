import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { expect, it, vi } from "vitest";
import { HELPER_RUN, RUN_TYPE, runNotice } from "../extensions/run-notice.js";
import { box, until, users } from "./box.js";

const PROMPT = "Check my top listing's price";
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
/** cx-subagents as this package meets it on the bus: each request taken and noted. */
const helpers = (got: Record<string, unknown>[]) => (pi: ExtensionAPI): void => {
  pi.events.on(HELPER_RUN, (data) => { const request = data as Record<string, unknown>; request["taken"] = true; got.push({ ...request }); });
};
const assistants = (pi: Awaited<ReturnType<typeof box>>): number => (pi.session.messages as readonly Said[]).filter((one) => one.role === "assistant").length;

it("a run whose prompt names a helper goes to that helper by cx-subagents, the rest its task, with no turn of cx's", async () => {
  const got: Record<string, unknown>[] = [];
  const pi = await box([runNotice, helpers(got)]);
  try {
    const id = await withNamedTask(pi);
    const before = assistants(pi);
    await pi.session.prompt(`/cron run ${id}`);
    await until(() => (got.length > 0 ? true : undefined), "the helper's request");
    await recorded(pi);
    await new Promise((done) => setTimeout(done, 300));
    expect(got).toEqual([{ version: 1, agent: "buy-box", task: "Buy Box check of B0EXAMPLE1.", key: id, taken: true }]);
    expect(assistants(pi)).toBe(before);
    expect((pi.session.messages as readonly Said[]).filter((one) => one.role === "custom")).toEqual([]);
    expect(users(pi.session)).toEqual(["guard B0EXAMPLE1's Buy Box every hour"]);
  } finally {
    await pi.close();
  }
}, 30_000);

it("without cx-subagents, a run whose prompt names a helper goes to cx as any run, whole", async () => {
  const pi = await box([runNotice]);
  try {
    const id = await withNamedTask(pi);
    pi.faux.setResponses([fauxAssistantMessage([fauxText("B0EXAMPLE1 holds the Buy Box.")])]);
    await pi.session.prompt(`/cron run ${id}`);
    await answered(pi, "B0EXAMPLE1 holds the Buy Box.");
    await recorded(pi);
    expect((pi.session.messages as readonly Said[]).filter((one) => one.role === "custom").map((one) => [one.customType, one.content])).toEqual([[RUN_TYPE, NAMED]]);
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
