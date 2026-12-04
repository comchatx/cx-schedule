import { join } from "node:path";
import { isProjectTrusted } from "@amaster.ai/pi-shared/settings";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { CHILD, conversationKey, dataDirOf, readTasks } from "./board-cards.js";

/** The type pi records a scheduled run under; the chat heads it by the package's `comchatx.notices`. */
export const RUN_TYPE = "cx-schedule.run";

/**
 * Whether the words are a scheduled run's: the prompt of a task of this conversation that its file shows as handing its prompt to cx
 * now. The scheduler writes `running` before it hands the prompt over, and hands it over as an extension's message.
 */
export function isRun(dataDir: string, conversation: string, words: string): boolean {
  return readTasks(join(dataDir, `tasks-${conversation}.json`)).some((task) =>
    typeof task === "object" && task !== null && task.lastStatus === "running" && task.prompt === words);
}

/**
 * A scheduled run goes to cx as the package's notice, under its heading, not as a message the seller wrote: the scheduler's prompt is
 * taken at pi's `input` and sent again by `sendMessage`, which starts a turn as the scheduler's would, after any turn under way.
 */
export function runNotice(pi: ExtensionAPI): void {
  if (process.env[CHILD] === "1") return;
  let held: { readonly dataDir: string; readonly conversation: string } | undefined;
  pi.on("session_start", (_event, ctx) => {
    held = { dataDir: dataDirOf(ctx.cwd, isProjectTrusted(ctx)), conversation: conversationKey(ctx.sessionManager.getSessionId()) };
  });
  pi.on("session_shutdown", () => { held = undefined; });
  pi.on("input", (event) => {
    if (event.source !== "extension" || event.images !== undefined || held === undefined || !isRun(held.dataDir, held.conversation, event.text)) return { action: "continue" };
    pi.sendMessage({ customType: RUN_TYPE, content: event.text, display: true }, { triggerTurn: true, deliverAs: "followUp" });
    return { action: "handled" };
  });
}

export default function (pi: ExtensionAPI): void {
  runNotice(pi);
}
