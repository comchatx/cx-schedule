import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, watch, writeFileSync, type FSWatcher } from "node:fs";
import { uptime } from "node:os";
import { basename, join } from "node:path";
import { isProjectTrusted, loadPiSettings, resolveHome } from "@amaster.ai/pi-shared/settings";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { takeIn } from "./take-in.js";

/** The board's tab the package's page is declared for (`package.json`, `comchatx.board`). */
export const TAB = "background-tasks";
/** The tab's folder before 0.8.0, taken in at each session start while one is there. */
export const OLD_TAB = "后台任务";
/** The environment the computer hands each person's pi, naming that person's board. */
export const PERSON_FACTS = "CX_PERSON_FACTS";
/** pi-subagents' mark of the process that hosts helpers' sessions: no scheduler of the seller's conversations runs there. */
export const CHILD = "PI_SUBAGENT_CHILD";
/** The package's own command, which its page calls through the board. */
export const COMMAND = "cx-schedule";
/** The scheduler's own settings key, where the box points its `dataDir`. */
export const SETTINGS_KEY = "pi-scheduler";
/**
 * A task whose prompt's first line is `helper: <agent>` runs in that helper, the rest of the prompt its task: the scheduler's one record
 * holds both, so cx changes them together. A prompt without that line is cx's.
 */
const NAMED = /^helper:[ \t]*([A-Za-z0-9][A-Za-z0-9._-]*)[ \t]*\r?\n([\s\S]*\S[\s\S]*)$/;
/** The runner of a task with no helper named: cx itself. */
export const CX = "cx";
/** The helper a prompt names on its first line and the task after it; none where it names none. */
export function namedHelper(prompt: unknown): { readonly agent: string; readonly task: string } | undefined {
  const named = typeof prompt === "string" ? NAMED.exec(prompt) : null;
  return named === null ? undefined : { agent: named[1]!, task: named[2]!.replace(/^\s+/, "") };
}
/**
 * How a task's run stands, said on the session's bus under the task's id: `{ version: 1, key, state, at, started?, by? }`. This package
 * says the runs cx answers itself: `running` at the hand-over, then its end once cx has answered it: `done`, `failed` where the answer
 * ended in an error, `stopped` where the seller stopped it. A package that took a due task says its run's states here, `by` the helper
 * that runs it, since the scheduler records a run as done when it hands the prompt over. Such a package also says a runner's own facts
 * here, with no task: `{ version: 1, by, helper: { title, face } }`.
 */
export const RUN_STATE = "cx-schedule:run:v1:state";
/**
 * What the helper did with the task's last run, as this conversation heard it: `running`
 * since `started`; its run's end (`done`, `failed`, `stopped`, `paused`, `timeout`) with `started` and `ended`; or `not-started` at `at`.
 */
export type HelperRun = { readonly state: string; readonly started?: string; readonly ended?: string; readonly at?: string };
/** A run's state as the card holds it; none where it does not read as one. */
export function helperRun(data: unknown): { readonly key: string; readonly run: HelperRun } | undefined {
  const said = typeof data === "object" && data !== null ? data as Record<string, unknown> : {};
  const key = said["key"], state = said["state"], at = said["at"], started = said["started"];
  if (said["version"] !== 1 || typeof key !== "string" || typeof state !== "string" || typeof at !== "number" || !Number.isFinite(at)) return undefined;
  const iso = (ms: number): string => new Date(ms).toISOString();
  // `waiting` is said by a cx-subagents before 0.22.0, whose helpers took one job at a time.
  if (state === "running" || state === "waiting") return { key, run: { state: "running", started: iso(at) } };
  if (state === "not-started") return { key, run: { state, at: iso(at) } };
  return { key, run: { state, ...(typeof started === "number" && Number.isFinite(started) ? { started: iso(started) } : {}), ended: iso(at) } };
}
/** A runner's own facts: the title it is shown by, in each language, and its face's number. */
export type Who = { readonly title: { readonly zh: string; readonly en: string }; readonly face: number; readonly paused?: true };
/**
 * The helper a report names and its facts, where it carries them: `helper: { title, face, paused? }`, on a run's state or alone, with no task,
 * the helper named by `by` (`agent` in reports before `by`).
 */
