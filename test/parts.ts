import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (file: string): string => readFileSync(join(import.meta.dirname, "..", "page", file), "utf8");

export const PAGE = read("tasks.html");
/** This package's parts, in the manifest's order. */
export const PARTS: readonly string[] = [read("task-row.js"), read("command-row.js")];

/** The 后台任务 page as the board hands it out: the parts in its head, each a script of its own, before the page's. */
export const pageWithParts = (): string => PAGE.replace("<head>", () => `<head>${PARTS.map((part) => `<script>${part}</script>`).join("")}`);
