import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/** What cx is told where a task stands as an interval: when its count begins anew, and what keeps its times. */
export const INTERVAL = "An enabled `interval` starts its count anew whenever its scheduler loads the task, including when that session reloads plugins or starts again after the computer restarts. A `cron` keeps its clock times; `*/30 * * * *` is at :00 and :30 each hour.";

/** The scheduler's own answer names the next run alone, which moves at the next load. Said after it, once, in the answer that makes a task an interval. */
export default function (pi: ExtensionAPI): void {
  pi.on("tool_result", ({ toolName, input, isError, content, structuredContent }) => {
    if (isError || !["scheduler_create", "scheduler_update"].includes(toolName) || input["type"] !== "interval") return undefined;
    return { content: [...content, { type: "text" as const, text: INTERVAL }], ...(structuredContent === undefined ? {} : { structuredContent }) };
  });
}
