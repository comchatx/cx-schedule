import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { boardCards, OLD_TAB } from "../extensions/board-cards.js";
import { box, until } from "./box.js";

it("on pi, takes in the old tab of the person and of the organisation at the reload after an update: the mirror re-syncs, cx-background's rows and the seller's file stay", async () => {
  const pi = await box([boardCards], (one) => one, true);
  try {
    pi.faux.setResponses([
      fauxAssistantMessage([fauxToolCall("scheduler_create", { name: "Price check", prompt: "Check my top listing's price", type: "cron", schedule: "30 8 * * 1-5" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("Set.")]),
    ]);
    await pi.session.prompt("check my price every weekday at 8:30");
    const [file, card] = await until(() => Object.entries(pi.cards())[0], "the task's card");
    // The board as the version before left it: the same card, a card of a task since gone, a file of the seller's, the organisation's tab.
    const person = join(pi.tab, "..");
    const org = join(pi.orgTab, "..");
    mkdirSync(join(person, OLD_TAB), { recursive: true });
    writeFileSync(join(person, OLD_TAB, file), card);
    writeFileSync(join(person, OLD_TAB, "schedule-0f0e0d0c-0000-4000-8000-000000000000.md"), "---\nkind: \"task\"\nname: \"Gone\"\n---\n");
    writeFileSync(join(person, OLD_TAB, "notes.md"), "Mine.");
    // A row of cx-background's, which writes in the same tab: not the mirror's, so taken in as it is.
    writeFileSync(join(person, OLD_TAB, "command-4242-bg1-1765185300000.md"), "---\nkind: \"command\"\n---\n");
    mkdirSync(join(org, OLD_TAB), { recursive: true });
    writeFileSync(join(org, OLD_TAB, "schedule-1a1b1c1d-0000-4000-8000-000000000000.md"), "---\nkind: \"task\"\nname: \"Theirs\"\nowner: \"acct-other\"\n---\n");

    await pi.session.reload();

    expect([existsSync(join(person, OLD_TAB)), existsSync(join(org, OLD_TAB))]).toEqual([false, false]);
    expect(readdirSync(pi.tab).filter((one) => !one.startsWith(".")).sort()).toEqual([file, "command-4242-bg1-1765185300000.md", "notes.md"].sort());
    expect([pi.cards()[file], readFileSync(join(pi.tab, "notes.md"), "utf8")]).toEqual([card, "Mine."]);
    expect(Object.keys(pi.orgCards())).toEqual(["schedule-1a1b1c1d-0000-4000-8000-000000000000.md"]);
  } finally {
    await pi.close();
  }
}, 60_000);
