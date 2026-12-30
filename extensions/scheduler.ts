// The scheduler's own extension comes first: its main file imports it back, and pi's loader fails where the main file is read before it.
import upstream from "@amaster.ai/pi-task-scheduler/extension";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { connect, createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isProjectTrusted } from "@amaster.ai/pi-shared/settings";
import { PersistentTaskScheduler, ScheduleValidationError, type ScheduledTask, type ScheduledTaskCreateInput, type ScheduledTaskUpdate, type TaskScheduler } from "@amaster.ai/pi-task-scheduler";
import { FileSchedulerLock, JsonScheduledTaskStore } from "@amaster.ai/pi-task-scheduler/stores";
import { DefaultPackageManager, type ExtensionAPI, getAgentDir, SettingsManager } from "@earendil-works/pi-coding-agent";
import { CHILD, conversationKey, dataDirOf, freeLockOfEarlierLife, lockFile, namedHelper, tasksFile } from "./board-cards.js";

/** The folder of a helper's run, which the package that runs helpers hands the helper's pi: its `status.json` names the helper. */
export const RUN_ENV = "CX_HELPER_RUN";
/** The socket where cx's pi answers its helpers' calls: a helper's process has it from cx's, whose environment it is started with. */
export const AT = "CX_SCHEDULE_AT";

/** The helper's name as a task's first line takes it (`helper: <name>`); none where its run does not say one. */
function nameOf(): string | undefined {
  try {
    const { agent } = JSON.parse(readFileSync(join(process.env[RUN_ENV] ?? "", "status.json"), "utf8")) as { agent?: unknown };
    return typeof agent === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(agent) ? agent : undefined;
  } catch {
    return undefined;
  }
}

/** What a helper is told where pi loads the scheduler by a record of its own: nothing was done, why, and how the task comes to stand. */
function refusal(tool: string, name: string | undefined): string {
  if (tool !== "scheduler_create") return "Not done: scheduled tasks are held in cx's conversation, not here. Only cx can list, change, run or delete them; what you ask of cx goes in your answer.";
  const first = name === undefined ? "" : ` For the task to run as you, its prompt's first line is \`helper: ${name}\`.`;
  return `Not made: a task made here would never run, because its timer ends with your work. cx can make it with its own scheduler_create once your answer reaches it: the answer carries the task's name, type, schedule and prompt.${first}`;
}

/** One call of a helper's on the scheduler: which helper, which of the scheduler's calls, and what it was given. */
export type Call = { readonly agent: string; readonly op: string; readonly args: readonly unknown[] };

/**
 * A helper's call, done by cx's scheduler on that helper's tasks alone, which are those whose first line names it. That line is put on
 * here and taken off what goes back, so a helper writes and reads its prompt without it. Any other task is not there for it. What that line
 * cannot say, a name it does not take or a prompt with no words, is refused before anything is written: the task would be cx's.
 */
export async function forHelper(scheduler: TaskScheduler, sessionId: string, { agent, op, args: [first, second] }: Call): Promise<unknown> {
  const own = (task: ScheduledTask | undefined): ScheduledTask | undefined => {
    const named = namedHelper(task?.prompt);
    return task !== undefined && named?.agent === agent ? { ...task, prompt: named.task } : undefined;
  };
  const named = (prompt: unknown): string => {
    if (typeof prompt !== "string" || prompt.trim() === "") throw new ScheduleValidationError("prompt_required", "Nothing was written: the prompt has no words.");
    const whole = `helper: ${agent}\n${namedHelper(prompt)?.task ?? prompt}`;
    if (namedHelper(whole)?.agent !== agent) throw new ScheduleValidationError("helper_name", "Nothing was written: a helper's scheduled task carries the helper's name, and only a name that begins with a letter or a digit can stand there. This helper's does not. cx can make the task as its own.");
    return whole;
  };
  if (op === "list") return (await scheduler.list()).flatMap((task) => own(task) ?? []);
  if (op === "create") {
    const input = first as ScheduledTaskCreateInput;
    return own(await scheduler.create({ ...input, sessionId, prompt: named(input.prompt) }));
  }
  const id = String(first), task = own(await scheduler.get(id));
  if (op === "delete") return task !== undefined && await scheduler.delete(id);
  if (op === "get" || task === undefined) return task;
  if (op === "runNow") return own(await scheduler.runNow(id));
  if (op !== "update") throw new Error(`The scheduler has no ${op}.`);
  const input = second as ScheduledTaskUpdate;
  return own(await scheduler.update(id, { ...input, ...(input.prompt === undefined ? {} : { prompt: named(input.prompt) }) }));
}

/** Answers calls at the socket, a line of JSON each way. Where it cannot open, a helper's call fails with the reason and nothing else does. */
function serve(at: string, answer: (call: Call) => Promise<unknown>): Server {
  rmSync(at, { force: true });
  return createServer((line) => {
    let said = "";
    line.setEncoding("utf8").on("error", () => {}).on("data", async (piece) => {
      said += piece;
      if (!said.endsWith("\n")) return;
      try { line.end(JSON.stringify({ value: await answer(JSON.parse(said) as Call) })); } catch (error) { line.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error), ...(error instanceof ScheduleValidationError ? { code: error.code } : {}) })); }
    });
  }).on("error", () => {}).listen(at);
}

