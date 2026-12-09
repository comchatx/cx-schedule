import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, watch, writeFileSync, type FSWatcher } from "node:fs";
import { basename, join } from "node:path";
import { isProjectTrusted, loadPiSettings, resolveHome } from "@amaster.ai/pi-shared/settings";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { takeIn } from "./take-in.js";

/** The board's tab the package's page is declared for (`package.json`, `comchatx.board`). */
export const TAB = "background-tasks";
/** The tab's folder before 0.9.0, taken in at each session start while one is there. */
export const OLD_TAB = "后台任务";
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
  /** On the organisation's board: the person whose conversation holds the task, by the id their board is keyed by. */
  readonly owner?: string;
};
export type Run = { readonly status: "running" | "success" | "error" | "paused" | "resumed"; readonly at: string };

/** The scheduler's key for a conversation (`sessionStorageKey`): the sha256 of its id, in hexadecimal. */
export const conversationKey = (sessionId: string): string => createHash("sha256").update(sessionId).digest("hex");
/** The task file the scheduler of this conversation holds, by the scheduler's own name for it. */
export const tasksFile = (dataDir: string, sessionId: string): string => join(dataDir, `tasks-${conversationKey(sessionId)}.json`);

/** The package's own record of which of this conversation's tasks are the organisation's: their ids, beside the conversation's task file. */
export const movedFile = (dataDir: string, sessionId: string): string => join(dataDir, `cx-schedule-org-${conversationKey(sessionId)}.json`);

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

/** The organisation's board, where the computer names one on a line of its own after the person's (`CX_PERSON_FACTS`); else none. */
export function organisationDir(facts: string | undefined = process.env[PERSON_FACTS]): string | undefined {
  const named = facts === undefined ? undefined : /^They are a member of an organization, .*?its directory is (.+?)\/?\.\s*$/m.exec(facts)?.[1];
  return named === undefined || named.trim() === "" ? undefined : named.trim();
}

