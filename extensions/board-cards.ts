import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, watch, writeFileSync, type FSWatcher } from "node:fs";
import { join } from "node:path";
import { isProjectTrusted, loadPiSettings, resolveHome } from "@amaster.ai/pi-shared/settings";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/** The board's tab the package's page is declared for (`package.json`, `comchatx.board`). */
export const TAB = "后台任务";
/** The environment the computer hands each person's pi, naming that person's board. */
export const PERSON_FACTS = "CX_PERSON_FACTS";
/** pi-subagents' mark of the process that hosts helpers' sessions: no scheduler of the seller's conversations runs there. */
export const CHILD = "PI_SUBAGENT_CHILD";
/** The package's own command, which its page calls through the board. */
export const COMMAND = "cx-background";
/** The scheduler's own settings key, where the box points its `dataDir`. */
export const SETTINGS_KEY = "pi-scheduler";
/** A card of this package's in the tab; the tab's other files are not this package's. */
const PREFIX = "schedule-";
const ID = /^[A-Za-z0-9_-]{1,80}$/;
const PERSON = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
/** One task as the scheduler keeps it (`@amaster.ai/pi-task-scheduler`, `ScheduledTask`), what the card reads of it. */
export type Stored = {
  readonly id?: unknown; readonly name?: unknown; readonly prompt?: unknown; readonly type?: unknown; readonly schedule?: unknown;
  readonly enabled?: unknown; readonly nextRunAt?: unknown; readonly lastRunAt?: unknown; readonly lastStatus?: unknown;
  readonly runHistory?: unknown;
};

/** A row's facts, each as the scheduler stored it: the card is a view of the task file and keeps nothing of its own. */
export type Card = {
  readonly file: string;
  readonly id: string;
  readonly name: string;
  readonly schedule: { readonly type: string; readonly expr: string };
  readonly enabled: boolean;
  readonly next?: string;
  readonly last?: { readonly status: "running" | "success" | "error"; readonly at: string };
  /** What the scheduler keeps of the task's history (at most 25, the oldest first): each run, pause and resume, with when it began. */
  readonly runs: readonly Run[];
};
export type Run = { readonly status: "running" | "success" | "error" | "paused" | "resumed"; readonly at: string };

/** The scheduler's key for a conversation (`sessionStorageKey`): the sha256 of its id, in hexadecimal. */
export const conversationKey = (sessionId: string): string => createHash("sha256").update(sessionId).digest("hex");
/** The task file the scheduler of this conversation holds, by the scheduler's own name for it. */
export const tasksFile = (dataDir: string, sessionId: string): string => join(dataDir, `tasks-${conversationKey(sessionId)}.json`);

/** Where the scheduler keeps its task files: its own `pi-scheduler.dataDir` setting, read as the scheduler reads it, else its default. */
export function dataDirOf(cwd: string, projectTrusted: boolean): string {
  const settings = loadPiSettings<{ readonly dataDir?: unknown }>(SETTINGS_KEY, { cwd, projectTrusted });
  return typeof settings.dataDir === "string" && settings.dataDir.trim() !== "" ? settings.dataDir.trim() : join(resolveHome(), "data");
}

/** The person's board: the one the computer names (`CX_PERSON_FACTS`), else the one person's directory under `board/`, else none. */
export function personDir(cwd: string, facts: string | undefined = process.env[PERSON_FACTS]): string | undefined {
  const named = facts === undefined ? undefined : /Their board directory is (.+?)\/?\.\s*$/m.exec(facts)?.[1];
  if (named !== undefined && named.trim() !== "") return named.trim();
  let people: string[];
  try {
    people = readdirSync(join(cwd, "board"), { withFileTypes: true }).filter((one) => one.isDirectory()).map((one) => one.name);
  } catch {
    return undefined;
  }
  return people.length === 1 && PERSON.test(people[0]!) ? join(cwd, "board", people[0]!) : undefined;
}

const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() !== "" ? value : undefined);
const when = (value: unknown): string | undefined => (typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : undefined);
const STATUSES = new Set(["running", "success", "error"]);
const KEPT = new Set([...STATUSES, "paused", "resumed"]);
const history = (task: Stored): readonly { readonly status?: unknown; readonly createdAt?: unknown }[] => (Array.isArray(task.runHistory) ? task.runHistory : []);

/** When the last run began or ended, as the sheet reads it: a success's `lastRunAt`; a failure's or a hand-over's own entry's start. */
function lastOf(task: Stored): Card["last"] {
  const status = task.lastStatus;
  if (typeof status !== "string" || !STATUSES.has(status)) return undefined;
  const at = status === "success" ? when(task.lastRunAt) : when(history(task).findLast((one) => one?.status === status)?.createdAt);
  return at === undefined ? undefined : { status: status as "running" | "success" | "error", at };
}

/** The history as the scheduler keeps it, each entry's status and its `createdAt`; an entry it would not have written is left out. */
const runsOf = (task: Stored): Run[] => history(task).flatMap((one) => {
  const at = when(one?.createdAt);
  return typeof one?.status === "string" && KEPT.has(one.status) && at !== undefined ? [{ status: one.status as Run["status"], at }] : [];
});

