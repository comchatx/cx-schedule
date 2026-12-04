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
/** The scheduler's own settings key, where the box points its `dataDir`. */
export const SETTINGS_KEY = "pi-scheduler";
/** The scheduler's own command, by which the page's presses reach it. */
export const COMMAND = "cron";
/** How long a run-now waits for the scheduler's own record of the run, which it writes after its command returns. */
export const RUN_WAIT_MS = 3_000;
/** A card of this package's in the tab; the tab's other files are not this package's. */
const PREFIX = "schedule-";
const ID = /^[A-Za-z0-9_-]{1,80}$/;
const PERSON = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
/** What the page may press on a card, and the scheduler's own command that does it. */
export const PRESSES = { run: "run", on: "enable", off: "disable" } as const;
export type Press = keyof typeof PRESSES;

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
};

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
const history = (task: Stored): readonly { readonly status?: unknown; readonly createdAt?: unknown }[] => (Array.isArray(task.runHistory) ? task.runHistory : []);

/** When the last run began or ended, as the sheet reads it: a success's `lastRunAt`; a failure's or a hand-over's own entry's start. */
function lastOf(task: Stored): Card["last"] {
  const status = task.lastStatus;
  if (typeof status !== "string" || !STATUSES.has(status)) return undefined;
  const at = status === "success" ? when(task.lastRunAt) : when(history(task).findLast((one) => one?.status === status)?.createdAt);
  return at === undefined ? undefined : { status: status as "running" | "success" | "error", at };
}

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
    enabled, ...(next === undefined ? {} : { next }), ...(last === undefined ? {} : { last }),
  };
}

/** The card's file: its facts in its front matter, one a line, each as JSON. */
export function cardText(card: Card): string {
  const facts: [string, unknown][] = [["kind", "task"], ["type", "schedule"], ["id", card.id], ["name", card.name], ["schedule", card.schedule], ["enabled", card.enabled]];
  if (card.next !== undefined) facts.push(["next", card.next]);
  if (card.last !== undefined) facts.push(["last", card.last]);
  return `---\n${facts.map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join("\n")}\n---\n`;
}

/** The press a card file holds, with the task id it names, or none. */
export function readPress(raw: string): { readonly id: string; readonly press: Press } | undefined {
  const head = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw)?.[1];
  if (head === undefined) return undefined;
  const facts = new Map<string, unknown>();
  for (const line of head.split(/\r?\n/)) {
    const at = line.indexOf(": ");
    if (at <= 0) continue;
    try { facts.set(line.slice(0, at), JSON.parse(line.slice(at + 2))); } catch { /* not a fact */ }
  }
  const [id, press] = [facts.get("id"), facts.get("press")];
  return typeof id === "string" && ID.test(id) && typeof press === "string" && Object.hasOwn(PRESSES, press) ? { id, press: press as Press } : undefined;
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

const taskIn = (file: string, id: string): Stored | undefined => readTasks(file).find((one) => typeof one === "object" && one !== null && one.id === id);

const write = (dir: string, file: string, body: string): void => {
  const part = join(dir, `.${file}.${process.pid}.part`);
  writeFileSync(part, body);
  renameSync(part, join(dir, file));
};

const readOr = (file: string): string | undefined => { try { return readFileSync(file, "utf8"); } catch { return undefined; } };

/**
 * Writes the tab's cards as this conversation's task file stands: a card whose words changed is written whole, one whose task is not
 * in the file is removed. A card that holds a press not in `taken` is left as it is, for the next sync to take. No other task file is
 * read; the tab's files that are not the package's cards are left alone.
 */
export function mirror(tasks: string, person: string, taken: ReadonlyMap<string, string> = new Map()): void {
  const dir = join(person, TAB);
  mkdirSync(dir, { recursive: true });
  const wanted = new Map(readTasks(tasks).flatMap((task) => cardOf(task) ?? []).map((card) => [card.file, cardText(card)]));
  const untaken = (file: string, now: string | undefined): boolean => now !== undefined && readPress(now) !== undefined && taken.get(file) !== now;
  for (const file of readdirSync(dir)) {
    if (!file.startsWith(PREFIX) || !file.endsWith(".md") || wanted.has(file)) continue;
    if (!untaken(file, readOr(join(dir, file)))) rmSync(join(dir, file), { force: true });
  }
  for (const [file, body] of wanted) {
    const now = readOr(join(dir, file));
    if (now !== body && !untaken(file, now)) write(dir, file, body);
  }
}

/** The task file changed since the snapshot as the press asked: a run recorded, or `enabled` as pressed. */
const acknowledged = (pressed: Press, before: Stored, after: Stored | undefined): boolean =>
  after !== undefined && (pressed === "run" ? JSON.stringify(history(after)) !== JSON.stringify(history(before)) : (after.enabled !== false) === (pressed === "on"));

