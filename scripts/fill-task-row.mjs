// Takes `page/task-row.js` in whole into a page's region marked `task-row.js`: a board page is one file, so the row's one copy is
// written into each page that draws it. `node scripts/fill-task-row.mjs [page ...] [--from <task-row.js>]`; with no page, the
// package's own, which takes `page/command-row.js` at its region the same way. cx Helpers runs this same script on its page, from the
// copy cx-schedule ships.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const START = "/* task-row.js: from here to its end mark, written by scripts/fill-task-row.mjs */";
export const END = "/* task-row.js: end */";

/** The page with the region between two marks holding `row`; it throws where the page has no such region. */
export function filled(page, row, start = START, end = END) {
  const from = page.indexOf(start), to = page.indexOf(end);
  if (from < 0 || to < from) throw new Error(`no region ${end}`);
  return `${page.slice(0, from + start.length)}\n${row.trimEnd()}\n${page.slice(to)}`;
}

/** What a page's region holds now. */
export function region(page) {
  const from = page.indexOf(START), to = page.indexOf(END);
  if (from < 0 || to < from) return undefined;
  return page.slice(from + START.length, to).replace(/^\n/, "").replace(/\n$/, "");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const at = args.indexOf("--from");
  const source = at < 0 ? join(ROOT, "page", "task-row.js") : args.splice(at, 2)[1];
  const row = readFileSync(source, "utf8");
  for (const page of args) writeFileSync(page, filled(readFileSync(page, "utf8"), row));
  if (args.length === 0) {
    const own = join(ROOT, "page", "tasks.html"), commands = readFileSync(join(ROOT, "page", "command-row.js"), "utf8");
    writeFileSync(own, filled(filled(readFileSync(own, "utf8"), row), commands, START.replace("task-row.js", "command-row.js"), END.replace("task-row.js", "command-row.js")));
  }
}
