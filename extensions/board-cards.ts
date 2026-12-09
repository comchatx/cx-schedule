import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, watch, writeFileSync, type FSWatcher } from "node:fs";
import { basename, join, resolve } from "node:path";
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
/** A card of a helper's schedule, pi-subagents' own, in the same tab under a name of its own. */
const HELPER = "helper-schedule-";
/** pi-subagents' own form of a schedule's id. */
const SCHEDULE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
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
  /** As stored: a task's type and expression; a helper's schedule's kind and its `every` or `at`, a calendar's day, time and zone too. */
  readonly schedule: { readonly type: string; readonly expr: string; readonly every?: string; readonly at?: string; readonly on?: readonly string[]; readonly timezone?: string };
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

/** pi-subagents' schedules of the tree, where it keeps them with no `scheduledRuns.storeRoot` set: `.pi/subagents/schedules/<id>/`. */
export const schedulesDir = (cwd: string): string => join(cwd, ".pi", "subagents", "schedules");
/** One schedule as pi-subagents keeps it (`schedule.json`), what the card reads of it. */
export type HelperSchedule = {
  readonly id?: unknown; readonly name?: unknown; readonly trigger?: unknown; readonly paused?: unknown;
  readonly sessionOnly?: unknown; readonly ownerSessionFile?: unknown;
};
/** One of its runs as pi-subagents keeps them (`history.json`, the newest first). */
export type HelperRun = { readonly state?: unknown; readonly plannedAt?: unknown; readonly startedAt?: unknown };
/** The runs the card carries, by pi-subagents' state: a skipped or a missed time is not a run and is left out. */
const RAN: Readonly<Record<string, "running" | "success" | "error">> = { running: "running", completed: "success", failed_run: "error", failed_launch: "error" };
const record = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

function triggerOf(trigger: unknown): Card["schedule"] {
  if (!record(trigger)) return { type: "", expr: "" };
  const words = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
  if (trigger["kind"] === "interval") return { type: "interval", expr: words(trigger["every"]) };
  if (trigger["kind"] === "once") return { type: "once", expr: words(trigger["at"]) };
  if (trigger["kind"] !== "calendar") return { type: "", expr: "" };
  const on = Array.isArray(trigger["on"]) ? trigger["on"].filter((one): one is string => typeof one === "string") : undefined;
  const every = words(trigger["every"]), at = words(trigger["at"]), timezone = words(trigger["timezone"]);
  // The expression is pi-subagents' own label for a calendar (`triggerLabel`).
  return { type: "calendar", expr: `every ${every}${on === undefined ? "" : ` (${on.join(", ")})`} at ${at} ${timezone}`, every, at, ...(on === undefined ? {} : { on }), timezone };
}

/** A helper's schedule's card, or none where its id is not pi-subagents' form. Its runs: the 25 newest, the oldest first, as a task's. */
export function helperCardOf(schedule: HelperSchedule, history: readonly HelperRun[]): Card | undefined {
  if (!record(schedule) || typeof schedule.id !== "string" || !SCHEDULE_ID.test(schedule.id)) return undefined;
  const runs = history.flatMap((one) => {
    const status = record(one) && typeof one.state === "string" ? RAN[one.state] : undefined;
    const at = record(one) ? when(one.startedAt) ?? when(one.plannedAt) : undefined;
    return status === undefined || at === undefined ? [] : [{ status, at }];
  }).slice(0, 25).reverse();
  const enabled = schedule.paused !== true;
  const next = enabled && record(schedule.trigger) ? when(schedule.trigger["nextRunAt"]) : undefined;
  const last = runs.at(-1);
  return {
    file: `${HELPER}${schedule.id}.md`, id: schedule.id, name: text(schedule.name)?.trim() ?? schedule.id, schedule: triggerOf(schedule.trigger),
    enabled, ...(next === undefined ? {} : { next }), ...(last === undefined ? {} : { last }), runs,
  };
}

const readJson = (file: string): unknown => { try { return JSON.parse(readFileSync(file, "utf8")) as unknown; } catch { return undefined; } };

/**
 * The cards of the helpers' schedules this conversation made: pi-subagents' `sessionOnly` schedules whose owner is this conversation's
 * session file. A schedule of the whole project, or another conversation's, is not listed.
 */
