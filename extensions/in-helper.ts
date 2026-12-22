import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { CHILD } from "./board-cards.js";

/** The folder of a helper's run, which the package that runs helpers hands the helper's pi: its `status.json` names the helper. */
export const RUN_ENV = "CX_HELPER_RUN";

/** The helper's name as a task's first line takes it (`helper: <name>`); none where its run does not say one. */
function nameOf(): string | undefined {
  try {
    const { agent } = JSON.parse(readFileSync(join(process.env[RUN_ENV] ?? "", "status.json"), "utf8")) as { agent?: unknown };
    return typeof agent === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(agent) ? agent : undefined;
  } catch {
    return undefined;
  }
}

/** What a helper is told of its own scheduler: nothing was done, why, and how the task comes to stand. */
export function refusal(tool: string, name: string | undefined): string {
  if (tool !== "scheduler_create") return "Not done: scheduled tasks are held in cx's conversation, not here. Only cx can list, change, run or delete them; what you ask of cx goes in your answer.";
  const first = name === undefined ? "" : ` For the task to run as you, its prompt's first line is \`helper: ${name}\`.`;
  return `Not made: a task made here would never run, because its timer ends with your work. cx can make it with its own scheduler_create once your answer reaches it: the answer carries the task's name, type, schedule and prompt.${first}`;
}

/**
 * In a helper's own pi the scheduler's tools answer that they worked, on a session that ends with the helper's work, so nothing they make
 * ever runs. Each is refused there with what is so. The task cannot be handed to cx's pi from here: the scheduler reads its file once, at
 * its start, and makes a task only through its own tool, which pi lets no other package call outside a turn.
 */
export default function (pi: ExtensionAPI): void {
  if (process.env[CHILD] !== "1") return;
  pi.on("tool_call", (event) => (event.toolName.startsWith("scheduler_") ? { block: true, reason: refusal(event.toolName, nameOf()) } : undefined));
}
