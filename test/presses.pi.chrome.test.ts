import { readdirSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { join } from "node:path";
import { JsonScheduledTaskStore } from "@amaster.ai/pi-task-scheduler/stores";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import { afterEach, beforeEach, expect, it } from "vitest";
import { boardCards } from "../extensions/board-cards.js";
import { box, until } from "./box.js";
import { chrome, chromeAt } from "./chrome.js";

const at = chromeAt();
/** How long each command's answer is held after pi has run it, as a slow computer did on a walk: ten seconds. */
const HOLD = 10_000;
const LONG = 180_000;
/** A case's start and end: Chrome and pi started cold on a CI machine take longer than a hook's default ten seconds. */
const SETUP = 60_000;

/**
 * How the board answers, apart from what pi did: the first `/cron` run and answered refused (`late`), or refused and never run
 * (`refuse`); each answer held `hold` ms in place of `HOLD`. Otherwise each command is run in pi and answered.
 */
type Script = { readonly cron?: "late" | "refuse"; readonly hold?: number };

type Browser = Awaited<ReturnType<typeof chrome>>;
let pi: Awaited<ReturnType<typeof box>>;
let browser: Browser | undefined;
let server: Server;
/** What the case's start made, closed at its end in the reverse order: a start that did not finish closes only what it made. */
const closing: (() => Promise<unknown>)[] = [];
let address = "";
let script: Script = {};
let called: string[] = [];
let out = 0;

/**
 * The board's bridge before the page's own script: the tab's list and reads are the box's card files on disk, a command is sent to the
 * box's pi, and the board says the files changed when the tab's listing does, as the platform's watch of the tab does.
 */
const bridge = `<script>
(() => {
  const heard = new Map();
  const ask = async (path, body) => {
    const answer = await (await fetch(path, { method: "POST", body: JSON.stringify(body ?? {}) })).json();
    if (answer.error !== undefined) throw new Error(answer.error);
    return answer.value;
  };
  let seen;
  const look = async () => {
    try {
      const now = JSON.stringify(await ask("/board/list"));
      if (seen !== undefined && now !== seen) for (const one of heard.get("files") ?? []) one();
      seen = now;
    } catch {}
    setTimeout(look, 250);
  };
  window.cxBoard = {
    context: { locale: "en" },
    on: (name, listener) => heard.set(name, [...(heard.get(name) ?? []), listener]),
    list: () => ask("/board/list"),
    read: (file) => ask("/board/read", { file }),
    write: async () => { throw new Error("no writes here"); },
    // As the platform's page proxy does: a command made with no live press is refused there, "no_press", and never reaches the app.
    command: async (name, args) => { if (navigator.userActivation?.isActive !== true) { (window.refused ??= []).push(name + " " + args); throw new Error("no_press"); } return ask("/board/command", { name, args }); },
  };
  void look();
})();
</script>`;

const KIT = join(import.meta.dirname, "..", "node_modules", "@comchatx", "cx-board", "kit");
const THEME = JSON.parse(readFileSync(join(import.meta.dirname, "rig", "theme.json"), "utf8")) as Record<"light", Record<string, string>>;
const kit = `<style>:root { ${Object.entries(THEME.light).map(([name, value]) => `${name}: ${value};`).join(" ")} }</style>`
  + `<style>${readFileSync(join(KIT, "kit.css"), "utf8")}</style><script>${readFileSync(join(KIT, "kit.js"), "utf8")}</script>`;
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
const body = async (request: IncomingMessage): Promise<Record<string, unknown>> => {
  let text = "";
  for await (const chunk of request) text += String(chunk);
  return text === "" ? {} : JSON.parse(text) as Record<string, unknown>;
};

async function command(name: string, args: string): Promise<unknown> {
  called.push(`${name} ${args}`);
  out++;
  try {
    const first = name === "cron" && !called.slice(0, -1).some((one) => one.startsWith("cron "));
    const refuse = first && script.cron === "refuse";
    if (!refuse) await pi.session.prompt(`/${name} ${args}`);
    await pause(script.hold ?? HOLD);
    if (refuse || (first && script.cron === "late")) return { error: "command_error" };
    return { value: { ok: true } };
  } finally { out--; }
}

beforeEach(async () => {
  script = {};
  called = [];
  // Chrome is started before the box, which gives the process a home of its own that Chrome does not start in.
  browser = at === undefined ? undefined : await chrome(at, 384, 600);
  const made = browser;
  if (made !== undefined) closing.push(() => made.close());
  pi = await box([boardCards]);
  const started = pi;
  closing.push(() => started.close());
  const html = readFileSync(new URL("../page/tasks.html", import.meta.url), "utf8").replace('<body class="kit">', `<body class="kit">${bridge}${kit}`);
  server = createServer((request, response) => {
    const answer = (value: unknown): void => { response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(value)); };
    if (request.method !== "POST") { response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html); return; }
    void body(request).then(async (asked) => {
      if (request.url === "/board/list") {
        answer({ value: readdirSync(pi.tab).filter((one) => one.endsWith(".md")).map((file) => { const seen = statSync(join(pi.tab, file)); return { file, modified: seen.mtimeMs, size: seen.size }; }) });
      } else if (request.url === "/board/read") {
        try { answer({ value: readFileSync(join(pi.tab, String(asked["file"])), "utf8") }); } catch { answer({ error: "missing" }); }
      } else answer(await command(String(asked["name"]), String(asked["args"])));
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const listening = server;
  closing.push(() => new Promise((done) => listening.close(done)));
  const where = server.address();
  address = typeof where === "object" && where !== null ? `http://127.0.0.1:${String(where.port)}/` : "";
}, SETUP);
afterEach(async () => {
  for (let close = closing.pop(); close !== undefined; close = closing.pop()) await close();
}, SETUP);

/** Task A, made through the scheduler's own tool and drawn as its card: its id and its card's file. */
async function made(): Promise<{ id: string; file: string }> {
  pi.faux.setResponses([
    fauxAssistantMessage([fauxToolCall("scheduler_create", { name: "A", prompt: "Check A", type: "cron", schedule: "30 8 * * 1-5" })], { stopReason: "toolUse" }),
    fauxAssistantMessage([fauxText("Set.")]),
  ]);
  await pi.session.prompt("make A");
  const file = await until(() => Object.keys(pi.cards()).find((one) => /^schedule-.+\.md$/.test(one)), "task A's card");
  return { id: /^schedule-(.+)\.md$/.exec(file)![1]!, file };
}
/** Task A as the scheduler's own file holds it: on or off, or undefined once deleted. */
function stands(id: string): boolean | undefined {
  const file = readdirSync(pi.data).find((one) => /^tasks-[0-9a-f]{64}\.json$/.test(one));
  const tasks = file === undefined ? [] : JSON.parse(readFileSync(join(pi.data, file), "utf8")) as { id: string; enabled: boolean }[];
  return tasks.find((one) => one.id === id)?.enabled;
}

async function press(browser: Browser, file: string, act: string): Promise<void> {
  const point = await browser.evaluate<{ x: number; y: number } | null>(`(() => {
    const box = document.querySelector('[id="${file}"] [data-act="${act}"]')?.getBoundingClientRect();
    return box === undefined ? null : { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  })()`);
  if (point === null) throw new Error(`no ${act} key`);
  await browser.press(point.x, point.y);
  await pause(300);
}
/** Until no command has been out for three seconds and the page has drawn what the board last said. */
async function quiet(): Promise<void> {
  for (let still = 0; still < 6; ) {
    await pause(500);
    still = out === 0 ? still + 1 : 0;
  }
}
const row = (browser: Browser, file: string) => browser.evaluate<{ on: string | null; next: boolean; row: boolean }>(`({
  on: document.querySelector('[id="${file}"] [data-act="switch"]')?.getAttribute("aria-checked") ?? null,
  next: document.querySelector('[id="${file}"] .tk-fact[data-step="todo"]') !== null,
  row: document.querySelector('[id="${file}"]') !== null,
})`);

/** Task A's switch pressed off, then pressed on four seconds later while the off is out; `meanwhile` runs between. */
async function offThenOn(meanwhile: (id: string) => Promise<void> = async () => {}) {
  const { id, file } = await made();
  await browser!.open(address);
  await pause(1000);
  await press(browser!, file, "switch");
  await pause(4000);
  await press(browser!, file, "switch");
  await meanwhile(id);
  await quiet();
  return { ...await row(browser!, file), cron: called.filter((one) => one.startsWith("cron ")).map((one) => one.replace(id, "A")), synced: called.filter((one) => one.startsWith("cx-schedule ")).length, file: stands(id) };
}

/** How long the scheduler's next save is held, once: a write on a slow computer. */
let slowNext = 0;
const proto = JsonScheduledTaskStore.prototype as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
const save = proto["save"]!;
proto["save"] = async function (this: unknown) {
  const held = slowNext;
  slowNext = 0;
  if (held > 0) await pause(held);
  return save.call(this);
};
/** Task A's runs as the scheduler's own file holds them. */
function runsOf(id: string): { status: string }[] {
  const file = readdirSync(pi.data).find((one) => /^tasks-[0-9a-f]{64}\.json$/.test(one));
  const tasks = file === undefined ? [] : JSON.parse(readFileSync(join(pi.data, file), "utf8")) as { id: string; runHistory?: { status: string }[] }[];
  return (tasks.find((one) => one.id === id)?.runHistory ?? []).filter((one) => !["paused", "resumed", "created"].includes(one.status));
}

it.skipIf(at === undefined)("turns a task off and on again where the on is pressed four seconds after the off and the off is answered 8.8 seconds after its press, as on a walk", async () => {
  script = { hold: 8800 };
  expect(await offThenOn()).toEqual({ on: "true", next: true, row: true, cron: ["cron disable A", "cron enable A"], synced: 0, file: true });
}, LONG);

it.skipIf(at === undefined)("draws no ▶ while off and on pressed 350 ms apart are out, the first save nine seconds slow, and once the on is answered runs the task once at ▶'s press", async () => {
  const { id, file } = await made();
  await browser!.open(address);
  await pause(1000);
  slowNext = 9000;
  await press(browser!, file, "switch");
  await press(browser!, file, "switch");
  const play = () => browser!.evaluate<boolean>(`document.querySelector('[id="${file}"] [data-act="run"]') !== null`);
  expect(await play()).toBe(false);
  await quiet();
  expect(await play()).toBe(true);
  pi.faux.setResponses([fauxAssistantMessage([fauxText("Checked A.")])]);
  await press(browser!, file, "run");
  await quiet();
  for (let n = 0; n < 60 && runsOf(id).some((one) => one.status === "running"); n++) await pause(500);
  expect({ ...await row(browser!, file), cron: called.filter((one) => one.startsWith("cron ")).map((one) => one.replace(id, "A")), synced: called.filter((one) => one.startsWith("cx-schedule ")).length, file: stands(id), runs: runsOf(id).length })
    .toEqual({ on: "true", next: true, row: true, cron: ["cron disable A", "cron enable A", "cron run A"], synced: 0, file: true, runs: 1 });
}, LONG);

it.skipIf(at === undefined)("sends the on pressed while the off is out where the off is answered refused after pi turned the task off", async () => {
  script = { cron: "late" };
  expect(await offThenOn()).toEqual({ on: "true", next: true, row: true, cron: ["cron disable A", "cron enable A"], synced: 0, file: true });
}, LONG);

it.skipIf(at === undefined)("sends the on pressed while the off is out where the off is refused and the task stayed on, the task ending on", async () => {
  script = { cron: "refuse" };
  expect(await offThenOn()).toEqual({ on: "true", next: true, row: true, cron: ["cron disable A", "cron enable A"], synced: 0, file: true });
}, LONG);

it.skipIf(at === undefined)("leaves no row where the task is deleted from another place after the on pressed while the off is out", async () => {
  expect(await offThenOn(async (id) => { await pi.session.prompt(`/cron delete ${id}`); })).toEqual({ on: null, next: false, row: false, cron: ["cron disable A", "cron enable A"], synced: 0, file: undefined });
}, LONG);
