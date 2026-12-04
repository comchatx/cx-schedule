import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import { expect, it } from "vitest";
import { boardCards } from "../extensions/board-cards.js";
import { box, until, users } from "./box.js";

const pressed = (card: string, what: string): string => card.replace(/\n---\n$/, `\npress: ${JSON.stringify(what)}\n---\n`);

it("a task cx makes in the conversation shows as its card, and the page's presses go through the scheduler's own commands", async () => {
  const pi = await box(boardCards);
  try {
    pi.faux.setResponses([
      fauxAssistantMessage([fauxToolCall("scheduler_create", { name: "Price check", prompt: "Check my top listing's price", type: "cron", schedule: "30 8 * * 1-5" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("Set.")]),
    ]);
    await pi.session.prompt("check my price every weekday at 8:30");
    const [file, card] = await until(() => Object.entries(pi.cards())[0], "the task's card");
    expect(card).toMatch(/^---\nkind: "task"\ntype: "schedule"\nid: "[0-9a-f-]{36}"\nconversation: "[0-9a-f]{64}"\nheld: true\nname: "Price check"\nschedule: \{"type":"cron","expr":"30 8 \* \* 1-5"\}\nenabled: true\nnext: "[^"]+"\n---\n$/);

    // Off, by the switch.
    writeFileSync(join(pi.tab, file), pressed(card, "off"));
    const off = await until(() => (pi.cards()[file]?.includes("enabled: false") ? pi.cards()[file] : undefined), "the task off");
    expect(off).not.toContain("press:");
    expect(off).not.toContain("next:");

    // On again.
    writeFileSync(join(pi.tab, file), pressed(off, "on"));
    const on = await until(() => (pi.cards()[file]?.includes("enabled: true") ? pi.cards()[file] : undefined), "the task on");
    expect(on).toContain("next:");

    // Run now: the scheduler hands its prompt to cx, which answers; the card shows the run done.
    pi.faux.setResponses([fauxAssistantMessage([fauxText("$19.99, unchanged.")])]);
    writeFileSync(join(pi.tab, file), pressed(on, "run"));
    const ran = await until(() => (pi.cards()[file]?.includes('"status":"success"') ? pi.cards()[file] : undefined), "the run done");
    expect(ran).not.toContain("press:");
    await until(() => (users(pi.session).includes("Check my top listing's price") ? true : undefined), "the run's prompt in the conversation");

    // No press left a message of its own: the commands ran as commands. What the seller saw is the scheduler's notice.
    expect(users(pi.session).filter((one) => one.startsWith("/cron"))).toEqual([]);
    expect(pi.notices).toEqual(["Disabled: Price check", "Enabled: Price check", "Triggered: Price check"]);
  } finally {
    await pi.close();
  }
}, 30_000);
