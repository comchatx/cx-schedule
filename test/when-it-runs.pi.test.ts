import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import { expect, it } from "vitest";
import whenItRuns, { INTERVAL, RUNS } from "../extensions/when-it-runs.js";
import { box } from "./box.js";

type Input = Parameters<typeof fauxToolCall>[1];
/** Each tool's answer, as the model reads it, in a pi whose model makes these calls one after the other; a call may take the first task's id. */
async function answers(...calls: ((id: string) => [string, Input])[]): Promise<string[][]> {
  const pi = await box([whenItRuns]);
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

it("the answer that makes a task of any kind, or gives one its kind, says after the scheduler's own words when it runs; an interval's says besides when its count begins anew", async () => {
  const all = await answers(make("interval", "30m"), make("cron", "*/30 * * * *"), make("once", "+2h"),
    (taskId) => ["scheduler_update", { taskId, type: "cron", schedule: "*/30 * * * *" }], (taskId) => ["scheduler_update", { taskId, type: "interval", schedule: "90m" }]);
  expect(all.map((one) => (JSON.parse(one[0]!) as { type: string }).type)).toEqual(["interval", "cron", "once", "cron", "interval"]);
  expect(all.map((one) => one.slice(1))).toEqual([[`${RUNS} ${INTERVAL}`], [RUNS], [RUNS], [RUNS], [`${RUNS} ${INTERVAL}`]]);
}, 30_000);

it("a list of tasks says it once after them all, with the interval's part where one of them is an interval", async () => {
  const list = (): [string, Input] => ["scheduler_list", {}];
  const all = await answers(make("cron", "*/30 * * * *"), make("once", "+2h"), list, make("interval", "30m"), list);
  expect([all[2]!, all[4]!].map((one) => [(JSON.parse(one[0]!) as unknown[]).length, ...one.slice(1)])).toEqual([[2, RUNS], [3, `${RUNS} ${INTERVAL}`]]);
}, 30_000);

it("any other answer is the scheduler's own alone: a list of none, a task that was not made, a task's name changed", async () => {
  const none = await answers(() => ["scheduler_list", {}]);
  const all = await answers(make("interval", "30m"), make("interval", "soon"), (taskId) => ["scheduler_update", { taskId, name: "Another" }]);
  expect([...none, ...all].map((one) => one.length)).toEqual([1, 2, 1, 1]);
}, 30_000);
