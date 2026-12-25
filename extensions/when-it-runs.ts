import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/** What cx is told of its tasks, of any kind: when they run and when they do not. */
export const RUNS = "A task runs only while cx's computer is on, a `cron` task too. If the computer is off at its time, that run is gone and is not made up. The computer switches itself off after the idle time set at Switch off when idle (自动关机) on the card of cx's computer, and a task waiting for its time does not keep it on; with Never (永不) it stays on and is billed all the while.";
/** What an interval has besides. */
export const INTERVAL = "An enabled `interval` starts its count anew whenever its scheduler loads the task, including when that session reloads plugins or starts again after the computer restarts.";

/**
 * The scheduler's own answer names the next run and not what it hangs on. Said after it, once: in the answer that makes a task or gives one
 * its kind, and in the list of the tasks, which cx reads when a seller asks why one did not run.
 */
export default function (pi: ExtensionAPI): void {
  pi.on("tool_result", ({ toolName, input, isError, content, details, structuredContent }) => {
    if (isError) return undefined;
    const kinds = toolName === "scheduler_list" ? ((details as { tasks?: { type?: unknown }[] } | undefined)?.tasks ?? []).map((one) => one.type)
      : toolName === "scheduler_create" || (toolName === "scheduler_update" && input["type"] !== undefined) ? [input["type"]] : [];
    if (kinds.length === 0) return undefined;
    const text = kinds.includes("interval") ? `${RUNS} ${INTERVAL}` : RUNS;
    return { content: [...content, { type: "text" as const, text }], ...(structuredContent === undefined ? {} : { structuredContent }) };
  });
}