export function helperFacts(data: unknown): { readonly agent: string; readonly who: Who } | undefined {
  const said = typeof data === "object" && data !== null ? data as Record<string, unknown> : {};
  const agent = said["by"] ?? said["agent"], helper = said["helper"];
  if (said["version"] !== 1 || typeof agent !== "string" || agent === "" || typeof helper !== "object" || helper === null) return undefined;
  const { title, face, paused } = helper as Record<string, unknown>;
  const named = typeof title === "object" && title !== null ? title as Record<string, unknown> : {};
  const zh = typeof named["zh"] === "string" ? named["zh"].trim() : "", en = typeof named["en"] === "string" ? named["en"].trim() : "";
  if (zh === "" || en === "" || typeof face !== "number" || !Number.isSafeInteger(face) || face < 0) return undefined;
  return { agent, who: { title: { zh, en }, face, ...(paused === true ? { paused } : {}) } };
}
/** A card of this package's in the tab; the tab's other files are not this package's. */
const CARD_FILE = /^schedule-([A-Za-z0-9_-]{1,80})\.md$/;
/**
 * The ended runs each task's card in the tab holds, by the task's id, and the next run it says. A run at work is not among them, but one of
 * cx's own that began before this process did (`began`) is over with the process it ran in: it is held as stopped, with its time.
 */
export function readHelped(dir: string, began = 0): Map<string, { readonly runs: Run[]; readonly next?: string }> {
  const found = new Map<string, { runs: Run[]; next?: string }>();
  let names: string[];
  try { names = readdirSync(dir); } catch { return found; }
  for (const name of names) {
    const id = CARD_FILE.exec(name)?.[1];
    if (id === undefined) continue;
    let body: string;
    try { body = readFileSync(join(dir, name), "utf8"); } catch { continue; }
    const line = (key: string): unknown => { try { return JSON.parse(new RegExp(`^${key}: (.+)$`, "m").exec(body)?.[1] ?? "null"); } catch { return null; } };
    const runs = line("runs"), runner = line("runner"), next = when(line("next"));
    if (typeof runner !== "string" || !Array.isArray(runs)) continue;
    const ended = runs.map((one) => (one?.status === "running" && runner === CX && Date.parse(one.at) < began ? { status: "stopped", at: one.at } : one));
    found.set(id, { runs: ended.filter((one): one is Run => typeof one?.at === "string" && (one.status === "success" || one.status === "error" || one.status === "stopped" || one.status === "paused")), ...(next === undefined ? {} : { next }) });
  }
  return found;
}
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
  /** Who runs it: the helper its prompt's first line names, else `cx`. */
  readonly runner: string;
  readonly next?: string;
  readonly last?: { readonly status: "running" | "success" | "error" | "stopped"; readonly at: string; readonly missed?: true };
  /** What the scheduler keeps of the task's history (at most 25, the oldest first): each run, pause and resume, with when it began. */
  readonly runs: readonly Run[];
  /** On the organisation's board: the person whose conversation holds the task, by the id their board is keyed by. */
  readonly owner?: string;
  /** For a task run in a named helper, what the helper did with its last run, beside the scheduler's own `last`. */
  readonly helper?: HelperRun;
  /** For a task run in a named helper, the helper's facts as last said on the bus: its row draws the helper's face by them. */
  readonly who?: Who;
};
/** A time that passed with no run is held as a run `stopped` at that time, `missed` beside it, and `off` where cx's computer was off then. */
export type Run = { readonly status: "running" | "success" | "error" | "stopped" | "paused" | "resumed"; readonly at: string; readonly missed?: true; readonly off?: true };

/** The scheduler's key for a conversation (`sessionStorageKey`): the sha256 of its id, in hexadecimal. */
export const conversationKey = (sessionId: string): string => createHash("sha256").update(sessionId).digest("hex");
/** The task file the scheduler of this conversation holds, by the scheduler's own name for it. */
export const tasksFile = (dataDir: string, sessionId: string): string => join(dataDir, `tasks-${conversationKey(sessionId)}.json`);

/** The package's own record of which of this conversation's tasks are the organisation's: their ids, beside the conversation's task file. */
export const movedFile = (dataDir: string, sessionId: string): string => join(dataDir, `cx-schedule-org-${conversationKey(sessionId)}.json`);

/** The scheduler's lock for a conversation, by its own name: it holds the pid of the process that runs that conversation's tasks. */
export const lockFile = (dataDir: string, sessionId: string): string => join(dataDir, `scheduler-${conversationKey(sessionId)}.lock`);

/**
 * The scheduler's lock for this conversation removed where it was written before this computer started: its holder is gone with that
 * life, yet the tree keeps the file, and the scheduler takes any live process the pid now names for its holder and never runs. A lock
 * written in this life is left as it is. The scheduler, in standby, takes the lock freed at its next try, within ten seconds.
 */
