/**
 * The page in a browser, test-only: `node test/rig/serve.ts [port]` serves it as the board draws it, from canned card files.
 *
 * - `/page?scene=<scene>&lang=zh|en&theme=light|dark&delay=<ms>`: the page alone, as wide as the window.
 * - `/?scene=<scene>`: the page at the board's pane (384), a narrow board (288) and a phone (390), in zh and en, light and dark.
 *
 * The page gets what the platform's page proxy puts before it (`src/platform/pages-proxy.ts`): the root marked with the theme and the
 * language, the theme's values on `:root` (`theme.json`, copied from the platform), the board's bridge, then the kit (`@comchatx/cx-board`'s
 * `kit/`). The bridge here answers the tab's reads from the scene's files and each command after `delay` ms. A stop ends the command's card
 * as killed and a remove takes it away, as cx-background does; in a scene whose kill is `lost`, the stop is answered as handled and no card
 * is written, as pi-background answers a kill for a job it no longer has.
 *
 * cx's figure is the platform's (`src/web/cx.js`), handed to every page as `window.CxCharacter`; the rig hands it where `RIG_CX` names a
 * copy of that file, and a page without it draws no face, as on a board that hands none.
 */
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { pageWithParts } from "../parts.ts";

const HERE = import.meta.dirname;
const ROOT = join(HERE, "..", "..");
const KIT = join(ROOT, "node_modules", "@comchatx", "cx-board", "kit");

type Locale = "zh" | "en";
type Facts = Readonly<Record<string, unknown>>;
type Files = readonly (readonly [string, string])[];

const text = (facts: Facts): string => `---\n${Object.entries(facts).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join("\n")}\n---\n`;
const ago = (now: number, minutes: number): number => now - minutes * 60_000;
const iso = (ms: number): string => new Date(ms).toISOString();
/** Tomorrow at the hour, in the machine's own time, as the page reads it. */
const tomorrowAt = (now: number, hour: number): string => { const day = new Date(now); day.setDate(day.getDate() + 1); day.setHours(hour, 0, 0, 0); return day.toISOString(); };

function tasks(now: number, locale: Locale): Files {
  const task = (id: string, name: string, schedule: Facts, more: Facts): readonly [string, string] =>
    [`schedule-${id}.md`, text({ kind: "task", type: "schedule", id, name, schedule, enabled: true, ...more })];
  const zh = locale === "zh";
  return [
    task("price", zh ? "检查 Buy Box 价格" : "Check the Buy Box price", { type: "cron", expr: "0 9 * * 1-5" },
      { next: tomorrowAt(now, 9), last: { status: "success", at: iso(ago(now, 70)) }, runs: [{ status: "success", at: iso(ago(now, 70)) }] }),
    task("stock", zh ? "库存低于 20 件时提醒我" : "Tell me when stock falls under 20", { type: "cron", expr: "0 * * * *" },
      { next: iso(ago(now, -25)), last: { status: "error", at: iso(ago(now, 35)) }, runs: [{ status: "error", at: iso(ago(now, 35)) }] }),
    task("weekly", zh ? "整理每周销售报告" : "Put together the weekly sales report", { type: "cron", expr: "0 9 * * 1" },
      { enabled: false, runs: [] }),
  ];
}

/** Who runs each task: cx; a helper whose facts cx-subagents said; a helper no report named. */
function runners(now: number, locale: Locale): Files {
  const zh = locale === "zh";
  const task = (id: string, name: string, more: Facts): readonly [string, string] =>
    [`schedule-${id}.md`, text({ kind: "task", type: "schedule", id, name, schedule: { type: "cron", expr: "0 9 * * 1-5" }, enabled: true, next: tomorrowAt(now, 9), runs: [], ...more })];
  return [
    task("mine", zh ? "检查 Buy Box 价格" : "Check the Buy Box price", { runner: "cx", last: { status: "success", at: iso(ago(now, 70)) }, runs: [{ status: "success", at: iso(ago(now, 70)) }] }),
    task("guard", zh ? "守护 B0EXAMPLE1 的 Buy Box" : "Guard B0EXAMPLE1's Buy Box", { runner: "buy-box", who: { title: { zh: "购物车守护", en: "Buy Box guard" }, face: 4 }, runs: [{ status: "success", at: iso(ago(now, 50)) }] }),
    task("unnamed", zh ? "整理每周销售报告" : "Put together the weekly sales report", { runner: "delegate" }),
  ];
}

