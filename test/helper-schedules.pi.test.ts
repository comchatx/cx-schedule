import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { basename, dirname, join } from "node:path";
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
async function withSchedule(pi: Pi, sessionOnly = true, quiet = true, model?: string): Promise<string> {
  writeFileSync(join(pi.cwd, "check.js"), `return runs.run("main", { agent: "worker", task: "Check"${model === undefined ? "" : `, model: ${JSON.stringify(model)}`} });\n`);
  pi.faux.setResponses([
    fauxAssistantMessage([fauxToolCall("subagent", { action: "schedule.create", id: "buy-box-check", workflow: "./check.js", sessionOnly,
      options: { name: "Buy Box check", every: "day", at: "09:00", timezone: "UTC", ...(quiet ? { quiet } : {}) } })], { stopReason: "toolUse" }),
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

/**
 * The helper's own model: a scripted one on loopback in Google's protocol, which the helper's own pi process calls, as the box's helper calls
 * its vendor. It finds nothing, or first asks cx whether to lower the price.
 */
async function helperModel(pi: Pi, asks: boolean) {
  let asked = false;
  const server = createServer((request, response) => {
    request.resume();
    request.on("end", () => {
      const part = asks && !asked
        ? { functionCall: { name: "contact_supervisor", args: { reason: "need_decision", message: "Another seller holds the Buy Box. Lower the price?" } } }
        : { text: "Nothing to report." };
      asked ||= "functionCall" in part;
      const event = (value: unknown): string => `data: ${JSON.stringify(value)}\n\n`;
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.write(event({ candidates: [{ content: { role: "model", parts: [part] } }] }));
      response.end(event({ candidates: [{ content: { role: "model", parts: [] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 } }));
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const agentDir = join(pi.cwd, "..", ".pi", "agent");
  writeFileSync(join(agentDir, "models.json"), JSON.stringify({ providers: { google: { baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1beta`, apiKey: "stand-in" } } }));
  vi.stubEnv("PI_SUBAGENT_PI_BINARY", join(process.cwd(), "node_modules", ".bin", "pi"));
  vi.stubEnv("PI_OFFLINE", "1");
  vi.stubEnv("PI_SKIP_VERSION_CHECK", "1");
  vi.stubEnv("PI_TELEMETRY", "0");
  return { close: () => { server.closeAllConnections(); server.close(); } };
}

/** cx's turn when a helper's result or ask wakes it: it answers an ask, and puts one card in the seller's Inbox, as cx does. */
const inbox = (pi: Pi): string => join(pi.cwd, "board", "seller", "待办");
function cxWakes(pi: Pi): void {
  let woken = 0;
  const card = () => fauxToolCall("write", { path: join(inbox(pi), `card-${++woken}.md`), content: "---\nkind: card\n---\n" });
  pi.faux.setResponses(Array.from({ length: 4 }, () => (context: { messages: readonly unknown[] }) => {
    const said = JSON.stringify(context.messages.at(-1));
    if (said.includes('"role":"toolResult"')) return fauxAssistantMessage([fauxText("Done.")]);
    const ask = /replyTo: \\"([0-9a-f-]{36})\\"/.exec(said);
    return fauxAssistantMessage([...(ask === null ? [] : [fauxToolCall("subagent_supervisor", { action: "reply", replyTo: ask[1]!, message: "Leave the price." })]), card()], { stopReason: "toolUse" });
  }));
}

/**
 * The helper's own record where its run did not complete: the run's error, each async run's status and exit, and the last lines of its logs.
 * A path is said from the test's own folders only; any other is cut to its file name.
 */
function helperRecord(pi: Pi, run: Readonly<Record<string, unknown>>): string {
  const home = dirname(pi.cwd);
  const said = (text: string): string => text.split(runs).join("<runs>").split(home).join("<home>").split(process.cwd()).join("<package>")
    .replace(/(?<![<\w])(\/[^\s"'`:,()]+)+/g, (path) => `…/${basename(path)}`);
  const tail = (file: string): string => { try { return readFileSync(file, "utf8").trimEnd().split("\n").slice(-15).join("\n"); } catch { return ""; } };
  const lines = [`run: ${JSON.stringify({ state: run["state"], error: run["error"] })}`];
  const dir = join(runs, "async-subagent-runs");
  for (const id of existsSync(dir) ? readdirSync(dir).filter((one) => !one.startsWith(".")) : []) {
    const status = (() => { try { return JSON.parse(readFileSync(join(dir, id, "status.json"), "utf8")) as Record<string, unknown>; } catch { return {}; } })();
    if (typeof status["cwd"] !== "string" || !status["cwd"].startsWith(home)) continue;
    const steps = Array.isArray(status["steps"]) ? (status["steps"] as Record<string, unknown>[]).map((one) => ({ status: one["status"], error: one["error"], exitCode: one["exitCode"] })) : [];
    lines.push(`${id} status: ${JSON.stringify({ mode: status["mode"], state: status["state"], error: status["error"], exitCode: status["exitCode"], steps })}`);
    lines.push(`${id} exit: ${tail(join(dir, id, "process-terminal.json")).replace(/\s+/g, " ")}`);
    for (const log of readdirSync(join(dir, id)).filter((one) => one.endsWith(".log"))) { const last = tail(join(dir, id, log)); if (last !== "") lines.push(`${id} ${log}:\n${last}`); }
  }
  return said(lines.join("\n"));
}

/** ▶ on the row, then what cx was given once the run has ended and its result has had time to arrive. */
async function pressRun(pi: Pi, settle: (calls: number) => boolean) {
  const calls = pi.faux.state.callCount;
  const history = join(schedulesDir(pi.cwd), "buy-box-check", "history.json");
  expect(await call(pi, "helper run buy-box-check")).toBe("handled");
  const run = await until(() => {
    try { const one = (JSON.parse(readFileSync(history, "utf8")) as { runs: (Record<string, unknown> & { state: string })[] }).runs[0]; return one !== undefined && one.state !== "running" ? one : undefined; } catch { return undefined; }
  }, "the run's end", 60_000);
  if (run.state !== "completed") throw new Error(`The helper's run ended ${run.state}.\n${helperRecord(pi, run)}`);
  await until(() => (settle(pi.faux.state.callCount - calls) ? true : undefined), "cx as the run leaves it", 10_000);
  await new Promise((done) => setTimeout(done, 1500));
  await pi.session.agent.waitForIdle?.();
  const cards = existsSync(inbox(pi)) ? readdirSync(inbox(pi)).length : 0;
  return { state: run.state, requests: pi.faux.state.callCount - calls, cards };
}

it("▶ on a quiet helper schedule runs as its timed fire does: a check that finds nothing gives cx no request, no turn and no Inbox card", async () => {
  const pi = await box([boardCards], (one) => one, false, true);
  const helper = await helperModel(pi, false);
  try {
    await withSchedule(pi, true, true, "google/gemini-3.6-flash");
    mkdirSync(inbox(pi), { recursive: true });
    cxWakes(pi);
    expect(await pressRun(pi, (requests) => requests === 0)).toEqual({ state: "completed", requests: 0, cards: 0 });
    expect(pi.errors).toEqual([]);
  } finally {
    helper.close();
    await pi.close();
  }
}, 90_000);

it("▶ on a helper schedule that is not quiet wakes cx as before: one turn, one Inbox card", async () => {
  const pi = await box([boardCards], (one) => one, false, true);
  const helper = await helperModel(pi, false);
  try {
    await withSchedule(pi, true, false, "google/gemini-3.6-flash");
    mkdirSync(inbox(pi), { recursive: true });
    cxWakes(pi);
    expect(await pressRun(pi, (requests) => requests >= 2)).toEqual({ state: "completed", requests: 2, cards: 1 });
  } finally {
    helper.close();
    await pi.close();
  }
}, 90_000);

it("▶ on a quiet helper schedule whose helper asks still gives cx its one turn, and the run that ends after it gives none", async () => {
  const pi = await box([boardCards], (one) => one, false, true);
  const helper = await helperModel(pi, true);
  try {
    await withSchedule(pi, true, true, "google/gemini-3.6-flash");
    mkdirSync(inbox(pi), { recursive: true });
    cxWakes(pi);
    expect(await pressRun(pi, (requests) => requests >= 2)).toEqual({ state: "completed", requests: 2, cards: 1 });
  } finally {
    helper.close();
    await pi.close();
  }
}, 90_000);