/** A task's card, or none where the stored task has no id a file can carry. */
export function cardOf(task: Stored): Card | undefined {
  if (typeof task !== "object" || task === null || typeof task.id !== "string" || !ID.test(task.id)) return undefined;
  const name = text(task.name)?.trim() ?? (text(task.prompt)?.trim().split(/\r?\n/)[0]?.trim() ?? "");
  const enabled = task.enabled !== false;
  const next = enabled ? when(task.nextRunAt) : undefined;
  const last = lastOf(task);
  return {
    file: `${PREFIX}${task.id}.md`, id: task.id, name,
    schedule: { type: typeof task.type === "string" ? task.type : "", expr: typeof task.schedule === "string" ? task.schedule.trim() : "" },
    enabled, ...(next === undefined ? {} : { next }), ...(last === undefined ? {} : { last }), runs: runsOf(task),
  };
}

/** The card's file: its facts in its front matter, one a line, each as JSON. */
export function cardText(card: Card): string {
  const facts: [string, unknown][] = [["kind", "task"], ["type", "schedule"], ["id", card.id], ["name", card.name], ["schedule", card.schedule], ["enabled", card.enabled]];
  if (card.next !== undefined) facts.push(["next", card.next]);
  if (card.last !== undefined) facts.push(["last", card.last]);
  facts.push(["runs", card.runs]);
  return `---\n${facts.map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join("\n")}\n---\n`;
}

/** A conversation's tasks as its file holds them; none where the file is missing or does not read as the scheduler writes it. */
export function readTasks(file: string): readonly Stored[] {
  try {
    const tasks = JSON.parse(readFileSync(file, "utf8")) as unknown;
    return Array.isArray(tasks) ? tasks : [];
  } catch {
    return [];
  }
}

const write = (dir: string, file: string, body: string): void => {
  const part = join(dir, `.${file}.${process.pid}.part`);
  writeFileSync(part, body);
  renameSync(part, join(dir, file));
};

/**
 * Writes the tab's cards as this conversation's task file stands: a card whose words changed is written whole, one whose task is not
 * in the file is removed. No other task file is read; the tab's files that are not the package's cards are left alone.
 */
export function mirror(tasks: string, person: string): void {
  const dir = join(person, TAB);
  mkdirSync(dir, { recursive: true });
  const wanted = new Map(readTasks(tasks).flatMap((task) => cardOf(task) ?? []).map((card) => [card.file, cardText(card)]));
  for (const file of readdirSync(dir)) {
    if (file.startsWith(PREFIX) && file.endsWith(".md") && !wanted.has(file)) rmSync(join(dir, file), { force: true });
  }
  for (const [file, body] of wanted) {
    let now: string | undefined;
    try { now = readFileSync(join(dir, file), "utf8"); } catch { now = undefined; }
    if (now !== body) write(dir, file, body);
  }
}

/**
 * The board's 后台任务 tab, kept as this conversation's task file stands: at each session start, at each change of the scheduler's
 * directory while the session lasts, and at `/cx-background sync`. The page's keys call the scheduler's own command through the board,
 * then `sync`, which answers once the cards stand as the scheduler's file does: the page reads the tab after that answer.
 */
export function boardCards(pi: ExtensionAPI): void {
  if (process.env[CHILD] === "1") return;
  let watcher: FSWatcher | undefined;
  const end = (): void => { watcher?.close(); watcher = undefined; };
  pi.on("session_start", (_event, ctx) => {
    end();
    const person = personDir(ctx.cwd);
    if (person === undefined) return;
    const dataDir = dataDirOf(ctx.cwd, isProjectTrusted(ctx));
    const tasks = tasksFile(dataDir, ctx.sessionManager.getSessionId());
    mkdirSync(dataDir, { recursive: true });
    const follow = (): void => { try { mirror(tasks, person); } catch { /* mended at the next change */ } };
    try {
      const made = watch(dataDir, follow);
      made.on("error", () => { made.close(); });
      watcher = made;
    } catch { /* mended at the next session start */ }
    follow();
  });
  pi.on("session_shutdown", end);
  pi.registerCommand(COMMAND, {
    description: "Board keys for scheduled tasks. Subcommand: sync, which writes the 后台任务 cards as the task file stands now.",
    handler: async (args, ctx) => {
      if (args.trim() !== "sync") { ctx.ui.notify(`Usage: /${COMMAND} sync`, "error"); return; }
      const person = personDir(ctx.cwd);
      if (person === undefined) { ctx.ui.notify("No board for this conversation.", "error"); return; }
      try {
        mirror(tasksFile(dataDirOf(ctx.cwd, isProjectTrusted(ctx)), ctx.sessionManager.getSessionId()), person);
      } catch {
        ctx.ui.notify("The cards were not written.", "error");
      }
    },
  });
}

export default function (pi: ExtensionAPI): void {
  boardCards(pi);
}