const command = (pid: number, job: string, start: number, line: string, facts: Facts): readonly [string, string] =>
  [`command-${String(pid)}-${job}-${String(start)}.md`, text({ kind: "command", log: `/tmp/${job}.log`, pid, job, command: line, start: iso(start), ...facts })];

/** Three commands: one running, one done, one failed. */
const three = (now: number): Files => [
  command(4101, "bg3", ago(now, 3), "python3 keepa_history.py --asin B0EXAMPLE1 --days 90", { status: "running" }),
  command(4102, "bg2", ago(now, 45), "node export-orders.mjs --since 2026-09-01", { status: "exited", exit: 0, end: iso(ago(now, 39)) }),
  command(4103, "bg1", ago(now, 80), "python3 sync_inventory.py", { status: "exited", exit: 1, end: iso(ago(now, 77)) }),
];

/** A command a helper started, as cx-background writes it. */
const helped = (now: number): readonly [string, string] => {
  const [file, body] = command(4110, "bg1", ago(now, 6), "node pull-reviews.mjs --asin B0EXAMPLE1", { status: "running", runner: "buy-box", who: { title: { zh: "购物车守护", en: "Buy Box guard" }, face: 4 } });
  return [file.replace(/\.md$/, "-helper.md"), body];
};

type Scene = {
  readonly about: string;
  readonly files: (now: number, locale: Locale) => Files;
  /** The keys the page presses as it opens, one after another, each the first of its kind: as a seller presses them. */
  readonly press?: readonly string[];
  /** How a kill is answered: the card written killed (cx-background), or handled with no card written. */
  readonly kill?: "write" | "lost";
  /** A scheduler's command refused after `delay` ms as a board that cannot be read refuses it, every list after it failing too. */
  readonly unreadable?: true;
  /** In the sheet view, how long a command's answer takes, ms; and how long a still waits before it is taken. */
  readonly delay?: number;
  readonly wait?: number;
};
/** What each scene holds, and the keys the page presses as it opens. */
export const SCENES: Readonly<Record<string, Scene>> = {
  both: { about: "both groups; three commands: running, done, failed", files: (now, locale) => [...tasks(now, locale), ...three(now)] },
  ask: { about: "the stop question open on the running command", files: (now, locale) => [...tasks(now, locale), ...three(now)], press: ["stop"] },
  stopped: {
    about: "■ and 停止 pressed; the card written killed: ⊖ with its time, ×; and one cut when cx's computer went off (⊖, start only)",
    files: (now, locale) => [...tasks(now, locale),
      command(4104, "bg4", ago(now, 12), "python3 reprice.py --dry-run", { status: "running" }),
      command(4105, "bg5", ago(now, 26 * 60), "node backfill-reviews.mjs", { status: "cut" }),
      command(4102, "bg2", ago(now, 45), "node export-orders.mjs --since 2026-09-01", { status: "exited", exit: 0, end: iso(ago(now, 39)) })],
    press: ["stop", "stop-yes"], kill: "write", delay: 300, wait: 2500,
  },
  refused: {
    about: "■ and 停止 pressed; handled, but the card still says running: after 10 s ■ is back and the page says 没有成功，请重试。",
    files: (now, locale) => [...tasks(now, locale), ...three(now)],
    press: ["stop", "stop-yes"], kill: "lost", delay: 300, wait: 12_000,
  },
  notdone: {
    about: "the switch pressed; refused late as a board that cannot be read refuses it, its lists failing after: the row as it was, main's line under it",
    files: (now, locale) => tasks(now, locale), press: ["switch"], unreadable: true, delay: 300, wait: 2500,
  },
  waiting: { about: "× pressed on an ended command, its command still out: the ring", files: (now, locale) => [...tasks(now, locale), ...three(now)], press: ["remove"] },
  plain: { about: "no command record: one group, no heading", files: (now, locale) => tasks(now, locale) },
  helped: { about: "a helper's running command among cx's, the helper's face before it (with RIG_CX, cx's figure)", files: (now, locale) => [...tasks(now, locale), ...three(now), helped(now)] },
  who: { about: "who runs each task before its name: cx; a helper whose facts were said; a helper no report named (no face)", files: (now, locale) => runners(now, locale) },
};

