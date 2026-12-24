import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { loadPackage, scratch } from "./pi.js";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const SCHEDULER = "@amaster.ai/pi-task-scheduler";
const manifest = (): Record<string, any> => JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));

it("the pinned pi loads the one skill named for the package, its four extensions, the board's cards, the scheduled run's notice, what a helper's scheduler says and what an interval's answer says, and its templates", async () => {
  const { loader, extensions, errors } = await loadPackage(ROOT);
  expect(errors).toEqual([]);
  expect(extensions.map((one) => one.path)).toEqual([join(ROOT, "extensions", "board-cards.ts"), join(ROOT, "extensions", "run-notice.ts"), join(ROOT, "extensions", "in-helper.ts"), join(ROOT, "extensions", "interval-says.ts")]);
  const skills = loader.getSkills();
  expect(skills.diagnostics).toEqual([]);
  expect(skills.skills.map((skill) => [skill.name, skill.filePath])).toEqual([["cx-schedule", join(ROOT, "skills", "cx-schedule", "SKILL.md")]]);
  // Try it puts a template's description in the box, in Chinese from the `comchatx` field: it is the template's own sentence, which `/<name>` sends.
  const { prompts, diagnostics: unread } = loader.getPrompts();
  expect(unread).toEqual([]);
  expect(prompts.map((prompt) => prompt.name).sort()).toEqual(Object.keys(manifest().comchatx.prompts).sort());
  for (const prompt of prompts) {
    expect(prompt.content.trim(), prompt.name).toBe(`${prompt.description} $@`);
    expect(manifest().comchatx.prompts[prompt.name]?.zh, prompt.name).toMatch(/[一-鿿]/);
  }
});

it("is @comchatx/cx-schedule, and its skill says how it installs, that it needs the scheduler, and how cx tells the scheduler is not installed", async () => {
  expect([manifest()["name"], manifest()["repository"]["url"]]).toEqual(["@comchatx/cx-schedule", "git+https://github.com/comchatx/cx-schedule.git"]);
  const { loader } = await loadPackage(ROOT);
  const [skill] = loader.getSkills().skills;
  expect(skill!.description).toContain("`pi install -l npm:@comchatx/cx-schedule` run in /tenant (without -l it is gone at cx's computer's next start)");
  expect(skill!.description).toContain("cx-schedule needs `@amaster.ai/pi-task-scheduler`: where no `scheduler_*` tool is there, the scheduler is not installed, and the seller installs it in Plugins");
  const body = readFileSync(join(ROOT, "skills", "cx-schedule", "SKILL.md"), "utf8");
  // What the signed README says of a time that falls while the computer is off.
  expect(body).toContain("A task whose time falls while cx's computer sleeps does not run, and does not wake it");
  expect(body).toContain("`/tenant/.pi/pi-scheduler/`");
  // What the scheduler (0.1.45, `markScheduleError`) does with a once-task whose time passed while the box slept.
  expect(body).toContain("a `once` task whose time passed is turned off and marked `error`, \"is in the past\".");
});