export function helperCards(root: string, sessionFile: string): Card[] {
  let ids: string[];
  try { ids = readdirSync(root, { withFileTypes: true }).filter((one) => one.isDirectory() && SCHEDULE_ID.test(one.name)).map((one) => one.name); } catch { return []; }
  const mine = resolve(sessionFile);
  return ids.flatMap((id) => {
    const schedule = readJson(join(root, id, "schedule.json"));
    if (!record(schedule) || schedule["sessionOnly"] !== true || typeof schedule["ownerSessionFile"] !== "string" || resolve(schedule["ownerSessionFile"]) !== mine) return [];
    const history = readJson(join(root, id, "history.json"));
    return helperCardOf(schedule, record(history) && Array.isArray(history["runs"]) ? history["runs"] : []) ?? [];
  });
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
    if (!(file.startsWith(PREFIX) || file.startsWith(HELPER)) || !file.endsWith(".md") || wanted.has(file)) continue;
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
 * person. No other task file is read; the tabs' files that are not the package's cards are left alone. `helpers`, where the conversation
 * has a session file, adds the cards of the helpers' schedules it made to the person's own tab.
 */
export function mirror(tasks: string, person: string, organisation?: { readonly dir: string; readonly moved: string }, helpers?: { readonly root: string; readonly session: string }): void {
  const moved = organisation === undefined ? new Set<string>() : readMoved(organisation.moved);
  const all = readTasks(tasks).flatMap((task) => cardOf(task) ?? []);
  const me = basename(person);
  if (organisation !== undefined) keep(join(organisation.dir, TAB), new Map(all.filter((card) => moved.has(card.id)).map((card) => [card.file, cardText({ ...card, owner: me })])), (body) => ownerOf(body) === me);
  const own = [...all.filter((card) => !moved.has(card.id)), ...(helpers === undefined ? [] : helperCards(helpers.root, helpers.session))];
  keep(join(person, TAB), new Map(own.map((card) => [card.file, cardText(card)])), () => true);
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

/** pi-subagents' own call for each key of a helper's schedule (`/cx-background helper <verb> <id>`). */
const MANAGE: Readonly<Record<string, string>> = { run: "schedule.run", pause: "schedule.pause", resume: "schedule.resume", delete: "schedule.delete" };

/**
 * One of pi-subagents' `manage` actions through its in-process RPC, as its `extension-api.md` gives it: answered with nothing where it was
 * done, else with pi-subagents' own words for why not. A run is noisy unless the call itself says `quiet`, whatever the schedule holds.
 */
export function manage(events: ExtensionAPI["events"], action: string, id: string, quiet = false): Promise<string | undefined> {
  const requestId = randomUUID();
  return new Promise((done) => {
    const off = events.on(`subagents:rpc:v1:reply:${requestId}`, (reply) => {
      off();
      const said = reply as { readonly success?: unknown; readonly error?: { readonly message?: unknown } } | undefined;
      done(said?.success === true ? undefined : String(said?.error?.message));
    });
    events.emit("subagents:rpc:v1:request", { version: 1, requestId, method: "manage", params: { action, id, ...(quiet ? { quiet } : {}) } });
  });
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
/** Where this conversation's helpers' schedules are read, where it has a session file for pi-subagents to bind them to. */
const helpersOf = (ctx: { readonly cwd: string; readonly sessionManager: { getSessionFile(): string | undefined } }): { readonly root: string; readonly session: string } | undefined => {
  const session = ctx.sessionManager.getSessionFile();
  return session === undefined ? undefined : { root: schedulesDir(ctx.cwd), session };
};

export function boardCards(pi: ExtensionAPI): void {
  if (process.env[CHILD] === "1") return;
  const watchers: FSWatcher[] = [];
  const end = (): void => { for (const one of watchers.splice(0)) one.close(); };
  pi.on("session_start", (_event, ctx) => {
    end();
    const person = personDir(ctx.cwd);
    if (person === undefined) return;
    const dataDir = dataDirOf(ctx.cwd, isProjectTrusted(ctx));
    const session = ctx.sessionManager.getSessionId();
    const tasks = tasksFile(dataDir, session);
    const org = organisationDir();
    const organisation = org === undefined ? undefined : { dir: org, moved: movedFile(dataDir, session) };
    const helpers = helpersOf(ctx);
    mkdirSync(dataDir, { recursive: true });
    takeInOld(person, org);
    const follow = (): void => { try { mirror(tasks, person, organisation, helpers); } catch { /* mended at the next change */ } };
    const watching = (dir: string, recursive: boolean): void => {
      try {
        const made = watch(dir, { recursive }, follow);
        made.on("error", () => { made.close(); });
        watchers.push(made);
      } catch { /* mended at the next session start */ }
    };
    watching(dataDir, false);
    // pi-subagents makes its schedules' directory with the same mode on its first schedule; a schedule's files are in a directory of its own.
    if (helpers !== undefined) { mkdirSync(helpers.root, { recursive: true, mode: 0o700 }); watching(helpers.root, true); }
    follow();
  });
  pi.on("session_shutdown", end);
  pi.registerCommand(COMMAND, {
    description: "Board keys for scheduled tasks. Subcommands: move <task-id>, to the organisation's board; helper run|pause|resume|delete <schedule-id>, a helper's schedule through pi-subagents; sync, which writes the 后台任务 cards as the task file stands now.",
    handler: async (args, ctx) => {
      const [verb, id, ...more] = args.trim().split(/\s+/);
      if (verb === "helper") {
        const [action, schedule, ...rest] = [id, ...more];
        if (action === undefined || MANAGE[action] === undefined || schedule === undefined || rest.length > 0 || !SCHEDULE_ID.test(schedule)) { ctx.ui.notify(`Usage: /${COMMAND} helper run|pause|resume|delete <schedule-id>`, "error"); return; }
        // ▶ runs as the schedule's own fire does: quiet where the schedule is.
        const stored = action === "run" ? readJson(join(schedulesDir(ctx.cwd), schedule, "schedule.json")) : undefined;
        const refused = await manage(pi.events, MANAGE[action]!, schedule, record(stored) && stored["quiet"] === true);
        if (refused !== undefined) ctx.ui.notify(refused, "error");
        return;
      }
      const dataDir = dataDirOf(ctx.cwd, isProjectTrusted(ctx));
      const session = ctx.sessionManager.getSessionId();
      if (verb === "sync" && id === undefined) {
        const person = personDir(ctx.cwd);
        if (person === undefined) { ctx.ui.notify("No board for this conversation.", "error"); return; }
        const org = organisationDir();
        try {
          mirror(tasksFile(dataDir, session), person, org === undefined ? undefined : { dir: org, moved: movedFile(dataDir, session) }, helpersOf(ctx));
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
