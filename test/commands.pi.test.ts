import { existsSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { box } from "./box.js";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
/** The package whose command rows this page draws, as npm installs it beside this one. */
const BACKGROUND = join(ROOT, "node_modules", "@comchatx", "cx-background");

/** A command as the board hands one to pi, and how pi took it. */
async function call(pi: Awaited<ReturnType<typeof box>>, line: string): Promise<string | undefined> {
  let disposition: string | undefined;
  await pi.session.prompt(line, { streamingBehavior: "steer", source: "rpc", preflightResult: (one: string) => { disposition = one; } } as never);
  return disposition;
}

it("with cx-background installed beside it, each package's command answers to its own name, as the page calls it", async () => {
  const pi = await box([], (one) => one, false, [ROOT, BACKGROUND]);
  try {
    // The names pi lists for a caller (RPC `get_commands`), which the board matches a page's command against.
    const names = pi.session.extensionRunner.getRegisteredCommands().map((one) => one.invocationName);
    expect(names.filter((one) => one.startsWith("cx-background"))).toEqual(["cx-background"]);
    expect(names).toContain("cx-schedule");

    expect(await call(pi, "/cx-schedule sync")).toBe("handled");
    expect(pi.errors).toEqual([]);

    // An ended row's ×: cx-background's own remove, by the row's key.
    const card = join(pi.tab, "command-4242-bg1-1765500000000.md");
    writeFileSync(card, '---\nkind: "command"\nlog: "/tmp/bg1.log"\npid: 4242\njob: "bg1"\ncommand: "sleep 300"\nstart: "2025-12-12T00:40:00.000Z"\nstatus: "exited"\nexit: 0\nend: "2025-12-12T00:45:00.000Z"\n---\n');
    expect(await call(pi, "/cx-background remove 4242-bg1-1765500000000")).toBe("handled");
    expect(pi.errors).toEqual([]);
    expect(existsSync(card)).toBe(false);
  } finally {
    await pi.close();
  }
}, 30_000);
