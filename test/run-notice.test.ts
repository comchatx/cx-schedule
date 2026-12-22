import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { conversationKey } from "../extensions/board-cards.js";
import { isRun, RUN_STATE, RUN_TYPE, runNotice } from "../extensions/run-notice.js";
import { scratch } from "./pi.js";

afterEach(() => { vi.unstubAllEnvs(); });

const A = conversationKey("conversation-a");
const B = conversationKey("conversation-b");
const PROMPT = "Check my top listing's price";
const task = (more: Record<string, unknown> = {}) => ({ id: "t-1", sessionId: "conversation-a", prompt: PROMPT, type: "cron", schedule: "30 8 * * 1-5", enabled: true, runCount: 0, runHistory: [], ...more });

function files(tasks: Record<string, unknown[]>) {
  const data = scratch();
  mkdirSync(data, { recursive: true });
  for (const [key, list] of Object.entries(tasks)) writeFileSync(join(data, `tasks-${key}.json`), JSON.stringify(list));
  return data;
}

it("a run's words are a task's prompt of this conversation, whose file shows it handing that prompt to cx now; nothing looser", () => {
  const data = files({ [A]: [task({ lastStatus: "running" }), task({ id: "t-2", prompt: "Weekly report", lastStatus: "success" })], [B]: [task({ id: "b-1", prompt: "Other conversation", lastStatus: "running" })] });
  expect(isRun(data, A, PROMPT)).toBe(true);
  // Not handing its prompt over now; another task's words; words that only contain a prompt; another conversation's task.
  expect(isRun(data, A, "Weekly report")).toBe(false);
  expect(isRun(data, A, `${PROMPT} `)).toBe(false);
  expect(isRun(data, A, "Other conversation")).toBe(false);
  expect(isRun(data, B, PROMPT)).toBe(false);
  expect(isRun(join(data, "nowhere"), A, PROMPT)).toBe(false);
});

/** The extension on a stand-in pi: its handlers by event, and what it sent. */
function stand(data: string) {
  const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
  const sent: unknown[][] = [];
  const said: unknown[][] = [];
  runNotice({ on: (name: string, handler: (event: unknown, ctx: unknown) => unknown) => { handlers.set(name, handler); }, sendMessage: (...args: unknown[]) => { sent.push(args); },
    events: { emit: (...args: unknown[]) => { said.push(args); } } } as never);
  const cwd = scratch();
  mkdirSync(join(cwd, ".pi"));
  writeFileSync(join(cwd, ".pi", "settings.json"), JSON.stringify({ "pi-scheduler": { dataDir: data } }));
  handlers.get("session_start")?.({ type: "session_start" }, { cwd, isProjectTrusted: () => true, sessionManager: { getSessionId: () => "conversation-a" } });
  const input = (source: string, text: string) => handlers.get("input")?.({ type: "input", source, text }, { isIdle: () => true });
  return { handlers, sent, said, input };
}

it("takes the scheduler's run and sends it again as the package's notice, which starts a turn", () => {
  vi.stubEnv("HOME", scratch());
  const pi = stand(files({ [A]: [task({ lastStatus: "running" })] }));
  expect(pi.input("extension", PROMPT)).toEqual({ action: "handled" });
  expect(pi.sent).toEqual([[{ customType: RUN_TYPE, content: PROMPT, display: true }, { triggerTurn: true, deliverAs: "followUp" }]]);
  expect(pi.said).toEqual([[RUN_STATE, { version: 1, key: "t-1", state: "running", at: expect.any(Number) }]]);
});

it("leaves the seller's own words theirs, the same words typed or sent by the app, and any other extension's message", () => {
  vi.stubEnv("HOME", scratch());
  const pi = stand(files({ [A]: [task({ lastStatus: "running" })] }));
  expect(pi.input("interactive", PROMPT)).toEqual({ action: "continue" });
  expect(pi.input("rpc", PROMPT)).toEqual({ action: "continue" });
  expect(pi.input("extension", "something else")).toEqual({ action: "continue" });
  expect(pi.sent).toEqual([]);
});

it("a run that never came to cx's turn is said stopped where the seller stopped the turn before it, and failed where nothing did", () => {
  vi.stubEnv("HOME", scratch());
  const pi = stand(files({ [A]: [task({ lastStatus: "running" })] }));
  const states = () => pi.said.map(([, one]) => (one as { state: string }).state);
  pi.input("extension", PROMPT);
  pi.handlers.get("message_end")?.({ message: { role: "assistant", stopReason: "aborted" } }, {});
  pi.handlers.get("agent_settled")?.({}, {});
  expect(states()).toEqual(["running", "stopped"]);
  // The next one pi could not start, having no model to call: the stop before it was another turn's.
  pi.input("extension", PROMPT);
  pi.handlers.get("agent_settled")?.({}, {});
  expect(states()).toEqual(["running", "stopped", "running", "failed"]);
});

it("does nothing in a helper's process", () => {
  vi.stubEnv("PI_SUBAGENT_CHILD", "1");
  const on = vi.fn();
  runNotice({ on } as never);
  expect(on).not.toHaveBeenCalled();
});