/** One call from a helper's pi to cx's. */
const call = (one: Call): Promise<unknown> => new Promise((done, fail) => {
  let said = "";
  const line = connect(process.env[AT] ?? "", () => { line.write(`${JSON.stringify(one)}\n`); });
  line.setEncoding("utf8").on("data", (piece) => { said += piece; }).on("error", fail).on("end", () => {
    try {
      const { value, error, code } = JSON.parse(said) as { value?: unknown; error?: string; code?: string };
      if (error === undefined) done(value); else fail(code === undefined ? new Error(error) : new ScheduleValidationError(code, error));
    } catch (error) { fail(error); }
  });
});

/** The scheduler as a helper's pi holds it: every call is cx's scheduler's to do. */
function fromHelper(): TaskScheduler {
  const agent = nameOf() ?? "";
  const to = (op: string) => (...args: unknown[]) => call({ agent, op, args });
  return { ...Object.fromEntries(["list", "get", "create", "update", "delete", "runNow"].map((op) => [op, to(op)])), isActive: () => true } as unknown as TaskScheduler;
}

/** This conversation's one scheduler, on the file and the lock the scheduler's own extension would use, running a task as it would. */
async function made(pi: ExtensionAPI, sessionId: string, dataDir: string): Promise<PersistentTaskScheduler> {
  const file = tasksFile(dataDir, sessionId), store = new JsonScheduledTaskStore(file);
  // As the scheduler's own start does: a conversation with no file of its own takes its tasks from the one file all conversations had.
  if (!existsSync(file)) for (const task of await new JsonScheduledTaskStore(join(dataDir, "tasks.json")).list({ sessionId })) await store.create(task);
  freeLockOfEarlierLife(dataDir, sessionId);
  const scheduler = new PersistentTaskScheduler({
    store, lock: new FileSchedulerLock(lockFile(dataDir, sessionId)), scope: { sessionId },
    runner: async (task) => { pi.sendUserMessage(task.prompt, { deliverAs: "followUp" }); },
  });
  await scheduler.start();
  return scheduler;
}

const RECORD = "npm:@amaster.ai/pi-task-scheduler";
/** Whether the computer's list holds the scheduler's own record switched off, as the Plugins page writes it: loading nothing. */
const switchedOff = (cwd: string, projectTrusted: boolean): boolean =>
  (SettingsManager.create(cwd, getAgentDir(), { projectTrusted }).getProjectSettings().packages ?? []).some((one) =>
    typeof one === "object" && (one.source === RECORD || one.source.startsWith(`${RECORD}@`)) && one.extensions?.length === 0);

/** The scheduler's own record taken off the computer's list, as pi's own remove takes it: from the next start the one here is the one. */
async function leaveList(cwd: string): Promise<void> {
  const agentDir = getAgentDir(), settingsManager = SettingsManager.create(cwd, agentDir, { projectTrusted: true });
  if (new DefaultPackageManager({ cwd, agentDir, settingsManager }).removeSourceFromSettings(RECORD, { local: true })) await settingsManager.flush();
}

/**
 * The scheduler, loaded by this package: cx's pi holds the one there is, and in a helper's pi the same tools reach it, so a helper makes
 * and keeps its own tasks as cx does. Where pi loads the scheduler by a record of its own too, that one stays the only one and this
 * package leaves it alone, since two would run each task twice: a helper is then refused, its own timer ending with its work, and the record leaves the list, so
 * the next start loads this package's.
 */
export default function (pi: ExtensionAPI): void {
  const helper = process.env[CHILD] === "1";
  let ours = false, server: Server | undefined, scheduler: PersistentTaskScheduler | undefined;
  pi.on("tool_call", (event) => (helper && !ours && event.toolName.startsWith("scheduler_") ? { block: true, reason: refusal(event.toolName, nameOf()) } : undefined));
  pi.on("session_start", async (event, ctx) => {
    // Every package's commands stand before a session starts, whatever the order the packages load in.
    if (!ours && pi.getCommands().some((one) => one.name === "cron")) {
      if (!helper && isProjectTrusted(ctx)) await leaveList(ctx.cwd);
      return;
    }
    // The seller switched the scheduler off: their tasks stay still, and the record stays as they left it.
    if (!ours && switchedOff(ctx.cwd, isProjectTrusted(ctx))) return;
    ours = true;
    if (!helper) {
      const sessionId = ctx.sessionManager.getSessionId();
      const own = scheduler = await made(pi, sessionId, dataDirOf(ctx.cwd, isProjectTrusted(ctx)));
      const at = process.env[AT] = join(tmpdir(), `cx-schedule-${conversationKey(sessionId).slice(0, 16)}.sock`);
      server = serve(at, (one) => forHelper(own, sessionId, one));
    }
    // It is loaded as this session starts, so its own start is called here: pi has already read who listens for it.
    let start: ((...given: unknown[]) => unknown) | undefined;
    const on = (name: string, does: (...given: unknown[]) => unknown): void => { if (name === "session_start") start = does; else (pi.on as (name: string, does: unknown) => void)(name, does); };
    upstream({ ...pi, on } as unknown as ExtensionAPI, { scheduler: scheduler ?? fromHelper() });
    await start?.(event, ctx);
  });
  pi.on("session_shutdown", async () => { server?.close(); await scheduler?.stop(); });
}
