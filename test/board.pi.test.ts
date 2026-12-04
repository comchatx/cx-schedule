import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { expect, it } from "vitest";
import { boardCards } from "../extensions/board-cards.js";
import { box, pressed, until, users } from "./box.js";

/** cx makes one task by the scheduler's own tool; its card, as the extension wrote it. */
async function withTask(pi: Awaited<ReturnType<typeof box>>): Promise<[string, string]> {
  pi.faux.setResponses([
    fauxAssistantMessage([fauxToolCall("scheduler_create", { name: "Price check", prompt: "Check my top listing's price", type: "cron", schedule: "30 8 * * 1-5" })], { stopReason: "toolUse" }),
    fauxAssistantMessage([fauxText("Set.")]),
  ]);
  await pi.session.prompt("check my price every weekday at 8:30");
  return until(() => Object.entries(pi.cards())[0], "the task's card");
}

it("a task cx makes in the conversation shows as its card, and the page's presses go through the scheduler's own commands", async () => {
  const pi = await box([boardCards]);
  try {
    const [file, card] = await withTask(pi);
    expect(card).toMatch(/^---\nkind: "task"\ntype: "schedule"\nid: "[0-9a-f-]{36}"\nname: "Price check"\nschedule: \{"type":"cron","expr":"30 8 \* \* 1-5"\}\nenabled: true\nnext: "[^"]+"\n---\n$/);

    writeFileSync(join(pi.tab, file), pressed(card, "off"));
    const off = await until(() => (pi.cards()[file]?.includes("enabled: false") ? pi.cards()[file] : undefined), "the task off");
    expect(off).not.toContain("press:");
    expect(off).not.toContain("next:");

    writeFileSync(join(pi.tab, file), pressed(off, "on"));
    const on = await until(() => (pi.cards()[file]?.includes("enabled: true") && !pi.cards()[file]?.includes("press:") ? pi.cards()[file] : undefined), "the task on");
    expect(on).toContain("next:");

    pi.faux.setResponses([fauxAssistantMessage([fauxText("$19.99, unchanged.")])]);
    writeFileSync(join(pi.tab, file), pressed(on, "run"));
    const ran = await until(() => (pi.cards()[file]?.includes('"status":"success"') ? pi.cards()[file] : undefined), "the run done");
    expect(ran).not.toContain("press:");
    await until(() => (users(pi.session).includes("Check my top listing's price") ? true : undefined), "the run's prompt in the conversation");

    expect(users(pi.session).filter((one) => one.startsWith("/cron"))).toEqual([]);
    expect(pi.notices).toEqual(["Disabled: Price check", "Enabled: Price check", "Triggered: Price check"]);
  } finally {
    await pi.close();
  }
}, 30_000);

it("a switch acts during a turn under way, with no message queued and no model call", async () => {
  const pi = await box([boardCards]);
  let release: (() => void) | undefined;
  let turn: Promise<unknown> | undefined;
  try {
    const [file, card] = await withTask(pi);
    pi.faux.setResponses([async () => { await new Promise<void>((done) => { release = done; }); return fauxAssistantMessage("Held turn done."); }]);
    turn = pi.session.prompt("Start a held turn");
    await until(() => release, "the turn under way");
    const calls = pi.faux.state.callCount;
    writeFileSync(join(pi.tab, file), pressed(card, "off"));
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

it("a run the scheduler declines, its task turned off meanwhile, ends: the card back without the press, nothing handed to cx", async () => {
  const pi = await box([boardCards]);
  try {
    const [file, card] = await withTask(pi);
    const id = JSON.parse(/^id: (.*)$/m.exec(card)![1]!) as string;
    await pi.session.prompt(`/cron disable ${id}`);
    await until(() => (pi.cards()[file]?.includes("enabled: false") ? true : undefined), "turned off elsewhere");
    const calls = pi.faux.state.callCount;
    // A run pressed on the row as it stood before.
    writeFileSync(join(pi.tab, file), pressed(card, "run"));
    await until(() => (pi.notices.includes("Triggered: Price check") ? true : undefined), "the scheduler's command returned");
    const ended = await until(() => (pi.cards()[file]?.includes("press:") ? undefined : pi.cards()[file]), "the press ended");
    expect(ended).toContain("enabled: false");
    expect(ended).not.toContain("last:");
    expect(pi.faux.state.callCount).toBe(calls);
    expect(users(pi.session)).not.toContain("Check my top listing's price");
  } finally {
    await pi.close();
  }
}, 30_000);

it("a run whose registered command throws ends the same way and is not sent again", async () => {
  let threw = 0;
  const throwing = (api: ExtensionAPI): ExtensionAPI => ({
    ...api,
    registerCommand: (name, command) => api.registerCommand(name, { ...command, handler: async (args, ctx) => {
      if (name === "cron" && args.startsWith("run ")) { threw++; throw new Error("fixture command error"); }
      return command.handler(args, ctx);
    } }),
  });
  const pi = await box([boardCards], throwing);
  try {
    const [file, card] = await withTask(pi);
    const calls = pi.faux.state.callCount;
    writeFileSync(join(pi.tab, file), pressed(card, "run"));
    await until(() => (pi.cards()[file]?.includes("press:") ? undefined : true), "the press ended");
    expect(threw).toBe(1);
    expect(pi.cards()[file]).not.toContain("last:");
    expect(pi.faux.state.callCount).toBe(calls);
  } finally {
    await pi.close();
  }
}, 30_000);
