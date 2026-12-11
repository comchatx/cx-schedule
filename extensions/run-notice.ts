import { join } from "node:path";
import { isProjectTrusted } from "@amaster.ai/pi-shared/settings";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { CHILD, conversationKey, dataDirOf, namedHelper, readTasks, type Stored } from "./board-cards.js";

/** The type pi records a scheduled run under; the chat heads it by the package's `comchatx.notices`. */
export const RUN_TYPE = "cx-schedule.run";

/**
 * cx-subagents' request to start a named helper's job, `{ version: 1, agent, task, key }`, the key the task's id, on the session's bus:
 * it comes back `taken` where that package is installed (its `DEVELOPING.md`, "A job another package asks for").
 */
export const HELPER_RUN = "cx-subagents:run:v1";

/**
 * Whether the words are a scheduled run's: the prompt of a task of this conversation that its file shows as handing its prompt to cx
 * now. The scheduler writes `running` before it hands the prompt over, and hands it over as an extension's message.
 */
export function isRun(dataDir: string, conversation: string, words: string): boolean {
  return runOf(dataDir, conversation, words) !== undefined;
}

/** The task whose run the words are, as `isRun` finds it; none where they are no run of this conversation's. */
export function runOf(dataDir: string, conversation: string, words: string): Stored | undefined {
  return readTasks(join(dataDir, `tasks-${conversation}.json`)).find((task) =>
    typeof task === "object" && task !== null && task.lastStatus === "running" && task.prompt === words);
}

/**
 * A scheduled run goes to cx as the package's notice, under its heading, not as a message the seller wrote: the scheduler's prompt is
 * taken at pi's `input` and sent again by `sendMessage`, which starts a turn as the scheduler's would, after any turn under way. A run
 * whose prompt names a helper on its first line goes to that helper instead, by cx-subagents, with no turn of cx's; where cx-subagents
 * does not take it, it goes to cx as any run.
 */
export function runNotice(pi: ExtensionAPI): void {
  if (process.env[CHILD] === "1") return;
  let held: { readonly dataDir: string; readonly conversation: string } | undefined;
  pi.on("session_start", (_event, ctx) => {
    held = { dataDir: dataDirOf(ctx.cwd, isProjectTrusted(ctx)), conversation: conversationKey(ctx.sessionManager.getSessionId()) };
  });
  pi.on("session_shutdown", () => { held = undefined; });
  pi.on("input", (event) => {
    const run = event.source !== "extension" || event.images !== undefined || held === undefined ? undefined : runOf(held.dataDir, held.conversation, event.text);
    if (run === undefined) return { action: "continue" };
    const named = namedHelper(event.text);
    if (named !== undefined) {
      // The task's id is its key: a task already waiting for its helper is not added again.
      const request: { version: 1; agent: string; task: string; key: string; taken?: boolean } = { version: 1, ...named, key: String(run.id) };
      pi.events.emit(HELPER_RUN, request);
      if (request.taken === true) return { action: "handled" };
    }
    pi.sendMessage({ customType: RUN_TYPE, content: event.text, display: true }, { triggerTurn: true, deliverAs: "followUp" });
    return { action: "handled" };
  });
}

export default function (pi: ExtensionAPI): void {
  runNotice(pi);
}
