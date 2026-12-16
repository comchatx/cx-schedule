import { join } from "node:path";
import { isProjectTrusted } from "@amaster.ai/pi-shared/settings";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { CHILD, conversationKey, dataDirOf, namedHelper, readTasks, RUN_STATE, type Stored } from "./board-cards.js";

export { RUN_STATE };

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
  // Runs handed to cx and not yet in its turn, in the order sent; the one cx is answering; how its last reply ended.
  const handed: { readonly key: string; readonly words: string; readonly at: number }[] = [];
  let answering: { readonly key: string; readonly at: number } | undefined;
  let stop: unknown;
  const say = (key: string, state: string, at: number, started?: number): void => {
    pi.events.emit(RUN_STATE, { version: 1, key, state, at, ...(started === undefined ? {} : { started }) });
  };
  const answered = (): void => {
    if (answering === undefined) return;
    say(answering.key, stop === "error" ? "failed" : stop === "aborted" ? "stopped" : "done", Date.now(), answering.at);
    answering = undefined;
  };
  pi.on("message_end", (event) => {
    const message = event.message as { role?: unknown; customType?: unknown; content?: unknown; stopReason?: unknown };
    if (message.role === "assistant") { stop = message.stopReason; return; }
    if (message.role !== "user" && message.role !== "custom") return;
    // Another message in cx's turn ends the run cx was answering: what follows answers that message.
    answered();
    if (message.role !== "custom" || message.customType !== RUN_TYPE) return;
    const at = handed.findIndex((one) => one.words === message.content);
    if (at < 0) return;
    const [run] = handed.splice(at, 1);
    answering = { key: run!.key, at: run!.at };
    stop = undefined;
  });
  pi.on("agent_end", answered);
  pi.on("session_start", (_event, ctx) => {
    held = { dataDir: dataDirOf(ctx.cwd, isProjectTrusted(ctx)), conversation: conversationKey(ctx.sessionManager.getSessionId()) };
  });
  pi.on("session_shutdown", () => { held = undefined; handed.length = 0; answering = undefined; });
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
    const key = String(run.id);
    // A run of a task whose run before is still waiting for cx or being answered is passed over, as a time missed while the computer is off.
    if (answering?.key === key || handed.some((one) => one.key === key)) return { action: "handled" };
    const at = Date.now();
    handed.push({ key, words: event.text, at });
    say(String(run.id), "running", at);
    pi.sendMessage({ customType: RUN_TYPE, content: event.text, display: true }, { triggerTurn: true, deliverAs: "followUp" });
    return { action: "handled" };
  });
}

export default function (pi: ExtensionAPI): void {
  runNotice(pi);
}
