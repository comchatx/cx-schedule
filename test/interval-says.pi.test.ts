import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import { expect, it } from "vitest";
import intervalSays, { INTERVAL } from "../extensions/interval-says.js";
import { box } from "./box.js";

type Input = Parameters<typeof fauxToolCall>[1];
/** Each tool's answer, as the model reads it, in a pi whose model makes these calls one after the other; a call may take the first task's id. */
async function answers(...calls: ((id: string) => [string, Input])[]): Promise<string[][]> {
  const pi = await box([intervalSays]);
  const said = (): string[][] => pi.session.messages.flatMap((one) => (one.role === "toolResult" ? [one.content.map((part) => ("text" in part ? part.text : ""))] : []));
  const id = (): string => { try { return (JSON.parse(said()[0]![0]!) as { id: string }).id; } catch { return ""; } };
  try {
    pi.faux.setResponses([...calls.map((call) => () => fauxAssistantMessage([fauxToolCall(...call(id()))], { stopReason: "toolUse" })), fauxAssistantMessage([fauxText("Done.")])]);
    await pi.session.prompt("go");
    return said();
  } finally {
    await pi.close();
  }
}
const make = (type: string, schedule: string) => (): [string, Input] => ["scheduler_create", { name: "Check", prompt: "Check", type, schedule }];

it("the answer that makes a task an interval says when its count begins anew and what keeps its times, after the scheduler's own words", async () => {
  const [made, moved] = await answers(make("interval", "30m"), (taskId) => ["scheduler_update", { taskId, type: "interval", schedule: "90m" }]);
  for (const one of [made!, moved!]) { expect(one).toHaveLength(2); expect(JSON.parse(one[0]!)).toMatchObject({ type: "interval" }); expect(one[1]).toBe(INTERVAL); }
}, 30_000);

it("any other answer is the scheduler's own alone: a task by the clock or at one time, one that was not made, a list, and an interval moved to the clock", async () => {
  const all = await answers(make("interval", "30m"), make("cron", "*/30 * * * *"), make("once", "+2h"), make("interval", "soon"), () => ["scheduler_list", {}], (taskId) => ["scheduler_update", { taskId, type: "cron", schedule: "*/30 * * * *" }]);
  expect(all.map((one) => one.includes(INTERVAL))).toEqual([true, false, false, false, false, false]);
}, 30_000);
