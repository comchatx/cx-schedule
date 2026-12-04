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

/** The task file changed since the snapshot as the press asked: a run recorded, or `enabled` as pressed. */
const acknowledged = (pressed: Press, before: Stored, after: Stored | undefined): boolean =>
  after !== undefined && (pressed === "run" ? JSON.stringify(history(after)) !== JSON.stringify(history(before)) : (after.enabled !== false) === (pressed === "on"));

/** What a press needs of pi and of the task file's changes. */
export type Presser = {
  readonly pi: Pick<ExtensionAPI, "sendUserMessage" | "getCommands">;
  readonly tasks: string;
  readonly person: string;
  /** Resolves at the task file's next change, or after `ms`, whichever comes first. */
  readonly changed: (ms: number) => Promise<void>;
};

/**
 * A press on a card, done once by the scheduler this pi runs, through its own `/cron` command, which pi runs as a command and records
 * no message for. The press is sent only where the card's file is the one its id names, the id is a task of this conversation's file,
 * and `/cron` is the scheduler's registered command. It is acknowledged by the task file alone: a switch at once, since the command
 * writes before it returns; a run once the scheduler records it, which it does after its command returns. A press the file does not
 * acknowledge, one refused before it is sent and one whose command throws all end alike: the card is written again as the file stands,
 * without the press, and the page says it did not go through.
 */
export async function press({ pi, tasks, person, changed }: Presser, file: string, raw: string): Promise<void> {
  const asked = readPress(raw);
  if (asked === undefined) return;
  try {
    const before = file === `${PREFIX}${asked.id}.md` ? taskIn(tasks, asked.id) : undefined;
    const known = pi.getCommands().some((one) => one.source === "extension" && one.name === COMMAND);
    if (before === undefined || !known) return;
    await pi.sendUserMessage(`/${COMMAND} ${PRESSES[asked.press]} ${asked.id}`, { expandPromptTemplates: true });
    if (asked.press === "run" && !acknowledged("run", before, taskIn(tasks, asked.id))) {
      const until = Date.now() + RUN_WAIT_MS;
      while (Date.now() < until && !acknowledged("run", before, taskIn(tasks, asked.id))) await changed(until - Date.now());
    }
  } catch {
    /* ends as a press the file did not acknowledge */
  } finally {
    mirror(tasks, person);
  }
}

/** The board's 后台任务 tab, kept as this conversation's task file stands, and its presses done. */
export function boardCards(pi: ExtensionAPI): void {
  if (process.env[CHILD] === "1") return;
  const watchers: FSWatcher[] = [];
  const stop = (): void => { for (const one of watchers.splice(0)) one.close(); };
  pi.on("session_start", (_event, ctx) => {
    stop();
    const person = personDir(ctx.cwd);
    if (person === undefined) return;
    const dataDir = dataDirOf(ctx.cwd, isProjectTrusted(ctx));
    const tasks = tasksFile(dataDir, ctx.sessionManager.getSessionId());
    const tab = join(person, TAB);
    mkdirSync(dataDir, { recursive: true });
    mkdirSync(tab, { recursive: true });
    const waiting = new Set<() => void>();
    const changed = (ms: number): Promise<void> => new Promise((done) => {
      const end = (): void => { clearTimeout(timer); waiting.delete(end); done(); };
      const timer = setTimeout(end, ms);
      waiting.add(end);
    });
    const kept = (): void => {
      try { mirror(tasks, person); } catch { /* mended at the next session start or press */ }
      for (const end of [...waiting]) end();
    };
    /** Each card's press as it was taken, so a second look at the tab before the card is written again does not do it twice. */
    const taken = new Map<string, string>();
    const pressed = (): void => {
      let files: string[];
      try { files = readdirSync(tab); } catch { return; }
      for (const file of files) {
        if (!file.startsWith(PREFIX) || !file.endsWith(".md")) continue;
        let raw: string;
        try { raw = readFileSync(join(tab, file), "utf8"); } catch { continue; }
        if (readPress(raw) === undefined) { taken.delete(file); continue; }
        if (taken.get(file) === raw) continue;
        taken.set(file, raw);
        void press({ pi, tasks, person, changed }, file, raw).catch(() => {});
      }
    };
    const own = (dir: string, listener: () => void): void => {
      try {
        const watcher = watch(dir, listener);
        watcher.on("error", () => { watcher.close(); });
        watchers.push(watcher);
      } catch { /* mended at the next session start or press */ }
    };
    own(dataDir, kept);
    own(tab, pressed);
    kept();
    pressed();
  });
  pi.on("session_shutdown", stop);
}

export default function (pi: ExtensionAPI): void {
  boardCards(pi);
}
