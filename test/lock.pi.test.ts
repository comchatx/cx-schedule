import { readFileSync, utimesSync, writeFileSync } from "node:fs";
import { uptime } from "node:os";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import { expect, it } from "vitest";
import { boardCards, freeLockOfEarlierLife, lockFile, tasksFile } from "../extensions/board-cards.js";
import { box } from "./box.js";
import { scratch } from "./pi.js";

const PROMPT = "Check my top listing's price";
/** A process that is alive and is not this pi, as a reused pid names one after a computer starts again: the test runner's parent. */
const LIVE = process.ppid;
const HOUR = 3_600_000;
const boot = (): number => Date.now() - uptime() * 1000;
/** A lock for the conversation, held by `LIVE`, written at `at`. */
const locked = (at: number) => (data: string, sessionId: string): void => {
  const file = lockFile(data, sessionId);
  writeFileSync(file, String(LIVE));
  utimesSync(file, at / 1000, at / 1000);
};
const holder = (pi: Awaited<ReturnType<typeof box>>): string => { try { return readFileSync(lockFile(pi.data, pi.session.sessionManager.getSessionId()), "utf8").trim(); } catch { return ""; } };
async function within(ms: number, test: () => boolean): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((done) => setTimeout(done, 100))) if (test()) return true;
  return test();
}

it("frees a lock of this conversation written before the computer started, held by a live process that is not pi: the scheduler runs, and a task with it", async () => {
  const pi = await box([boardCards], undefined, false, [], locked(boot() - HOUR));
  try {
    // The scheduler started first and stands by; it takes the freed lock at its next try, within ten seconds. A cron time that falls in
    // those seconds is not run: on taking the lock the scheduler counts each task's next time from then (`withNextRun`), as for a time
    // that passed while pi was closed.
    expect(await within(15_000, () => holder(pi) === String(process.pid))).toBe(true);
    pi.faux.setResponses([
      fauxAssistantMessage([fauxToolCall("scheduler_create", { name: "Price check", prompt: PROMPT, type: "cron", schedule: "30 8 * * 1-5" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("Set.")]),
      fauxAssistantMessage([fauxText("$19.99, unchanged.")]),
    ]);
    await pi.session.prompt("check my price every weekday at 8:30");
    const id = (JSON.parse(readFileSync(tasksFile(pi.data, pi.session.sessionManager.getSessionId()), "utf8")) as { id: string }[])[0]!.id;
    await pi.session.prompt(`/cron run ${id}`);
    expect(await within(10_000, () => JSON.stringify(pi.session.messages).includes("$19.99, unchanged."))).toBe(true);
  } finally { await pi.close(); }
}, 60_000);

it("leaves a lock written in this life as it is, whoever holds it", async () => {
  const pi = await box([boardCards], undefined, false, [], locked(Date.now()));
  try {
    expect(await within(12_000, () => holder(pi) !== String(LIVE))).toBe(false);
  } finally { await pi.close(); }
}, 60_000);

it("frees only a lock older than the computer's start, and asks nothing where there is none", () => {
  const data = scratch();
  const file = lockFile(data, "s");
  writeFileSync(file, "1");
  utimesSync(file, 2000, 2000);
  freeLockOfEarlierLife(data, "s", 1_000_000);
  expect(readFileSync(file, "utf8")).toBe("1");
  freeLockOfEarlierLife(data, "s", 3_000_000);
  expect(() => readFileSync(file)).toThrow();
  expect(() => { freeLockOfEarlierLife(data, "s", 3_000_000); }).not.toThrow();
});