it("names the scheduler and the board as required for the Plugins page, the board with why in both languages, and no plugin that runs helpers, and carries no copy of it, needing only its settings reader, pinned to the scheduler's", () => {
  // It names no plugin that runs helpers: a task's helper is taken on its own event, `cx-schedule:due:v1`.
  expect(manifest()["comchatx"]["builds"]).toEqual([SCHEDULER, { on: "@comchatx/cx-board", need: "required", why: { en: "Shows your background tasks beside the chat.", zh: "用于在对话旁显示后台任务。" } }]);
  const scheduler = JSON.parse(readFileSync(join(ROOT, "node_modules", SCHEDULER, "package.json"), "utf8")) as { version: string; dependencies: Record<string, string> };
  expect(manifest()["devDependencies"][SCHEDULER]).toBe(scheduler.version);
  expect(manifest()["dependencies"]).toEqual({ "@amaster.ai/pi-shared": scheduler.dependencies["@amaster.ai/pi-shared"] });
  expect(manifest()["bundleDependencies"]).toBeUndefined();
  expect(manifest()["pi"]).toEqual({ extensions: ["./extensions/board-cards.ts", "./extensions/run-notice.ts", "./extensions/in-helper.ts", "./extensions/interval-says.ts"], skills: ["./skills"], prompts: ["./prompts"] });
  expect(JSON.stringify(manifest())).not.toContain("pi-cron");
  const out = scratch();
  const answer = JSON.parse(execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts", "--pack-destination", out], { cwd: ROOT, encoding: "utf8" })) as { files: { path: string }[] }[] | Record<string, { files: { path: string }[] }>;
  const [packed] = Array.isArray(answer) ? answer : Object.values(answer);
  expect(packed!.files.map((file) => file.path).sort()).toEqual(["LICENSE", "README.md", "README.zh-CN.md", "extensions/board-cards.ts", "extensions/in-helper.ts", "extensions/interval-says.ts", "extensions/run-notice.ts", "extensions/take-in.ts", "package.json", "page/command-row.js", "page/task-row.js", "page/tasks.html", "scripts/fill-task-row.mjs", ...readdirSync(join(ROOT, "prompts")).map((file) => `prompts/${file}`), "skills/cx-schedule/SKILL.md"].sort());
}, 60_000);

it("declares its page for the board's tab background-tasks, 后台任务 / Background tasks, the tab the extension writes its cards in, and the commands its page calls", () => {
  expect(manifest()["comchatx"]["board"]).toEqual({ tab: "background-tasks", page: "page/tasks.html", name: { zh: "后台任务", en: "Background tasks" }, commands: ["cron", "bg", "cx-background", "cx-schedule"] });
  // The address part of the tab, read from the manifest: lowercase letters, digits and hyphens alone, in no interface language.
  expect(manifest()["comchatx"]["board"]["tab"]).toMatch(/^[a-z0-9-]+$/);
  expect(readFileSync(join(ROOT, "extensions", "board-cards.ts"), "utf8")).toContain('export const TAB = "background-tasks";');
});

it("the comchatx field carries no description, which the Plugins page never draws: the card's Chinese line is about", () => {
  const field = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { comchatx: Record<string, unknown> }).comchatx;
  expect(field["description"]).toBeUndefined();
  expect(field["about"]).toMatch(/[一-鿿]/);
});

it("the card's name is comchatx.name, the one signed on 2026-11-11", () => {
  const field = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { comchatx: { name?: unknown; nameZh?: unknown } }).comchatx;
  expect(field.name).toBe("Scheduled Tasks");
  expect(field.nameZh).toBe("定时任务");
});

it("heads a scheduled run's notice 定时任务, the signed group name, by the type the extension sends it under", () => {
  expect(manifest()["comchatx"]["notices"]).toEqual({ "cx-schedule.run": { zh: "定时任务", en: "Scheduled tasks" } });
  expect(readFileSync(join(ROOT, "extensions", "run-notice.ts"), "utf8")).toContain('export const RUN_TYPE = "cx-schedule.run";');
});

it("hands out its two kinds of row as parts, each the element its script defines, its name the package's own and a dash; the tasks' script, which the commands' reads from, is first", () => {
  expect(manifest()["comchatx"]["parts"]).toEqual({ "cx-schedule-tasks": "page/task-row.js", "cx-schedule-commands": "page/command-row.js" });
  expect(Object.keys(manifest()["comchatx"]["parts"])).toEqual(["cx-schedule-tasks", "cx-schedule-commands"]);
  expect(readFileSync(join(ROOT, "page", "command-row.js"), "utf8")).toContain('window.customElements.define("cx-schedule-commands"');
  expect(readFileSync(join(ROOT, "page", "task-row.js"), "utf8")).toContain('window.customElements.define("cx-schedule-tasks"');
});

it("the 后台任务 page's rows are page/task-row.js, the one copy cx Helpers' card draws too, and page/command-row.js, each taken in whole at its marked region", () => {
  const page = readFileSync(join(ROOT, "page", "tasks.html"), "utf8");
  for (const file of ["task-row.js", "command-row.js"]) {
    const start = `/* ${file}: from here to its end mark, written by scripts/fill-task-row.mjs */\n`, end = `\n/* ${file}: end */`;
    expect(page.slice(page.indexOf(start) + start.length, page.indexOf(end)), file).toBe(readFileSync(join(ROOT, "page", file), "utf8").trimEnd());
  }
  expect(readFileSync(join(ROOT, "scripts", "fill-task-row.mjs"), "utf8")).toContain('"/* task-row.js: from here to its end mark, written by scripts/fill-task-row.mjs */"');
});