export function freeLockOfEarlierLife(dataDir: string, sessionId: string, bootMs = Date.now() - uptime() * 1000): void {
  const file = lockFile(dataDir, sessionId);
  try { if (statSync(file).mtimeMs < bootMs) rmSync(file, { force: true }); } catch { /* no lock, nothing to free */ }
}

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
const history = (task: Stored): readonly { readonly status?: unknown; readonly createdAt?: unknown; readonly message?: unknown }[] => (Array.isArray(task.runHistory) ? task.runHistory : []);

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

/** The scheduler's own entry for a `once` task it finds past its time: no run. */
const PAST = / is in the past$/;
/**
 * The time a task's card said it would run next, where that time has passed and neither the card nor the scheduler has a run from then on:
 * the run was missed. None where a run is recorded, whatever became of it, or where the task is switched off.
 */
export function missedAt(task: Stored | undefined, card: { readonly runs: readonly Run[]; readonly next?: string }, now: number): string | undefined {
  const due = Date.parse(card.next ?? "");
  if (task === undefined || !(due <= now) || (task.enabled === false && task.type !== "once")) return undefined;
  // The scheduler's timer and its record are the same clock's, a moment apart.
  const since = (at: unknown): boolean => Date.parse(String(at)) >= due - 1000;
  const ran = card.runs.some((one) => since(one.at)) || history(task).some((one) => STATUSES.has(String(one?.status)) && !PAST.test(String(one?.message)) && since(one?.createdAt));
  return ran ? undefined : card.next;
}

/**
 * When cx's computer was last off: cx closed (`closed`, written as the session quits, which it does as the computer stops) and the start
 * of the computer that came after it (`began`). A close that was not written leaves none for that time. Accepted: cx closed by itself,
 * the computer still on, a run due in those minutes and the computer then stopped before cx opened again reads as off too.
 */
type Off = { readonly closed?: number; readonly began?: number };
const offFile = (dataDir: string): string => join(dataDir, "cx-schedule-off.json");
const readOff = (dataDir: string): Off => { try { return (JSON.parse(readFileSync(offFile(dataDir), "utf8")) as Off | null) ?? {}; } catch { return {}; } };
const writeOff = (dataDir: string, off: Off): void => { try { writeFileSync(offFile(dataDir), JSON.stringify(off)); } catch { /* no reason is said then */ } };
/** The time it was off, kept from the first start after it; a start in the same life of the computer finds none that began since. */
export function offBefore(dataDir: string, bootMs = Date.now() - uptime() * 1000): (at: string) => boolean {
  let { closed, began } = readOff(dataDir);
  if (closed !== undefined && began === undefined) writeOff(dataDir, { closed, began: began = bootMs });
  return (at) => closed !== undefined && began !== undefined && closed <= Date.parse(at) && Date.parse(at) < began;
}

/** What a named task's helper did: its present run, as last said on the bus, and the runs it ended, the oldest first. */
export type Helped = { readonly now?: HelperRun; readonly runs: readonly Run[] };
/** How many of a helper's ended runs a card keeps, as many as the scheduler keeps of a task's history. */
const HELPED_KEPT = 25;
/** A helper's end as a run on the card: done is done; stopped and paused are what they are; any other end failed. */
export const endedRun = (run: HelperRun): Run | undefined => {
  const at = run.ended ?? run.at;
  if (at === undefined || run.state === "running") return undefined;
  return { status: run.state === "done" ? "success" : run.state === "stopped" || run.state === "paused" ? run.state : "error", at };
};
/**
 * A named task's runs are its helper's: each run the helper ended, then the one at work. The scheduler's records of such a
 * task say it handed the run over, not that the run was done, and are not drawn.
 */
function helperRuns(helped: Helped | undefined): Run[] {
  const now = helped?.now;
  const at = now?.state === "running" ? now.started : undefined;
  return [...(helped?.runs ?? []), ...(at === undefined ? [] : [{ status: "running" as const, at }])].slice(-HELPED_KEPT);
}

