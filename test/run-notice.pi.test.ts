import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import { expect, it, vi } from "vitest";
import { RUN_TYPE, runNotice } from "../extensions/run-notice.js";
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
    const file = readdirSync(pi.data).find((one) => /^tasks-[0-9a-f]{64}\.json$/.test(one))!;
    await until(() => (readFileSync(join(pi.data, file), "utf8").includes('"lastStatus": "success"') ? true : undefined), "the run recorded");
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
    expect(users(pi.session)).toEqual(["check my price every weekday at 8:30", PROMPT]);
    expect((pi.session.messages as readonly Said[]).filter((one) => one.role === "custom")).toEqual([]);
  } finally {
    await pi.close();
  }
}, 30_000);