/** One session's board: its conversation's task file, the person's board, and whether the session still holds it. */
export type Board = {
  readonly pi: Pick<ExtensionAPI, "sendUserMessage" | "getCommands">;
  readonly tasks: string;
  readonly person: string;
  /** False once the session that made it has ended: nothing more is sent or written for it. */
  readonly live: () => boolean;
  /** Resolves at the task file's next change, or after `ms`, whichever comes first. */
  readonly changed: (ms: number) => Promise<void>;
};

/**
 * A press, done once by the scheduler this pi runs, through its own `/cron` command, which pi runs as a command and records no message
 * for. It is sent only where the card's file is the one its id names, the id is a task of this conversation's file, and `/cron` is the
 * scheduler's registered command. Only the task file acknowledges it: a switch at once, since the command writes before it returns; a
 * run once the scheduler records it, which it does after its command returns, waited for up to `RUN_WAIT_MS`. Whatever the outcome,
 * the sync's mirror then writes the card as the file stands, without the press.
 */
async function dispatch(board: Board, file: string, raw: string): Promise<void> {
  const asked = readPress(raw);
  if (asked === undefined) return;
  const before = file === `${PREFIX}${asked.id}.md` ? taskIn(board.tasks, asked.id) : undefined;
  const known = board.pi.getCommands().some((one) => one.source === "extension" && one.name === COMMAND);
  if (before === undefined || !known || !board.live()) return;
  try {
    await board.pi.sendUserMessage(`/${COMMAND} ${PRESSES[asked.press]} ${asked.id}`, { expandPromptTemplates: true });
  } catch {
    return;
  }
  if (asked.press !== "run") return;
  const until = Date.now() + RUN_WAIT_MS;
  while (board.live() && Date.now() < until && !acknowledged("run", before, taskIn(board.tasks, asked.id))) await board.changed(until - Date.now());
}

/**
 * The one reader of the tab and the one writer of its cards. It takes every press found on the cards and dispatches each in turn, and
 * only then mirrors the task file onto the cards, so a mirror never runs over a press it has not taken. Once its session has ended it
 * sends and writes nothing more.
 */
export async function sync(board: Board): Promise<void> {
  const dir = join(board.person, TAB);
  let files: string[];
  try { files = readdirSync(dir); } catch { files = []; }
  const taken = new Map<string, string>();
  for (const file of files) {
    if (!file.startsWith(PREFIX) || !file.endsWith(".md")) continue;
    const raw = readOr(join(dir, file));
    if (raw !== undefined && readPress(raw) !== undefined) taken.set(file, raw);
  }
  for (const [file, raw] of taken) await dispatch(board, file, raw);
  if (board.live()) mirror(board.tasks, board.person, taken);
}

/**
 * The board's 后台任务 tab, kept as this conversation's task file stands, and its presses done. Each trigger (either watcher, the
 * session's start) only asks for a sync; syncs run one after another, one more at most waiting; a session's syncs end with it.
 */
export function boardCards(pi: ExtensionAPI): void {
  if (process.env[CHILD] === "1") return;
  let end: (() => void) | undefined;
  pi.on("session_start", (_event, ctx) => {
    end?.();
    end = undefined;
    const person = personDir(ctx.cwd);
    if (person === undefined) return;
    const dataDir = dataDirOf(ctx.cwd, isProjectTrusted(ctx));
    const tasks = tasksFile(dataDir, ctx.sessionManager.getSessionId());
    const tab = join(person, TAB);
    mkdirSync(dataDir, { recursive: true });
    mkdirSync(tab, { recursive: true });
    let live = true;
    const watchers: FSWatcher[] = [];
    const waiting = new Set<() => void>();
    const changed = (ms: number): Promise<void> => new Promise((done) => {
      const over = (): void => { clearTimeout(timer); waiting.delete(over); done(); };
      const timer = setTimeout(over, ms);
      waiting.add(over);
    });
    const board: Board = { pi, tasks, person, live: () => live, changed };
    let chain = Promise.resolve();
    let asked = false;
    const ask = (): void => {
      if (asked || !live) return;
      asked = true;
      chain = chain.then(async () => { asked = false; if (live) await sync(board); }).catch(() => { /* mended at the next sync */ });
    };
    const own = (dir: string, listener: () => void): void => {
      try {
        const watcher = watch(dir, listener);
        watcher.on("error", () => { watcher.close(); });
        watchers.push(watcher);
      } catch { /* mended at the next session start */ }
    };
    own(dataDir, () => { for (const over of [...waiting]) over(); ask(); });
    own(tab, ask);
    end = () => { live = false; for (const one of watchers.splice(0)) one.close(); for (const over of [...waiting]) over(); };
    ask();
  });
  pi.on("session_shutdown", () => { end?.(); end = undefined; });
}

export default function (pi: ExtensionAPI): void {
  boardCards(pi);
}
