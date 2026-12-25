import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { boardCards, cardOf, cardText, TAB, tasksFile } from "../extensions/board-cards.js";
import { box, until, users } from "./box.js";

/** cx makes one task by the scheduler's own tool; its card, as the extension wrote it, and the task's id. */
async function withTask(pi: Awaited<ReturnType<typeof box>>): Promise<[string, string, string]> {
  pi.faux.setResponses([
    fauxAssistantMessage([fauxToolCall("scheduler_create", { name: "Price check", prompt: "Check my top listing's price", type: "cron", schedule: "30 8 * * 1-5" })], { stopReason: "toolUse" }),
    fauxAssistantMessage([fauxText("Set.")]),
  ]);
  await pi.session.prompt("check my price every weekday at 8:30");
  const [file, card] = await until(() => Object.entries(pi.cards())[0], "the task's card");
  return [file, card, JSON.parse(/^id: (.*)$/m.exec(card)![1]!) as string];
}

/** A key's call as it reaches pi: the board's `command` hands pi `/<name> <text>` as a prompt, which pi runs as the command. */
async function call(pi: Awaited<ReturnType<typeof box>>, text: string): Promise<string | undefined> {
  let disposition: string | undefined;
  await pi.session.prompt(`/cron ${text}`, { streamingBehavior: "steer", source: "rpc", preflightResult: (one: string) => { disposition = one; } } as never);
  return disposition;
}

it("a task cx makes shows as its card, and the keys' words are the scheduler's own commands: each handled, the card following the file", async () => {
  const pi = await box([boardCards]);
  try {
    const [file, card, id] = await withTask(pi);
    expect(card).toMatch(/^---\nkind: "task"\ntype: "schedule"\nid: "[0-9a-f-]{36}"\nname: "Price check"\nschedule: \{"type":"cron","expr":"30 8 \* \* 1-5"\}\nenabled: true\nrunner: "cx"\nnext: "[^"]+"\nruns: \[\]\n---\n$/);
    const calls = pi.faux.state.callCount;

    expect(await call(pi, `disable ${id}`)).toBe("handled");
    const off = await until(() => (pi.cards()[file]?.includes("enabled: false") ? pi.cards()[file] : undefined), "the task off");
    expect(off).not.toContain("next:");

    expect(await call(pi, `enable ${id}`)).toBe("handled");
    expect(await until(() => (pi.cards()[file]?.includes("enabled: true") ? pi.cards()[file] : undefined), "the task on")).toContain("next:");
    expect(pi.faux.state.callCount).toBe(calls);

    pi.faux.setResponses([fauxAssistantMessage([fauxText("$19.99, unchanged.")])]);
    expect(await call(pi, `run ${id}`)).toBe("handled");
    await until(() => (pi.cards()[file]?.includes('"status":"success"') ? true : undefined), "the run done");
    expect(users(pi.session).filter((one) => one.startsWith("/cron"))).toEqual([]);
    // The card carries what the scheduler recorded of it: the pause, the resume and the run, the oldest first.
    const runs = /\nruns: (.*)\n/.exec(pi.cards()[file]!)?.[1];
    expect((JSON.parse(runs!) as { status: string; at: string }[]).map((one) => one.status)).toEqual(["paused", "resumed", "success"]);

    expect(await call(pi, `delete ${id}`)).toBe("handled");
    await until(() => (pi.cards()[file] === undefined ? true : undefined), "the card removed");
    expect(users(pi.session).filter((one) => one.startsWith("/cron"))).toEqual([]);
    expect(pi.notices).toEqual(["Disabled: Price check", "Enabled: Price check", "Triggered: Price check", `Deleted: ${id}`]);
    expect(pi.errors).toEqual([]);
  } finally {
    await pi.close();
  }
}, 30_000);

it("a key for a task that is gone is answered by the scheduler's error notice, which the board hands the page as a refusal", async () => {
  const pi = await box([boardCards]);
  try {
    await withTask(pi);
    const calls = pi.faux.state.callCount;
    for (const verb of ["run", "enable", "disable", "delete"]) expect(await call(pi, `${verb} no-such-task`)).toBe("handled");
    expect(pi.errors).toEqual(Array.from({ length: 4 }, () => "Task not found: no-such-task"));
    expect(pi.faux.state.callCount).toBe(calls);
  } finally {
    await pi.close();
  }
}, 30_000);

