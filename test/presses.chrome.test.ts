import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { chrome, chromeAt } from "./chrome.js";

const at = chromeAt();
/** How long the board holds each command's answer, as a real computer did on a walk: over ten seconds. */
const HOLD = 10_000;

/**
 * The board's bridge before the page's own script: one scheduled task A, on or off as the page's address says, and a task B, on, where it
 * says `two`. Each command is kept in `window.called` as it is asked and answered `HOLD` ms later; `/cron disable|enable <id>` then writes
 * the task off or on, as the scheduler does, and the board says the files changed. Where the address says `refuse`, the first `/cron` is
 * refused. `window.drop()` deletes task A from another place: its file goes and the board says so.
 */
const bridge = (enabled: boolean, refuse: boolean, two: boolean) => `<script>
(() => {
  const heard = new Map(), files = new Map(), dropped = new Set();
  let stamp = 1000, refusing = ${String(refuse)};
  const set = (file, facts) => files.set(file, { modified: ++stamp, text: "---\\n" + Object.entries(facts).map(([key, value]) => key + ": " + JSON.stringify(value)).join("\\n") + "\\n---\\n" });
  const T0 = Date.now() + 86_400_000;
  const task = (enabled, id = "A") => dropped.has(id) || set("schedule-" + id + ".md", { kind: "task", type: "schedule", id, name: "Task " + id, schedule: { type: "cron", expr: "30 8 * * 1-5" }, enabled, runner: "cx", ...(enabled ? { next: new Date(T0 + (id === "A" ? 0 : 3_600_000)).toISOString() } : {}), runs: [] });
  task(${String(enabled)});
  if (${String(two)}) task(true, "B");
  const told = () => setTimeout(() => { for (const one of heard.get("files") ?? []) one(); }, 15);
  window.drop = () => { dropped.add("A"); files.delete("schedule-A.md"); told(); };
  window.called = [];
  window.out = 0;
  window.cxBoard = {
    context: { locale: "en" },
    on: (name, listener) => heard.set(name, [...(heard.get(name) ?? []), listener]),
    list: async () => [...files].map(([file, one]) => ({ file, modified: one.modified, size: one.text.length })),
    read: async (file) => files.get(file).text,
    write: async (file, text) => { files.set(file, { modified: ++stamp, text }); return { file, modified: stamp, size: text.length }; },
    // As the platform's page proxy does: a command made with no live press is refused there, "no_press", and never reaches the app.
    command: async (name, args) => {
      if (navigator.userActivation?.isActive !== true) { (window.refused ??= []).push(name + " " + args); throw new Error("no_press"); }
      window.called.push(name + " " + args);
      window.out++;
      try { await new Promise((done) => setTimeout(done, ${String(HOLD)})); } finally { window.out--; }
      if (name === "cron" && refusing) { refusing = false; throw new Error("command_error"); }
      if (name === "cron") { const [verb, id] = String(args).split(" "); if (verb === "enable" || verb === "disable") task(verb === "enable", id); if (verb === "delete") files.delete("schedule-" + id + ".md"); }
      told();
      return { ok: true };
    },
  };
})();
</script>`;

let server: Server;
let address = "";
/** The theme's values and the board's kit, which every page is handed: ▶ and × take their size from them (`--space-7`). */
const KIT = join(import.meta.dirname, "..", "node_modules", "@comchatx", "cx-board", "kit");
const THEME = JSON.parse(readFileSync(join(import.meta.dirname, "rig", "theme.json"), "utf8")) as Record<"light", Record<string, string>>;
const kit = `<style>:root { ${Object.entries(THEME.light).map(([name, value]) => `${name}: ${value};`).join(" ")} }</style>`
  + `<style>${readFileSync(join(KIT, "kit.css"), "utf8")}</style><script>${readFileSync(join(KIT, "kit.js"), "utf8")}</script>`;
beforeAll(async () => {
  const html = readFileSync(new URL("../page/tasks.html", import.meta.url), "utf8");
  server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://presses.invalid");
    const page = html.replace('<body class="kit">', `<body class="kit">${bridge(url.searchParams.get("on") !== "0", url.searchParams.has("refuse"), url.searchParams.has("two"))}${kit}`);
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(page);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const where = server.address();
  address = typeof where === "object" && where !== null ? `http://127.0.0.1:${String(where.port)}/` : "";
});
afterAll(async () => { await new Promise((done) => server.close(done)); });

type Browser = Awaited<ReturnType<typeof chrome>>;
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
/** The middle of a task's key `act`, task A's unless named, where a pointer presses it. */
const key = (browser: Browser, act: string, id = "A") => browser.evaluate<{ x: number; y: number } | null>(`(() => {
  const one = document.querySelector('[id="schedule-${id}.md"] [data-act="${act}"]'), box = one?.getBoundingClientRect();
  return box === undefined ? null : { x: box.left + box.width / 2, y: box.top + box.height / 2 };
})()`);
/** A press of task A's key by the pointer, as the browser's own input: the switch is pressed at the point the first press found it. */
async function press(browser: Browser, act: string, at?: { x: number; y: number }, id = "A"): Promise<{ x: number; y: number }> {
  const point = at ?? await key(browser, act, id);
  if (point === null) throw new Error(`no ${act} key`);
  await browser.press(point.x, point.y);
  await pause(300);
  return point;
}
/** Until no command has been out for two seconds: a press waiting behind the last answer is sent within that. */
async function quiet(browser: Browser): Promise<void> {
  for (let still = 0; still < 4; ) {
    await pause(500);
    still = await browser.evaluate<number>("window.out") === 0 ? still + 1 : 0;
  }
}
const state = (browser: Browser) => browser.evaluate<{ on: string | null; cron: string[]; row: boolean; play: boolean; synced: number }>(`({
  on: document.querySelector('[id="schedule-A.md"] [data-act="switch"]')?.getAttribute("aria-checked") ?? null,
  cron: window.called.filter((one) => one.startsWith("cron ")),
  row: document.querySelector('[id="schedule-A.md"]') !== null,
  play: document.querySelector('[id="schedule-A.md"] [data-act="run"]') !== null,
  synced: window.called.filter((one) => one.startsWith("cx-schedule ")).length,
})`);