const FIGURE = process.env["RIG_CX"] ? readFileSync(process.env["RIG_CX"], "utf8") : undefined;
const THEME = JSON.parse(readFileSync(join(HERE, "theme.json"), "utf8")) as { readonly light: Facts; readonly dark: Facts };

/** The board's bridge, before the page's own script: the tab's files, read and listed; each command answered after `delay` ms. */
const bridge = (files: Files, locale: Locale, theme: string, delay: number, scene: Scene): string => `<script>
(() => {
  const files = new Map(${JSON.stringify(files.map(([file, body], n) => [file, { text: body, modified: 1000 + n }]))});
  const heard = { files: [], context: [], focus: [], file: [] };
  let unreadable = false;
  const later = (value) => new Promise((done) => setTimeout(() => done(value), ${String(delay)}));
  const changed = () => { for (const one of heard.files) one(); };
  const end = (job, facts) => {
    for (const [file, one] of files) if (one.text.includes('job: ' + JSON.stringify(job))) {
      files.set(file, { text: one.text.replace(/status: "running"/, Object.entries(facts).map(([k, v]) => k + ": " + JSON.stringify(v)).join("\\n")), modified: one.modified + 1 });
    }
  };
  window.cxBoard = Object.freeze({
    context: Object.freeze({ theme: ${JSON.stringify(theme)}, locale: ${JSON.stringify(locale)}, width: 0, board: "own" }),
    on: (name, listener) => { if (heard[name] !== undefined) heard[name].push(listener); },
    list: async () => { if (unreadable) throw new Error("board_unreadable"); return [...files].map(([file, one]) => ({ file, modified: one.modified, size: one.text.length })); },
    read: async (file) => { const one = files.get(String(file)); if (one === undefined) throw new Error("missing"); return one.text; },
    write: async () => { throw new Error("not this page's"); },
    // As the platform's page proxy does: a command made with no live press is refused there, "no_press", and never reaches the app.
    command: (name, words) => ${JSON.stringify(scene.unreadable === true)} && name === "cron" ? later("").then(() => { unreadable = true; throw new Error("board_unreadable"); }) : navigator.userActivation?.isActive !== true ? Promise.reject(new Error("no_press")) : later("handled").then((answer) => {
      const [verb, arg] = String(words).split(" ");
      if (name === "bg" && verb === "kill" && ${JSON.stringify(scene.kill ?? "write")} === "write") { end(arg, { status: "killed", end: new Date().toISOString() }); changed(); }
      if (name === "cx-background" && verb === "remove") { for (const file of [...files.keys()]) if (file === "command-" + arg + ".md") files.delete(file); changed(); }
      return answer;
    }),
  });
  const presses = ${JSON.stringify(scene.press ?? [])};
  const press = (n) => { if (n >= presses.length) return; const key = document.querySelector('[data-act="' + presses[n] + '"]'); if (key === null) { setTimeout(() => press(n), 30); return; } key.click(); setTimeout(() => press(n + 1), 60); };
  addEventListener("load", () => setTimeout(() => press(0), 60));
})();
</script>`;

