import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { JsonScheduledTaskStore } from "@amaster.ai/pi-task-scheduler/stores";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import { expect, it } from "vitest";
import { boardCards } from "../extensions/board-cards.js";
import { box } from "./box.js";

// The page sends each press's command at the press, so a row's off and on reach pi in the order pressed and are run as they come: the
// scheduler must write them in that order, the first made slow where a slow computer is.
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const proto = JsonScheduledTaskStore.prototype as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
const save = proto["save"]!;
/** How long the next save is held, once: a write on a slow disk. */
let slowNext = 0;
proto["save"] = async function (this: unknown) {
  const held = slowNext;
  slowNext = 0;
  if (held > 0) await pause(held);
  return save.call(this);
};

const LONG = 240_000;
for (const where of ["the first's write", "a hold both wait behind, released in the order they came"] as const) {
  it(`ends on, ten times of ten, where off and then on are sent two seconds apart and ${where} takes nine seconds`, async () => {
    const pi = await box([boardCards]);
    try {
      pi.faux.setResponses([
        fauxAssistantMessage([fauxToolCall("scheduler_create", { name: "A", prompt: "Check A", type: "cron", schedule: "30 8 * * 1-5" })], { stopReason: "toolUse" }),
        fauxAssistantMessage([fauxText("Set.")]),
      ]);
      await pi.session.prompt("make A");
      const file = join(pi.data, readdirSync(pi.data).find((one) => /^tasks-[0-9a-f]{64}\.json$/.test(one))!);
      const id = (JSON.parse(readFileSync(file, "utf8")) as { id: string; name: string }[]).find((one) => one.name === "A")!.id;
      const ends: (boolean | undefined)[] = [];
      for (let n = 0; n < 10; n++) {
        let off: Promise<void>;
        let on: Promise<void>;
        if (where === "the first's write") {
          slowNext = 9000;
          off = pi.session.prompt(`/cron disable ${id}`);
          await pause(2000);
          on = pi.session.prompt(`/cron enable ${id}`);
        } else {
          // As the box's held reload: each command waits on it and is let go in the order it came.
          let open!: () => void;
          const hold = new Promise<void>((done) => { open = done; });
          off = hold.then(() => pi.session.prompt(`/cron disable ${id}`));
          await pause(2000);
          on = hold.then(() => pi.session.prompt(`/cron enable ${id}`));
          await pause(7000);
          open();
        }
        await Promise.all([off, on]);
        ends.push((JSON.parse(readFileSync(file, "utf8")) as { id: string; enabled: boolean }[]).find((one) => one.id === id)?.enabled);
      }
      expect(ends).toEqual(Array(10).fill(true));
    } finally { await pi.close(); }
  }, LONG);
}