async function walk(query: string, steps: (browser: Browser) => Promise<void>, width = 384) {
  const browser = await chrome(at!, width, 600);
  try {
    await browser.open(`${address}?${query}`);
    await pause(600);
    await steps(browser);
    await quiet(browser);
    return await state(browser);
  } finally { await browser.close(); }
}

const LONG = 150_000;

for (const width of [384, 288]) {
  it.skipIf(at === undefined)(`draws no ▶ while the switch pressed off and on is out, and ▶ once the on is answered, at ${String(width)} px`, async () => {
    expect(await walk("on=1", async (browser) => {
      const point = await press(browser, "switch");
      await press(browser, "switch", point);
      expect((await state(browser)).play).toBe(false);
    }, width)).toEqual({ on: "true", cron: ["cron disable A", "cron enable A"], row: true, play: true, synced: 0 });
  }, LONG);
}

it.skipIf(at === undefined)("turns a task on again when its switch is pressed off and on at the same point before the first answer comes", async () => {
  expect(await walk("on=1", async (browser) => {
    const point = await press(browser, "switch");
    await press(browser, "switch", point);
    expect((await state(browser)).on).toBe("true");
  })).toEqual({ on: "true", cron: ["cron disable A", "cron enable A"], row: true, play: true, synced: 0 });
}, LONG);

it.skipIf(at === undefined)("sends each of off, on and off at its own press before the first answer comes, the task ending off", async () => {
  expect(await walk("on=1", async (browser) => {
    const point = await press(browser, "switch");
    await press(browser, "switch", point);
    await press(browser, "switch", point);
  })).toEqual({ on: "false", cron: ["cron disable A", "cron enable A", "cron disable A"], row: true, play: false, synced: 0 });
}, LONG);

it.skipIf(at === undefined)("runs a task and then turns it off where ▶ is pressed and then the switch, before the first answer comes", async () => {
  expect(await walk("on=1", async (browser) => {
    await press(browser, "run");
    await press(browser, "switch");
  })).toEqual({ on: "false", cron: ["cron run A", "cron disable A"], row: true, play: false, synced: 0 });
}, LONG);

it.skipIf(at === undefined)("sends the presses made after a press the board refuses, each at its own press, the task ending as the last asked", async () => {
  expect(await walk("on=1&refuse", async (browser) => {
    const point = await press(browser, "switch");
    await press(browser, "switch", point);
    await press(browser, "switch", point);
  })).toEqual({ on: "false", cron: ["cron disable A", "cron enable A", "cron disable A"], row: true, play: false, synced: 0 });
}, LONG);

it.skipIf(at === undefined)("sends each press at its own press, the row gone where its task is deleted from another place meanwhile", async () => {
  expect(await walk("on=1", async (browser) => {
    const point = await press(browser, "switch");
    await press(browser, "switch", point);
    await browser.evaluate("window.drop()");
  })).toEqual({ on: null, cron: ["cron disable A", "cron enable A"], row: false, play: false, synced: 0 });
}, LONG);

it.skipIf(at === undefined)("draws ▶ on a task switched on only once the on is answered, and runs it at ▶'s press then", async () => {
  expect(await walk("on=0", async (browser) => {
    await press(browser, "switch");
    expect((await state(browser)).play).toBe(false);
    await quiet(browser);
    await press(browser, "run");
  })).toEqual({ on: "true", cron: ["cron enable A", "cron run A"], row: true, play: true, synced: 0 });
}, LONG);

it.skipIf(at === undefined)("deletes a task whose 删除 is pressed while its switching off is out, the delete sent at its own press", async () => {
  expect(await walk("on=1", async (browser) => {
    await press(browser, "switch");
    await press(browser, "delete");
    await press(browser, "delete-yes");
  })).toEqual({ on: null, cron: ["cron disable A", "cron delete A"], row: false, play: false, synced: 0 });
}, LONG);

it.skipIf(at === undefined)("sends a press on one row while another row's press is out, each row's presses in their own order", async () => {
  expect(await walk("on=1&two", async (browser) => {
    await press(browser, "switch");
    await press(browser, "switch", undefined, "A");
    await press(browser, "switch", undefined, "B");
    expect(await browser.evaluate<boolean>(`document.querySelector('[id="schedule-B.md"] [data-act="switch"]').getAttribute("aria-checked") === "false"`)).toBe(true);
  })).toMatchObject({ on: "true", cron: ["cron disable A", "cron enable A", "cron disable B"] });
}, LONG);
