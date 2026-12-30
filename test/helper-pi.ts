import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CHILD } from "../extensions/board-cards.js";
import { RUN_ENV } from "../extensions/scheduler.js";
import { scratch } from "./pi.js";

const SCHEDULER = resolve(fileURLToPath(new URL("../extensions/scheduler.ts", import.meta.url)));
const CLI = join(dirname(fileURLToPath(import.meta.resolve("@earendil-works/pi-coding-agent"))), "cli.js");
type Given = { readonly functionResponse?: { readonly response: unknown } };

/**
 * A helper's own pi, a process of its own started with this one's environment as a helper's is, on a stand-in model on this machine that
 * makes the given calls one after another and then ends. What each call answered, once the process has ended.
 */
export async function helperPi(agent: string, calls: () => readonly (readonly [string, Record<string, unknown>])[]): Promise<readonly string[]> {
  const home = scratch(), run = join(home, "run"), agentDir = join(home, "agent"), script = calls();
  for (const dir of [run, agentDir]) mkdirSync(dir);
  writeFileSync(join(run, "status.json"), JSON.stringify({ agent }));
  let answers: readonly string[] = [];
  const model = createServer((request, response) => {
    let body = "";
    request.on("data", (piece) => { body += piece; }).on("end", () => {
      answers = (JSON.parse(body) as { contents: { parts?: Given[] }[] }).contents.flatMap((one) => (one.parts ?? []).flatMap((part) => (part.functionResponse === undefined ? [] : [JSON.stringify(part.functionResponse.response)])));
      const next = script[answers.length];
      const part = next === undefined ? { text: "Done." } : { functionCall: { name: next[0], args: next[1] } };
      response.writeHead(200, { "content-type": "text/event-stream" }).end(`data: ${JSON.stringify({ candidates: [{ content: { role: "model", parts: [part] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 } })}\n\n`);
    });
  });
  await new Promise<void>((done) => { model.listen(0, "127.0.0.1", done); });
  writeFileSync(join(agentDir, "models.json"), JSON.stringify({ providers: { stand: { baseUrl: `http://127.0.0.1:${(model.address() as AddressInfo).port}/v1beta`, api: "google-generative-ai", apiKey: "stand-in", models: [{ id: "in" }] } } }));
  writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ retry: { enabled: false } }));
  try {
    const child = spawn(process.execPath, [CLI, "-p", "--no-session", "--provider", "stand", "--model", "in", "-e", SCHEDULER, "go"], { cwd: home, stdio: ["ignore", "ignore", "pipe"],
      env: { ...process.env, HOME: home, PI_CODING_AGENT_DIR: agentDir, PI_AGENT_HOME: agentDir, PI_OFFLINE: "1", [CHILD]: "1", [RUN_ENV]: run } });
    let said = "";
    child.stderr.on("data", (piece) => { said += piece; });
    const code = await new Promise((done) => { child.on("close", done); });
    if (code !== 0 || answers.length !== script.length) throw new Error(`the helper's pi ended with ${code} after ${answers.length} answers: ${said}`);
    return answers;
  } finally {
    model.closeAllConnections();
    model.close();
  }
}
