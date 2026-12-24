import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/** What cx is told where a task stands as an interval: when its count begins anew, and what keeps its times. */
export const INTERVAL = "An `interval` counts from when the scheduler loads it: the count begins anew each time the plugins are loaded and each time cx's computer starts. A `cron` time keeps through both; every 30 minutes is `*/30 * * * *`.";

/** The scheduler's own answer names the next run alone, which moves at the next load. Said after it, once, in the answer that makes a task an interval. */
export default function (pi: ExtensionAPI): void {
  pi.on("tool_result", ({ toolName, input, isError, content, structuredContent }) => {
    if (isError || !["scheduler_create", "scheduler_update"].includes(toolName) || input["type"] !== "interval") return undefined;
    return { content: [...content, { type: "text" as const, text: INTERVAL }], ...(structuredContent === undefined ? {} : { structuredContent }) };
  });
}
