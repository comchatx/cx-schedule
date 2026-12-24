import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/** What cx is told where it has made a task, of any kind: when the task runs and when it does not. */
export const RUNS = "A task runs only while cx's computer is on, a `cron` task too. If the computer is off at its time, that run is gone and is not made up. The computer switches itself off after the idle time set at Switch off when idle (自动关机) on the card of cx's computer, and a task waiting for its time does not keep it on; with Never (永不) it stays on and is billed all the while.";
/** What an interval has besides. */
export const INTERVAL = "An enabled `interval` starts its count anew whenever its scheduler loads the task, including when that session reloads plugins or starts again after the computer restarts.";

/** The scheduler's own answer names the next run and not what it hangs on. Said after it, in the answer that makes a task or gives one its kind. */
export default function (pi: ExtensionAPI): void {
  pi.on("tool_result", ({ toolName, input, isError, content, structuredContent }) => {
    if (isError || !(toolName === "scheduler_create" || (toolName === "scheduler_update" && input["type"] !== undefined))) return undefined;
    const text = input["type"] === "interval" ? `${RUNS} ${INTERVAL}` : RUNS;
    return { content: [...content, { type: "text" as const, text }], ...(structuredContent === undefined ? {} : { structuredContent }) };
  });
}
