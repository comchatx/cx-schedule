import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import { expect, it, vi } from "vitest";
import { CHILD } from "../extensions/board-cards.js";
import inHelper, { RUN_ENV } from "../extensions/in-helper.js";
import { box } from "./box.js";
import { scratch } from "./pi.js";

const CREATE = { name: "Price check", prompt: "Check the price", type: "interval", schedule: "2s" };
/** Each tool's answer in a pi that calls the scheduler's create and list, and the task files its scheduler holds. */
async function called(): Promise<{ readonly answers: readonly { readonly error: boolean; readonly text: string }[]; readonly files: readonly string[] }> {
  const pi = await box([inHelper]);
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
    return { answers, files };
  } finally {
    await pi.close();
  }
}

it("a helper's scheduler_create makes nothing and says so, with the line that makes the task its own when cx makes it", async () => {
  const run = join(scratch(), "run");
  mkdirSync(run);
  writeFileSync(join(run, "status.json"), JSON.stringify({ agent: "buy-box" }));
  vi.stubEnv(CHILD, "1");
  vi.stubEnv(RUN_ENV, run);
  const { answers, files } = await called();
  expect(answers.map((one) => one.error)).toEqual([true, true]);
  expect(answers[0]!.text).toMatch(/^Not made: .*`helper: buy-box`\.$/);
  expect(answers[1]!.text).toMatch(/^Not done: /);
  expect(files).toEqual([]);
}, 30_000);

it("cx's own scheduler answers as before", async () => {
  vi.stubEnv(CHILD, undefined);
  const { answers, files } = await called();
  expect(answers.map((one) => one.error)).toEqual([false, false]);
  expect(answers[1]!.text).toContain("Price check");
  expect(files).toHaveLength(1);
}, 30_000);