/** The ids the record holds; none where it is missing or does not read as the package writes it. */
export function readMoved(file: string): ReadonlySet<string> {
  try {
    const ids = JSON.parse(readFileSync(file, "utf8")) as unknown;
    return new Set(Array.isArray(ids) ? ids.filter((one): one is string => typeof one === "string" && ID.test(one)) : []);
  } catch {
    return new Set();
  }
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
  if (card.owner !== undefined) facts.push(["owner", card.owner]);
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

const ownerOf = (body: string): string | undefined => {
  const line = /^owner: (.*)$/m.exec(/^---\r?\n([\s\S]*?)\r?\n---/.exec(body)?.[1] ?? "")?.[1];
  try { const owner = line === undefined ? undefined : (JSON.parse(line) as unknown); return typeof owner === "string" ? owner : undefined; } catch { return undefined; }
};

/** Writes one tab's cards: a card whose words changed is written whole; a card of the package's that `mine` holds and is not wanted is removed. */
function keep(dir: string, wanted: ReadonlyMap<string, string>, mine: (body: string) => boolean): void {
  mkdirSync(dir, { recursive: true });
  for (const file of readdirSync(dir)) {
    if (!file.startsWith(PREFIX) || !file.endsWith(".md") || wanted.has(file)) continue;
    let body: string;
    try { body = readFileSync(join(dir, file), "utf8"); } catch { continue; }
    if (mine(body)) rmSync(join(dir, file), { force: true });
  }
  for (const [file, body] of wanted) {
    let now: string | undefined;
    try { now = readFileSync(join(dir, file), "utf8"); } catch { now = undefined; }
    if (now !== body) write(dir, file, body);
  }
}

/**
 * Writes the tabs' cards as this conversation's task file stands. A task the package's record gives the organisation is drawn on the
 * organisation's 后台任务 with `owner`, the person's board id; every other task on the person's own. The organisation's tab is written
 * first: where it cannot be, the person's own is left as it was, so a moved task's card leaves it only once the organisation's stands.
 * On the person's own tab a card whose task is not wanted there is removed; on the organisation's, only a card whose `owner` is this
 * person. No other task file is read; the tabs' files that are not the package's cards are left alone.
 */
export function mirror(tasks: string, person: string, organisation?: { readonly dir: string; readonly moved: string }): void {
  const moved = organisation === undefined ? new Set<string>() : readMoved(organisation.moved);
  const all = readTasks(tasks).flatMap((task) => cardOf(task) ?? []);
  const me = basename(person);
  if (organisation !== undefined) keep(join(organisation.dir, TAB), new Map(all.filter((card) => moved.has(card.id)).map((card) => [card.file, cardText({ ...card, owner: me })])), (body) => ownerOf(body) === me);
  keep(join(person, TAB), new Map(all.filter((card) => !moved.has(card.id)).map((card) => [card.file, cardText(card)])), () => true);
}

/**
 * `move <id>`: gives a task of this conversation to the organisation. Its card is written on the organisation's 后台任务 first; only once
 * it stands is the move recorded and the tabs written again, the person's own card going. Refused by an error notice, as the scheduler
 * refuses: where the person is not a member of an organisation, where the conversation holds no such task, and where the organisation's
 * board does not take the card or the record is not written, the task then left on the person's own board.
 */
export function move(dataDir: string, sessionId: string, id: string, person: string | undefined): string | undefined {
  const org = organisationDir();
  if (org === undefined || person === undefined) return "Not a member of an organisation.";
  const tasks = tasksFile(dataDir, sessionId);
  const card = readTasks(tasks).flatMap((task) => (task?.id === id ? cardOf(task) ?? [] : []))[0];
  if (card === undefined) return `Task not found: ${id}`;
  const file = movedFile(dataDir, sessionId);
  try {
    const dir = join(org, TAB);
    mkdirSync(dir, { recursive: true });
    write(dir, card.file, cardText({ ...card, owner: basename(person) }));
    const ids = readMoved(file);
    if (!ids.has(id)) write(dataDir, basename(file), JSON.stringify([...ids, id]));
  } catch {
    return "The organisation's board did not take the task.";
  }
  try { mirror(tasks, person, { dir: org, moved: file }); } catch { /* the organisation's card stands; the person's own goes at the next change */ }
  return undefined;
}

/**
 * What the folder's name before 0.9.0 left, taken in: the person's old tab and the organisation's, each into the tab, before the mirror
 * writes. The old folder's cards come in with the rest and the mirror then writes the tab as the task file stands, so a card of the
 * package's that came in under a second name is removed as any card not wanted is; a file of the seller's comes in under its own name, or
 * `-2` where the tab holds that name already. It looks and acts at each session start, with nothing recording that it ran.
 */
export function takeInOld(person: string, organisation: string | undefined): void {
  for (const board of organisation === undefined ? [person] : [person, organisation]) {
    try { takeIn(join(board, OLD_TAB), join(board, TAB)); } catch { /* what is left is taken in at the next start */ }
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
    const session = ctx.sessionManager.getSessionId();
    const tasks = tasksFile(dataDir, session);
    const org = organisationDir();
    const organisation = org === undefined ? undefined : { dir: org, moved: movedFile(dataDir, session) };
    mkdirSync(dataDir, { recursive: true });
    takeInOld(person, org);
    const follow = (): void => { try { mirror(tasks, person, organisation); } catch { /* mended at the next change */ } };
    try {
      const made = watch(dataDir, follow);
      made.on("error", () => { made.close(); });
      watcher = made;
    } catch { /* mended at the next session start */ }
    follow();
  });
  pi.on("session_shutdown", end);
  pi.registerCommand(COMMAND, {
    description: "Board keys for scheduled tasks. Subcommands: move <task-id>, to the organisation's board; sync, which writes the 后台任务 cards as the task file stands now.",
    handler: async (args, ctx) => {
      const [verb, id, ...more] = args.trim().split(/\s+/);
      const dataDir = dataDirOf(ctx.cwd, isProjectTrusted(ctx));
      const session = ctx.sessionManager.getSessionId();
      if (verb === "sync" && id === undefined) {
        const person = personDir(ctx.cwd);
        if (person === undefined) { ctx.ui.notify("No board for this conversation.", "error"); return; }
        const org = organisationDir();
        try {
          mirror(tasksFile(dataDir, session), person, org === undefined ? undefined : { dir: org, moved: movedFile(dataDir, session) });
        } catch {
          ctx.ui.notify("The cards were not written.", "error");
        }
        return;
      }
      if (verb !== "move" || id === undefined || more.length > 0 || !ID.test(id)) { ctx.ui.notify(`Usage: /${COMMAND} move <task-id> | sync`, "error"); return; }
      const refused = move(dataDir, session, id, personDir(ctx.cwd));
      ctx.ui.notify(refused ?? `Moved: ${id}`, refused === undefined ? "info" : "error");
    },
  });
}

export default function (pi: ExtensionAPI): void {
  boardCards(pi);
}
