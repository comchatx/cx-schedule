import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, expect, it, vi } from "vitest";
import { boardCards, schedulesDir } from "../extensions/board-cards.js";
import { box, until } from "./box.js";

// pi-subagents reads where it keeps its runs once, as it is loaded: a folder of this file's own, not the computer's temporary one.
const runs = vi.hoisted(() => (process.env["PI_SUBAGENTS_TEMP_ROOT"] = `${process.env["TMPDIR"] ?? "/tmp"}/cx-schedule-helpers-${process.pid}`));
afterAll(() => { rmSync(runs, { recursive: true, force: true }); });

type Pi = Awaited<ReturnType<typeof box>>;

/** A key's call as the board hands it to pi: `/cx-background helper <verb> <id>`, run as the command. */
async function call(pi: Pi, text: string): Promise<string | undefined> {
  let disposition: string | undefined;
  await pi.session.prompt(`/cx-background ${text}`, { streamingBehavior: "steer", source: "rpc", preflightResult: (one: string) => { disposition = one; } } as never);
  return disposition;
}

/** cx makes a helper's schedule by pi-subagents' own tool, bound to this conversation, as the Buy Box guard's check is made. */
async function withSchedule(pi: Pi, sessionOnly = true): Promise<string> {
  writeFileSync(join(pi.cwd, "check.js"), 'return runs.run("main", { agent: "worker", task: "Check" });\n');
  pi.faux.setResponses([
    fauxAssistantMessage([fauxToolCall("subagent", { action: "schedule.create", id: "buy-box-check", workflow: "./check.js", sessionOnly,
      options: { name: "Buy Box check", every: "day", at: "09:00", timezone: "UTC", quiet: true } })], { stopReason: "toolUse" }),
    fauxAssistantMessage([fauxText("Set.")]),
  ]);
  await pi.session.prompt("check my Buy Box every day at 9");
  return join(schedulesDir(pi.cwd), "buy-box-check", "schedule.json");
}

const facts = (card: string): Record<string, unknown> => Object.fromEntries(/^---\n([\s\S]*?)\n---/.exec(card)![1]!.split("\n").map((line) => [line.slice(0, line.indexOf(": ")), JSON.parse(line.slice(line.indexOf(": ") + 2)) as unknown]));

it("a helper's schedule cx makes shows as its card, and pause, resume and delete go through pi-subagents' manage, the card following its files", async () => {
  const pi = await box([boardCards], (one) => one, false, true);
  try {
    const stored = await withSchedule(pi);
    const card = await until(() => pi.cards()["helper-schedule-buy-box-check.md"], "the schedule's card");
    expect(facts(card)).toMatchObject({ kind: "task", type: "schedule", id: "buy-box-check", name: "Buy Box check", enabled: true, runs: [],
      schedule: { type: "calendar", expr: "every day at 09:00 UTC", every: "day", at: "09:00", timezone: "UTC" } });
    expect(facts(card)["next"]).toBe((JSON.parse(readFileSync(stored, "utf8")) as { trigger: { nextRunAt: string } }).trigger.nextRunAt);
    const calls = pi.faux.state.callCount;

    expect(await call(pi, "helper pause buy-box-check")).toBe("handled");
    expect((JSON.parse(readFileSync(stored, "utf8")) as { paused: boolean }).paused).toBe(true);
    expect(await call(pi, "sync")).toBe("handled");
    expect(facts(pi.cards()["helper-schedule-buy-box-check.md"]!)).toMatchObject({ enabled: false });
    expect(facts(pi.cards()["helper-schedule-buy-box-check.md"]!)["next"]).toBeUndefined();

    expect(await call(pi, "helper resume buy-box-check")).toBe("handled");
    expect(await call(pi, "sync")).toBe("handled");
    expect(facts(pi.cards()["helper-schedule-buy-box-check.md"]!)).toMatchObject({ enabled: true });

    expect(await call(pi, "helper delete buy-box-check")).toBe("handled");
    expect(existsSync(stored)).toBe(false);
    expect(await call(pi, "sync")).toBe("handled");
    expect(pi.cards()["helper-schedule-buy-box-check.md"]).toBeUndefined();
    expect(pi.faux.state.callCount).toBe(calls);
    expect(pi.errors).toEqual([]);
  } finally {
    await pi.close();
  }
}, 30_000);

it("run now starts a fire through pi-subagents: the card shows the run", async () => {
  const pi = await box([boardCards], (one) => one, false, true);
  try {
    await withSchedule(pi);
    await until(() => pi.cards()["helper-schedule-buy-box-check.md"], "the schedule's card");
    const answered = await call(pi, "helper run buy-box-check");
    expect(answered).toBe("handled");
    const card = await until(() => { const one = pi.cards()["helper-schedule-buy-box-check.md"]; return one !== undefined && (facts(one)["runs"] as unknown[]).length > 0 ? one : undefined; }, "the run on the card");
    expect((facts(card)["runs"] as { status: string }[])[0]!.status).toMatch(/^(running|success|error)$/);
    expect(facts(card)["last"]).toEqual((facts(card)["runs"] as unknown[]).at(-1));
  } finally {
    await pi.close();
  }
}, 30_000);

it("a key for a schedule that is not there is refused by pi-subagents' own error notice, as the page takes a refusal", async () => {
  const pi = await box([boardCards], (one) => one, false, true);
  try {
    for (const verb of ["run", "pause", "resume", "delete"]) expect(await call(pi, `helper ${verb} no-such`)).toBe("handled");
    expect(pi.errors).toHaveLength(4);
    for (const one of pi.errors) expect(one).toMatch(/no-such/);
  } finally {
    await pi.close();
  }
}, 30_000);

it("a schedule of the whole project is not this conversation's and has no card", async () => {
  const pi = await box([boardCards], (one) => one, false, true);
  try {
    const stored = await withSchedule(pi, false);
    expect(existsSync(stored)).toBe(true);
    expect(await call(pi, "sync")).toBe("handled");
    expect(Object.keys(pi.cards())).toEqual([]);
  } finally {
    await pi.close();
  }
}, 30_000);
