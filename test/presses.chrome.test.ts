import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { chrome, chromeAt } from "./chrome.js";

const at = chromeAt();
/** How long the board holds each command's answer, as a real computer did on a walk: over ten seconds. */
const HOLD = 10_000;

/**
 * The board's bridge before the page's own script: one scheduled task A, on or off as the page's address says. Each command is kept in
 * `window.called` as it is asked and answered `HOLD` ms later; `/cron disable|enable <id>` then writes the task off or on, as the
 * scheduler does, and the board says the files changed. Where the address says `refuse`, the first `/cron` is refused.
 */
const bridge = (enabled: boolean, refuse: boolean) => `<script>
(() => {
  const heard = new Map(), files = new Map();
  let stamp = 1000, refusing = ${String(refuse)};
  const set = (file, facts) => files.set(file, { modified: ++stamp, text: "---\\n" + Object.entries(facts).map(([key, value]) => key + ": " + JSON.stringify(value)).join("\\n") + "\\n---\\n" });
  const T0 = Date.now() + 86_400_000;
  const task = (enabled) => set("schedule-A.md", { kind: "task", type: "schedule", id: "A", name: "Task A", schedule: { type: "cron", expr: "30 8 * * 1-5" }, enabled, runner: "cx", ...(enabled ? { next: new Date(T0).toISOString() } : {}), runs: [] });
  task(${String(enabled)});
  window.called = [];
  window.out = 0;
  window.cxBoard = {
    context: { locale: "en" },
    on: (name, listener) => heard.set(name, [...(heard.get(name) ?? []), listener]),
    list: async () => [...files].map(([file, one]) => ({ file, modified: one.modified, size: one.text.length })),
    read: async (file) => files.get(file).text,
    write: async (file, text) => { files.set(file, { modified: ++stamp, text }); return { file, modified: stamp, size: text.length }; },
    command: async (name, args) => {
      window.called.push(name + " " + args);
      window.out++;
      try { await new Promise((done) => setTimeout(done, ${String(HOLD)})); } finally { window.out--; }
      if (name === "cron" && refusing) { refusing = false; throw new Error("command_error"); }
      if (name === "cron") { const [verb] = String(args).split(" "); if (verb === "enable" || verb === "disable") task(verb === "enable"); if (verb === "delete") files.delete("schedule-A.md"); }
      setTimeout(() => { for (const one of heard.get("files") ?? []) one(); }, 15);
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
    const page = html.replace('<body class="kit">', `<body class="kit">${bridge(url.searchParams.get("on") !== "0", url.searchParams.has("refuse"))}${kit}`);
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(page);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const where = server.address();
  address = typeof where === "object" && where !== null ? `http://127.0.0.1:${String(where.port)}/` : "";
});
afterAll(async () => { await new Promise((done) => server.close(done)); });

type Browser = Awaited<ReturnType<typeof chrome>>;
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
/** The middle of task A's key `act`, where a pointer presses it. */
const key = (browser: Browser, act: string) => browser.evaluate<{ x: number; y: number } | null>(`(() => {
  const one = document.querySelector('[id="schedule-A.md"] [data-act="${act}"]'), box = one?.getBoundingClientRect();
  return box === undefined ? null : { x: box.left + box.width / 2, y: box.top + box.height / 2 };
})()`);
/** A press of task A's key by the pointer, as the browser's own input: the switch is pressed at the point the first press found it. */
async function press(browser: Browser, act: string, at?: { x: number; y: number }): Promise<{ x: number; y: number }> {
  const point = at ?? await key(browser, act);
  if (point === null) throw new Error(`no ${act} key`);
  await browser.press(point.x, point.y);
  await pause(300);
  return point;
}
/** Until no command has been out for two seconds: a press remembered behind the last answer is sent within that. */
async function quiet(browser: Browser): Promise<void> {
  for (let still = 0; still < 4; ) {
    await pause(500);
    still = await browser.evaluate<number>("window.out") === 0 ? still + 1 : 0;
  }
}
const state = (browser: Browser) => browser.evaluate<{ on: string | null; cron: string[]; row: boolean }>(`({
  on: document.querySelector('[id="schedule-A.md"] [data-act="switch"]')?.getAttribute("aria-checked") ?? null,
  cron: window.called.filter((one) => one.startsWith("cron ")),
  row: document.querySelector('[id="schedule-A.md"]') !== null,
})`);

async function walk(query: string, steps: (browser: Browser) => Promise<void>) {
  const browser = await chrome(at!, 384, 600);
  try {
    await browser.open(`${address}?${query}`);
    await pause(600);
    await steps(browser);
    await quiet(browser);
    return await state(browser);
  } finally { await browser.close(); }
}

it.skipIf(at === undefined)("turns a task on again when its switch is pressed off and on at the same point before the first answer comes", async () => {
  expect(await walk("on=1", async (browser) => {
    const point = await press(browser, "switch");
    await press(browser, "switch", point);
    expect((await state(browser)).on).toBe("true");
  })).toEqual({ on: "true", cron: ["cron disable A", "cron enable A"], row: true });
}, 90_000);

it.skipIf(at === undefined)("sends nothing more where the switch is pressed off, on and off before the first answer comes", async () => {
  expect(await walk("on=1", async (browser) => {
    const point = await press(browser, "switch");
    await press(browser, "switch", point);
    await press(browser, "switch", point);
  })).toEqual({ on: "false", cron: ["cron disable A"], row: true });
}, 90_000);

it.skipIf(at === undefined)("drops what was pressed behind a press the board refuses, the row drawn as its task stands", async () => {
  expect(await walk("on=1&refuse", async (browser) => {
    const point = await press(browser, "switch");
    await press(browser, "switch", point);
    await press(browser, "switch", point);
  })).toEqual({ on: "true", cron: ["cron disable A"], row: true });
}, 90_000);

it.skipIf(at === undefined)("runs a task whose ▶ is pressed while its switching on is out, once that is answered", async () => {
  expect(await walk("on=0", async (browser) => {
    await press(browser, "switch");
    await press(browser, "run");
  })).toEqual({ on: "true", cron: ["cron enable A", "cron run A"], row: true });
}, 90_000);

it.skipIf(at === undefined)("deletes a task whose × is answered while its switching off is out, once that is answered", async () => {
  expect(await walk("on=1", async (browser) => {
    await press(browser, "switch");
    await press(browser, "delete");
    await press(browser, "delete-yes");
  })).toEqual({ on: null, cron: ["cron disable A", "cron delete A"], row: false });
}, 90_000);