it("a switch acts during a turn under way, with no message queued and no model call", async () => {
  const pi = await box([boardCards]);
  let release: (() => void) | undefined;
  let turn: Promise<unknown> | undefined;
  try {
    const [file, , id] = await withTask(pi);
    pi.faux.setResponses([async () => { await new Promise<void>((done) => { release = done; }); return fauxAssistantMessage("Held turn done."); }]);
    turn = pi.session.prompt("Start a held turn");
    await until(() => release, "the turn under way");
    const calls = pi.faux.state.callCount;
    expect(await call(pi, `disable ${id}`)).toBe("handled");
    await until(() => (pi.cards()[file]?.includes("enabled: false") ? true : undefined), "off while the turn runs");
    expect(pi.faux.state.callCount).toBe(calls);
    expect(pi.session.pendingMessageCount).toBe(0);
    expect(users(pi.session)).toEqual(["check my price every weekday at 8:30", "Start a held turn"]);
  } finally {
    release?.();
    await turn;
    await pi.close();
  }
}, 30_000);

it("one run, then the same conversation reloaded: the task runs once, and nothing of the press is left to run again", async () => {
  const pi = await box([boardCards]);
  try {
    const [file, , id] = await withTask(pi);
    pi.faux.setResponses([fauxAssistantMessage([fauxText("$19.99.")]), fauxAssistantMessage([fauxText("Again?")])]);
    expect(await call(pi, `run ${id}`)).toBe("handled");
    await until(() => (pi.cards()[file]?.includes('"status":"success"') ? true : undefined), "the run done");
    await (pi.session as unknown as { reload: () => Promise<void> }).reload();
    await until(() => (pi.cards()[file] !== undefined ? true : undefined), "the card drawn again");
    await new Promise((done) => setTimeout(done, 1_000));
    expect(users(pi.session).filter((one) => one === "Check my top listing's price")).toHaveLength(1);
    expect(pi.cards()[file]).not.toContain("press:");
  } finally {
    await pi.close();
  }
}, 30_000);

it("a time that passed while the computer was off: with the scheduler's own start, each kind of task shows it missed and is not run, and a run cut off then is stopped", async () => {
  const due = new Date(Date.now() - 3_600_000).toISOString(), made = new Date(Date.now() - 86_400_000).toISOString();
  const base = { intervalSeconds: 0, enabled: true, createdAt: made, updatedAt: made, runCount: 0, runHistory: [], nextRunAt: due };
  const pi = await box([boardCards], undefined, false, [], (data, sessionId) => {
    const all = [{ id: "daily", type: "cron", schedule: "30 8 * * *" }, { id: "hourly", type: "interval", schedule: "1h", intervalSeconds: 3600 }, { id: "once", type: "once", schedule: due }, { id: "cut", type: "cron", schedule: "30 8 * * *" }]
      .map((one) => ({ ...base, name: one.id, prompt: `Check ${one.id}`, sessionId, ...one, ...(one.id === "cut" ? { lastStatus: "success", lastRunAt: due, nextRunAt: new Date(Date.now() + 3_600_000).toISOString(), runHistory: [{ id: "h", status: "success", createdAt: due }] } : {}) }));
    writeFileSync(tasksFile(data, sessionId), JSON.stringify(all));
    const tab = join(data, "..", "..", "board", "seller", TAB);
    mkdirSync(tab, { recursive: true });
    for (const one of all) { const card = cardOf(one, one.id === "cut" ? { now: { state: "running", started: due }, runs: [] } : undefined)!; writeFileSync(join(tab, card.file), cardText(card)); }
  });
  try {
    const of = (id: string): Record<string, unknown> => Object.fromEntries(pi.cards()[`schedule-${id}.md`]!.split("\n").filter((line) => line.includes(": ")).map((line) => [line.slice(0, line.indexOf(": ")), JSON.parse(line.slice(line.indexOf(": ") + 2))]));
    await until(() => (of("once")["enabled"] === false && Date.parse(String(of("daily")["next"])) > Date.now() && Date.parse(String(of("hourly")["next"])) > Date.now() ? true : undefined), "the scheduler's start on the cards");
    const missed = { status: "stopped", at: due, missed: true };
    for (const id of ["daily", "hourly", "once"]) expect([id, of(id)["last"], of(id)["runs"]]).toEqual([id, missed, [missed]]);
    expect([of("cut")["last"], of("cut")["runs"]]).toEqual([{ status: "stopped", at: due }, [{ status: "stopped", at: due }]]);
    expect(users(pi.session)).toEqual([]);
  } finally {
    await pi.close();
  }
}, 30_000);