/** A task's card, or none where the stored task has no id a file can carry. */
export function cardOf(task: Stored, helped?: Helped, faces: ReadonlyMap<string, Who> = new Map()): Card | undefined {
  if (typeof task !== "object" || task === null || typeof task.id !== "string" || !ID.test(task.id)) return undefined;
  const named = namedHelper(task.prompt);
  const name = text(task.name)?.trim() ?? (text(named?.task ?? task.prompt)?.trim().split(/\r?\n/)[0]?.trim() ?? "");
  const enabled = task.enabled !== false;
  const next = enabled ? when(task.nextRunAt) : undefined;
  // A task run in a named helper carries no record of the scheduler's as its last run: its runs are its helper's. A task cx runs is drawn
  // from what this package saw of its runs, where it saw any: the scheduler records one done when it hands it over, before cx answers.
  const own = named === undefined && helped !== undefined ? helperRuns(helped) : undefined;
  // A pause is no run: the last is the run's before it.
  const newest = own?.findLast((one) => one.status !== "paused");
  const last = named !== undefined ? undefined : own === undefined ? lastOf(task)
    : newest === undefined || newest.status === "paused" || newest.status === "resumed" ? undefined : { ...newest, status: newest.status };
  return {
    file: `${PREFIX}${task.id}.md`, id: task.id, name,
    schedule: { type: typeof task.type === "string" ? task.type : "", expr: typeof task.schedule === "string" ? task.schedule.trim() : "" },
    enabled, runner: named?.agent ?? CX, ...(next === undefined ? {} : { next }), ...(last === undefined ? {} : { last }), runs: named === undefined ? own ?? runsOf(task) : helperRuns(helped),
    ...(named === undefined || helped?.now === undefined ? {} : { helper: helped.now }),
    ...(named === undefined || !faces.has(named.agent) ? {} : { who: faces.get(named.agent)! }),
  };
}

/** The card's file: its facts in its front matter, one a line, each as JSON. */
export function cardText(card: Card): string {
  const facts: [string, unknown][] = [["kind", "task"], ["type", "schedule"], ["id", card.id], ["name", card.name], ["schedule", card.schedule], ["enabled", card.enabled], ["runner", card.runner]];
  if (card.next !== undefined) facts.push(["next", card.next]);
  if (card.last !== undefined) facts.push(["last", card.last]);
  if (card.helper !== undefined) facts.push(["helper", card.helper]);
  if (card.who !== undefined) facts.push(["who", card.who]);
  facts.push(["runs", card.runs]);
  if (card.owner !== undefined) facts.push(["owner", card.owner]);
  return `---\n${facts.map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join("\n")}\n---\n`;
}

/**
 * A card's file read back: the task it names and who runs it, as `cardText` wrote them; none for a file that is not a task's card. cx
 * Helpers reads its helpers' tasks through this, and draws each row with `page/task-row.js`.
 */
