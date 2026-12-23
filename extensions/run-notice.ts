import { join } from "node:path";
import { isProjectTrusted } from "@amaster.ai/pi-shared/settings";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { CHILD, conversationKey, dataDirOf, namedHelper, readTasks, RUN_STATE, type Stored } from "./board-cards.js";

export { RUN_STATE };

/** The type pi records a scheduled run under; the chat heads it by the package's `comchatx.notices`. */
export const RUN_TYPE = "cx-schedule.run";

/**
 * This package's word that a task whose prompt names a helper on its first line is due, `{ version: 1, key, prompt, name? }`, on the
 * session's bus: the key the task's id, the prompt whole, and the name the task's own. The bus calls each listener before `emit` returns,
 * so a package that runs the task sets `taken` on it; untaken, the run goes to cx as any run.
 */
export const DUE = "cx-schedule:due:v1";
export type Due = { readonly version: 1; readonly key: string; readonly prompt: string; readonly name?: string; taken?: unknown };


/**
 * Whether the words are a scheduled run's: the prompt of a task of this conversation that its file shows as handing its prompt to cx
 * now. The scheduler writes `running` before it hands the prompt over, and hands it over as an extension's message.
 */
export function isRun(dataDir: string, conversation: string, words: string): boolean {
  return runOf(dataDir, conversation, words) !== undefined;
}

/** The task whose run the words are, as `isRun` finds it; none where they are no run of this conversation's. */
export function runOf(dataDir: string, conversation: string, words: string): Stored | undefined {
  return runsOf(dataDir, conversation, words)[0];
}

/** Every task of this conversation the file shows handing these words over now, in the file's order. */
function runsOf(dataDir: string, conversation: string, words: string): readonly Stored[] {
  return readTasks(join(dataDir, `tasks-${conversation}.json`)).filter((task) =>
    typeof task === "object" && task !== null && task.lastStatus === "running" && task.prompt === words);
}

/**
 * A scheduled run goes to cx as the package's notice, under its heading, not as a message the seller wrote: the scheduler's prompt is
 * taken at pi's `input` and sent again by `sendMessage`, which starts a turn as the scheduler's would, after any turn under way. A run
 * whose prompt names a helper on its first line is said due on `DUE`, and a package that takes it runs it with no turn of cx's; where none
 * takes it, it goes to cx as any run.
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
    // A message steered in while cx works, after a tool's call, joins the run; one that comes once cx has answered is the queue's next
    // follow-up, and what follows answers it.
    if (stop !== "toolUse") answered();
    if (message.role !== "custom" || message.customType !== RUN_TYPE) return;
    const at = handed.findIndex((one) => one.words === message.content);
    if (at < 0) return;
    const [run] = handed.splice(at, 1);
    answering = { key: run!.key, at: run!.at };
    stop = undefined;
  });
  pi.on("agent_end", answered);
  // pi works off its follow-ups before it settles: a run still waiting then will never come (a Stop cleared it, or the turn ended in an
  // error), so it is said stopped, or failed where no Stop did it, and its task let go; the run being answered likewise.
  const letGo = (): void => {
    answered();
    for (const run of handed.splice(0)) say(run.key, stop === "aborted" ? "stopped" : "failed", Date.now(), run.at);
    stop = undefined;
  };
  pi.on("agent_settled", letGo);
  pi.on("session_start", (_event, ctx) => {
    held = { dataDir: dataDirOf(ctx.cwd, isProjectTrusted(ctx)), conversation: conversationKey(ctx.sessionManager.getSessionId()) };
  });
  pi.on("session_shutdown", () => { held = undefined; handed.length = 0; answering = undefined; });
  pi.on("input", (event, ctx) => {
    // A run whose start pi refused (no model it can call) never settles: at rest, nothing handed over is still to come.
    if (ctx.isIdle()) letGo();
    const runs = event.source !== "extension" || event.images !== undefined || held === undefined ? [] : runsOf(held.dataDir, held.conversation, event.text);
    // Two tasks with the same words due together are both running in the file: the run is the one not already in hand.
    const inHand = (one: Stored): boolean => answering?.key === String(one.id) || handed.some((run) => run.key === String(one.id));
    const run = runs.find((one) => !inHand(one)) ?? runs[0];
    if (run === undefined) return { action: "continue" };
    if (namedHelper(event.text) !== undefined) {
      // The task's id is its key: a task already waiting for its helper is not added again.
      const name = typeof run.name === "string" && run.name.trim() !== "" ? run.name.trim() : undefined;
      const due: Due = { version: 1, key: String(run.id), prompt: event.text, ...(name === undefined ? {} : { name }) };
      pi.events.emit(DUE, due);
      if (due.taken !== undefined && due.taken !== null && due.taken !== false) return { action: "handled" };
    }
    const key = String(run.id);
    // A run of a task whose run before is still waiting for cx or being answered is passed over, as a time missed while the computer is off.
    if (answering?.key === key || handed.some((one) => one.key === key)) return { action: "handled" };
    const at = Date.now();
    handed.push({ key, words: event.text, at });
    say(String(run.id), "running", at);
    // Accepted limit: with no model chosen pi refuses this and the words are dropped, while the scheduler has recorded the run `success`,
    // so a once-only task due then is spent unrun.
    pi.sendMessage({ customType: RUN_TYPE, content: event.text, display: true }, { triggerTurn: true, deliverAs: "followUp" });
    return { action: "handled" };
  });
}

export default function (pi: ExtensionAPI): void {
  runNotice(pi);
}