/** The page as the board's page proxy hands it: marks, values, bridge and kit before the page. */
export function page(scene: string, locale: Locale, theme: "light" | "dark", delay: number, now = Date.now()): string {
  const one = SCENES[scene] ?? SCENES["both"]!;
  const values = Object.entries(theme === "dark" ? THEME.dark : THEME.light).map(([name, value]) => `${name}: ${String(value)};`).join(" ");
  const head = `<script>document.documentElement.dataset.theme = ${JSON.stringify(theme)}; document.documentElement.dataset.locale = ${JSON.stringify(locale)};</script>`
    + `<style>:root { ${values} }</style>`
    + (FIGURE === undefined ? "" : `<script>${FIGURE}</script>`)
    + bridge(one.files(now, locale), locale, theme, delay, one)
    + `<style>${readFileSync(join(KIT, "kit.css"), "utf8")}</style><script>${readFileSync(join(KIT, "kit.js"), "utf8")}</script>`;
  const html = pageWithParts();
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html);
  return doctype === null ? head + html : doctype[0] + head + html.slice(doctype[0].length);
}

/** The widths a still is drawn at: the board's pane at 1280, two narrow boards, a phone. */
export const WIDTHS = [384, 288, 272, 390] as const;
export const VARIANTS = [["zh", "light"], ["en", "light"], ["zh", "dark"], ["en", "dark"]] as const;

/** One scene at each width and in each language and theme, each page in a frame as tall as the page, as the board holds it. */
function sheet(scene: string, delay: number | undefined): string {
  const answer = delay ?? SCENES[scene]?.delay ?? 600_000;
  const cell = (width: number, lang: string, theme: string) => `<figure><figcaption>${String(width)} · ${lang} · ${theme}</figcaption>`
    + `<iframe src="/page?scene=${scene}&lang=${lang}&theme=${theme}&delay=${String(answer)}" style="width:${String(width)}px"></iframe></figure>`;
  return `<!doctype html><meta charset="utf-8"><title>${scene}</title><style>
  body { margin: 16px; font: 12px/1.4 system-ui, sans-serif; background: #8a8a8a; color: #fff; }
  .row { display: flex; gap: 16px; align-items: flex-start; margin-bottom: 16px; }
  figure { margin: 0; } figcaption { margin-bottom: 4px; }
  iframe { display: block; height: 80px; border: 0; }
</style><h1 style="font-size:14px;margin:0 0 12px">${scene}: ${SCENES[scene]?.about ?? ""}</h1>
${VARIANTS.map(([lang, theme]) => `<div class="row">${WIDTHS.map((width) => cell(width, lang, theme)).join("")}</div>`).join("\n")}
<script>
for (const frame of document.querySelectorAll("iframe")) frame.addEventListener("load", () => {
  const root = frame.contentDocument.documentElement;
  const fit = () => { frame.style.height = Math.ceil(root.getBoundingClientRect().height) + "px"; };
  new ResizeObserver(fit).observe(root);
  fit();
});
</script>`;
}

export function serve(port = 0): Promise<{ readonly server: Server; readonly address: string }> {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://rig.invalid");
    const scene = url.searchParams.get("scene") ?? "both";
    const delay = Math.max(0, Number(url.searchParams.get("delay") ?? 400) || 0);
    const body = url.pathname === "/page"
      ? page(scene, url.searchParams.get("lang") === "en" ? "en" : "zh", url.searchParams.get("theme") === "dark" ? "dark" : "light", delay)
      : sheet(scene, url.searchParams.has("delay") ? Number(url.searchParams.get("delay")) : undefined);
    response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(body);
  });
  return new Promise((done) => server.listen(port, "127.0.0.1", () => done({ server, address: `http://127.0.0.1:${String((server.address() as { port: number }).port)}` })));
}

if (process.argv[1] === import.meta.filename) {
  const { address } = await serve(Number(process.argv[2] ?? 0));
  console.log(`${address}/?scene=<${Object.keys(SCENES).join("|")}>`);
}
