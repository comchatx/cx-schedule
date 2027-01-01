import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ScheduledTask, ScheduledTaskCreateInput, ScheduledTaskUpdate, TaskChange, TaskScheduler, TaskSchedulerScope } from "@amaster.ai/pi-task-scheduler";
import { isProjectTrusted } from "@amaster.ai/pi-shared/settings";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { CHILD, dataDirOf, lockFile, namedHelper, tasksFile } from "./board-cards.js";

/** The folder of a helper's run, which the package that runs helpers hands the helper's pi: its `status.json` names the helper. */
export const RUN_ENV = "CX_HELPER_RUN";
/** Whose tasks a helper reaches, `{ file, lock, sessionId }` of cx's conversation: a helper's process has it from cx's, whose environment it is started with. */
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

type At = { readonly file: string; readonly lock: string; readonly sessionId: string };

/**
 * The scheduler a helper's tools work on: cx's tasks file, through the scheduler's own store, whose edits every process may make and the
 * one that runs the tasks picks up. This one is never started, so it runs nothing. The helper's tasks are those whose first line names it;
 * that line is put on here and taken off what goes back, and any other task is not there for it.
 */
async function ofHelper(agent: string, { file, lock, sessionId }: At): Promise<TaskScheduler> {
  const { PersistentTaskScheduler, JsonScheduledTaskStore, FileSchedulerLock } = await import("@amaster.ai/pi-task-scheduler");
  const own = (task: ScheduledTask | undefined): ScheduledTask | undefined => {
    const named = namedHelper(task?.prompt);
    return task !== undefined && named?.agent === agent ? { ...task, prompt: named.task } : undefined;
  };
  // Whose a task is, is read under the store's own write lock, from the row being changed: cx may give the task to another helper meanwhile.
  const store = new class extends JsonScheduledTaskStore {
    override modify(id: string, scope: TaskSchedulerScope, change: TaskChange, signal?: AbortSignal) { return super.modify(id, scope, (task) => own(task) && change(task), signal); }
  }(file);
  const all = new PersistentTaskScheduler({ store, lock: new FileSchedulerLock(lock), scope: { sessionId }, runner: async () => {} });
  const named = (prompt: string): string => `helper: ${agent}\n${namedHelper(prompt)?.task ?? prompt}`;
  const get = async (id: string): Promise<ScheduledTask | undefined> => own(await all.get(id));
  return {
    list: async () => (await all.list()).flatMap((task) => own(task) ?? []),
    get,
    create: async (input: ScheduledTaskCreateInput) => own(await all.create({ ...input, sessionId, prompt: named(input.prompt) })),
    update: async (id: string, input: ScheduledTaskUpdate) => own(await all.update(id, { ...input, ...(input.prompt === undefined ? {} : { prompt: named(input.prompt) }) })),
    // The store deletes by a task's conversation alone, so the task leaves cx's first, under the lock: from then on nobody can give it to another.
    delete: async (id: string) => { const gone = randomUUID(); return await store.modify(id, { sessionId }, (task) => ({ ...task, enabled: false, sessionId: gone })) !== undefined && await store.delete(id, { sessionId: gone }); },
    isActive: () => true,
  } as unknown as TaskScheduler;
}

/** What the scheduler says on pi's bus as a session starts, asking for settings. */
const CONFIGURE = "pi-task-scheduler:configure";

/**
 * The scheduler is a package of its own, which pi loads by its own record, and cx's is the one that runs the tasks. In a helper's pi it is
 * given cx's tasks to work on, so its tools are the same there. One that does not ask is an older one: a helper is then refused, its own
 * timer ending with its work. cx's pi says where its tasks are only once its own scheduler has asked: after an update an older one may
 * still be at work there, which would write over a helper's edit.
 */
export default function (pi: ExtensionAPI): void {
  if (process.env[CHILD] !== "1") {
    let at: string | undefined, asks = false;
    delete process.env[AT];
    const tell = (): void => { if (asks && at !== undefined) process.env[AT] = at; };
    pi.events.on(CONFIGURE, () => { asks = true; tell(); });
    pi.on("session_start", (_event, ctx) => {
      const sessionId = ctx.sessionManager.getSessionId(), dataDir = dataDirOf(ctx.cwd, isProjectTrusted(ctx));
      at = JSON.stringify({ file: tasksFile(dataDir, sessionId), lock: lockFile(dataDir, sessionId), sessionId });
      tell();
    });
    return;
  }
  const name = nameOf(), at = process.env[AT];
  let reaches = false;
  pi.events.on(CONFIGURE, (asked) => {
    if (name === undefined || at === undefined || (asked as { version?: unknown }).version !== 1) return;
    reaches = true;
    const made = ofHelper(name, JSON.parse(at) as At), to = (op: string) => async (...args: unknown[]) => (await made as unknown as Record<string, (...given: unknown[]) => unknown>)[op]!(...args);
    (asked as { use(config: unknown): void }).use({ scheduler: { ...Object.fromEntries(["list", "get", "create", "update", "delete"].map((op) => [op, to(op)])), isActive: () => true } });
  });
  pi.on("tool_call", (event) => {
    if (!event.toolName.startsWith("scheduler_")) return undefined;
    if (!reaches) return { block: true, reason: refusal(event.toolName, name) };
    if (event.toolName === "scheduler_run_now") return { block: true, reason: "Not run: a helper's task runs at its own times. Only cx can run one at once." };
    const { prompt } = event.input as { prompt?: unknown };
    return typeof prompt === "string" && prompt.trim() === "" ? { block: true, reason: "Nothing was written: the prompt has no words." } : undefined;
  });
}