/** The move key's call as it reaches pi, as the board hands any command. */
async function ours(pi: Awaited<ReturnType<typeof box>>, text: string): Promise<string | undefined> {
  let disposition: string | undefined;
  await pi.session.prompt(`/cx-schedule ${text}`, { streamingBehavior: "steer", source: "rpc", preflightResult: (one: string) => { disposition = one; } } as never);
  return disposition;
}

it("move gives a task to the organisation: its card leaves the person's own tab for the organisation's, with its owner, and the scheduler still runs it", async () => {
  const pi = await box([boardCards], (one) => one, true);
  try {
    const [file, , id] = await withTask(pi);
    const calls = pi.faux.state.callCount;
    expect(await ours(pi, `move ${id}`)).toBe("handled");
    const there = await until(() => pi.orgCards()[file], "the card on the organisation's board");
    expect(there).toContain('\nowner: "seller"\n');
    await until(() => (pi.cards()[file] === undefined ? true : undefined), "the card gone from the person's own");
    expect(pi.notices.at(-1)).toBe(`Moved: ${id}`);
    // A press from the organisation's board runs on this pi, where the task lives.
    pi.faux.setResponses([fauxAssistantMessage([fauxText("$19.99.")])]);
    expect(await call(pi, `run ${id}`)).toBe("handled");
    await until(() => (pi.orgCards()[file]?.includes('"status":"success"') ? true : undefined), "the run on the organisation's card");
    expect(pi.faux.state.callCount).toBe(calls + 1);
    expect(users(pi.session).filter((one) => one.startsWith("/"))).toEqual([]);
  } finally {
    await pi.close();
  }
}, 30_000);

it("move in no organisation is refused by an error notice, and the card stays", async () => {
  const pi = await box([boardCards]);
  try {
    const [file, , id] = await withTask(pi);
    expect(await ours(pi, `move ${id}`)).toBe("handled");
    expect(pi.errors).toEqual(["Not a member of an organisation."]);
    expect(pi.cards()[file]).toBeDefined();
  } finally {
    await pi.close();
  }
}, 30_000);

it("sync answers once the cards stand as the scheduler's file does: read at its answer, the card is the press's, a press that changed nothing as well", async () => {
  const pi = await box([boardCards]);
  try {
    const [file, , id] = await withTask(pi);
    expect(await call(pi, `disable ${id}`)).toBe("handled");
    expect(await ours(pi, "sync")).toBe("handled");
    // Read at once, with no wait for the watch: the card is already off.
    expect(pi.cards()[file]).toContain("enabled: false");
    const off = pi.cards()[file];
    // The scheduler answers a second disable without changing its file; sync answers all the same, the card as it was.
    expect(await call(pi, `disable ${id}`)).toBe("handled");
    expect(await ours(pi, "sync")).toBe("handled");
    expect(pi.cards()[file]).toBe(off);
    expect(await call(pi, `delete ${id}`)).toBe("handled");
    expect(await ours(pi, "sync")).toBe("handled");
    expect(pi.cards()[file]).toBeUndefined();
    expect(await ours(pi, "nothing")).toBe("handled");
    expect(pi.errors).toEqual(["Usage: /cx-schedule move <task-id> | sync"]);
  } finally {
    await pi.close();
  }
}, 30_000);

it("move where the organisation's board does not take the card is refused by an error notice: no Moved, and the card stays on the person's own", async () => {
  const pi = await box([boardCards], (one) => one, true);
  try {
    // The organisation's 后台任务 takes no file: the mirror made it at the session's start, and it is now read-only.
    await until(() => (existsSync(pi.orgTab) ? true : undefined), "the organisation's tab");
    chmodSync(pi.orgTab, 0o500);
    const [file, , id] = await withTask(pi);
    expect(await ours(pi, `move ${id}`)).toBe("handled");
    expect(pi.errors).toEqual(["The organisation's board did not take the task."]);
    expect(pi.notices.some((one) => one.startsWith("Moved:"))).toBe(false);
    expect(pi.cards()[file]).toBeDefined();
    expect(await ours(pi, `move ${id}`)).toBe("handled");
    expect(pi.errors).toHaveLength(2);
    expect(pi.cards()[file]).toBeDefined();
  } finally {
    chmodSync(pi.orgTab, 0o700);
    await pi.close();
  }
}, 30_000);