export function readCard(file: string, body: string): Pick<Card, "file" | "id" | "name" | "runner" | "owner"> | undefined {
  const head = /^---\r?\n([\s\S]*?)\r?\n---/.exec(body)?.[1];
  if (head === undefined || !file.startsWith(PREFIX) || !file.endsWith(".md")) return undefined;
  const facts = new Map<string, unknown>();
  for (const line of head.split(/\r?\n/)) {
    const at = line.indexOf(": ");
    if (at <= 0) continue;
    try { facts.set(line.slice(0, at), JSON.parse(line.slice(at + 2)) as unknown); } catch { continue; }
  }
  const id = facts.get("id");
  if (facts.get("kind") !== "task" || facts.get("type") !== "schedule" || typeof id !== "string" || file !== `${PREFIX}${id}.md`) return undefined;
  const name = facts.get("name"), runner = facts.get("runner"), owner = facts.get("owner");
  return { file, id, name: typeof name === "string" ? name : "", runner: typeof runner === "string" && runner !== "" ? runner : CX, ...(typeof owner === "string" ? { owner } : {}) };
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
export function mirror(tasks: string, person: string, organisation?: { readonly dir: string; readonly moved: string }, helpers: ReadonlyMap<string, Helped> = new Map(), faces: ReadonlyMap<string, Who> = new Map()): void {
  const moved = organisation === undefined ? new Set<string>() : readMoved(organisation.moved);
  const all = readTasks(tasks).flatMap((task) => cardOf(task, typeof task?.id === "string" ? helpers.get(task.id) : undefined, faces) ?? []);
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
export function move(dataDir: string, sessionId: string, id: string, person: string | undefined, helpers: ReadonlyMap<string, Helped> = new Map(), faces: ReadonlyMap<string, Who> = new Map()): string | undefined {
  const org = organisationDir();
  if (org === undefined || person === undefined) return "Not a member of an organisation.";
  const tasks = tasksFile(dataDir, sessionId);
  const card = readTasks(tasks).flatMap((task) => (task?.id === id ? cardOf(task, helpers.get(id), faces) ?? [] : []))[0];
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
  try { mirror(tasks, person, { dir: org, moved: file }, helpers, faces); } catch { /* the organisation's card stands; the person's own goes at the next change */ }
  return undefined;
}

/**
 * What the folder's name before 0.8.0 left, taken in: the person's old tab and the organisation's, each into the tab, before the mirror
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
 * directory while the session lasts, and at `/cx-schedule sync`, which no key calls. The page's keys call the scheduler's own command
 * through the board, and the page reads the tab after its answer and again when the board says the files changed.
 */
export function boardCards(pi: ExtensionAPI): void {
  if (process.env[CHILD] === "1") return;
  let watcher: FSWatcher | undefined;
  /**
   * What each named task's helper did, by the task's id: its present run as said on the bus, and its ended runs, read back at each
   * session start from the cards this package wrote, so a reload keeps them.
   */
  const helpers = new Map<string, Helped>();
  /** Each helper's facts as last said on the bus, by the helper's name: kept for the process, as a package that runs helpers says them again at its start. */
  const faces = new Map<string, Who>();
  let follow: (() => void) | undefined;
  const end = (): void => { watcher?.close(); watcher = undefined; follow = undefined; };
  const heard = (data: unknown): void => {
    const facts = helperFacts(data);
    if (facts !== undefined) {
      const before = faces.get(facts.agent);
      faces.set(facts.agent, facts.who);
      if (before?.title !== facts.who.title || before?.face !== facts.who.face || before?.paused !== facts.who.paused) follow?.();
    }
    const said = helperRun(data);
    if (said === undefined) return;
    const before = helpers.get(said.key), now = said.run;
    const ended = endedRun(now);
    const runs = ended === undefined || before?.runs.some((one) => one.at === ended.at) === true ? before?.runs ?? [] : [...(before?.runs ?? []), ended].slice(-HELPED_KEPT);
    helpers.set(said.key, { now, runs });
    follow?.();
  };
  pi.events.on(RUN_STATE, heard);
  pi.on("session_start", (_event, ctx) => {
    end();
    const dataDir = dataDirOf(ctx.cwd, isProjectTrusted(ctx));
    const session = ctx.sessionManager.getSessionId();
    freeLockOfEarlierLife(dataDir, session);
    const person = personDir(ctx.cwd);
    if (person === undefined) return;
    const tasks = tasksFile(dataDir, session);
    const org = organisationDir();
    const organisation = org === undefined ? undefined : { dir: org, moved: movedFile(dataDir, session) };
    mkdirSync(dataDir, { recursive: true });
    takeInOld(person, org);
    // Each task's ended runs, as the cards hold them from before this start, and the run it missed since, which nothing makes up for.
    const now = Date.now(), stored = readTasks(tasks), wasOff = offBefore(dataDir);
    for (const dir of [join(person, TAB), ...(org === undefined ? [] : [join(org, TAB)])]) {
      for (const [id, card] of readHelped(dir, now - process.uptime() * 1000)) {
        if (helpers.has(id)) continue;
        const missed = missedAt(stored.find((one) => one?.id === id), card, now);
        helpers.set(id, { runs: missed === undefined ? card.runs : [...card.runs, { status: "stopped" as const, at: missed, missed: true as const, ...(wasOff(missed) ? { off: true as const } : {}) }].slice(-HELPED_KEPT) });
      }
    }
    const write = (): void => { try { mirror(tasks, person, organisation, helpers, faces); } catch { /* mended at the next change */ } };
    follow = write;
    try {
      const made = watch(dataDir, write);
      made.on("error", () => { made.close(); });
      watcher = made;
    } catch { /* mended at the next session start */ }
    write();
  });
  pi.on("session_shutdown", (event, ctx) => {
    end();
    if (event.reason === "quit") writeOff(dataDirOf(ctx.cwd, isProjectTrusted(ctx)), { closed: Date.now() });
  });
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
          mirror(tasksFile(dataDir, session), person, org === undefined ? undefined : { dir: org, moved: movedFile(dataDir, session) }, helpers, faces);
        } catch {
          ctx.ui.notify("The cards were not written.", "error");
        }
        return;
      }
      if (verb !== "move" || id === undefined || more.length > 0 || !ID.test(id)) { ctx.ui.notify(`Usage: /${COMMAND} move <task-id> | sync`, "error"); return; }
      const refused = move(dataDir, session, id, personDir(ctx.cwd), helpers, faces);
      ctx.ui.notify(refused ?? `Moved: ${id}`, refused === undefined ? "info" : "error");
    },
  });
}

export default function (pi: ExtensionAPI): void {
  boardCards(pi);
}
