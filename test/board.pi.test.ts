import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import taskScheduler from "@amaster.ai/pi-task-scheduler";
import { fauxAssistantMessage, fauxProvider, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import { createAgentSession, DefaultResourceLoader, type ExtensionAPI, ModelRuntime, SessionManager, SettingsManager } from "@earendil-works/pi-coding-agent";
import { afterEach, expect, it, vi } from "vitest";
import { boardCards, TAB } from "../extensions/board-cards.js";
import { scratch } from "./pi.js";

// pi itself, in-process, on a scripted model, with the scheduler the box installs and this package's extension: no vendor is called.
afterEach(() => { vi.unstubAllEnvs(); });

async function until<T>(read: () => T | undefined, what: string): Promise<T> {
  for (let n = 0; n < 200; n++) {
    const found = read();
    if (found !== undefined) return found;
    await new Promise((done) => setTimeout(done, 25));
  }
  throw new Error(`never: ${what}`);
}

async function box() {
  const home = scratch();
  const agentDir = join(home, ".pi", "agent");
  const cwd = join(home, "tenant");
  const data = join(cwd, ".pi", "pi-scheduler");
  const person = join(cwd, "board", "seller");
  mkdirSync(agentDir, { recursive: true });
  mkdirSync(person, { recursive: true });
  // Where the box points the scheduler, read alike by the scheduler and by this package.
  writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ "pi-scheduler": { dataDir: data } }));
  vi.stubEnv("HOME", home);
  vi.stubEnv("PI_CODING_AGENT_DIR", agentDir);
  vi.stubEnv("PI_AGENT_HOME", agentDir);
  vi.stubEnv("CX_PERSON_FACTS", `Their board directory is ${person}/.`);
  const faux = fauxProvider();
  const resourceLoader = new DefaultResourceLoader({ cwd, agentDir, noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true,
    extensionFactories: [(pi: ExtensionAPI) => taskScheduler(pi), (pi: ExtensionAPI) => boardCards(pi)] } as never);
  await resourceLoader.reload();
  const modelRuntime = await ModelRuntime.create({ authPath: join(agentDir, "auth.json"), modelsPath: join(agentDir, "models.json") });
  modelRuntime.registerNativeProvider(faux.provider);
  await modelRuntime.setRuntimeApiKey(faux.getModel().provider, "stand-in");
  const { session } = await createAgentSession({ cwd, agentDir, model: faux.getModel(), modelRuntime, resourceLoader, sessionManager: SessionManager.inMemory(cwd),
    settingsManager: SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: false } }) } as never);
  const notices: string[] = [];
  const quiet = ["select", "confirm", "input", "onTerminalInput", "setStatus", "setWorkingMessage", "setWorkingVisible", "setWorkingIndicator", "setHiddenThinkingLabel",
    "setWidget", "setFooter", "setHeader", "setTitle", "pasteToEditor", "setEditorText", "getEditorText", "editor", "addAutocompleteProvider", "setEditorComponent",
    "getEditorComponent", "getAllThemes", "getTheme", "setTheme", "getToolsExpanded", "setToolsExpanded"];
  const ui = { ...Object.fromEntries(quiet.map((name) => [name, () => undefined])), notify: (words: string) => { notices.push(words); } };
  await session.bindExtensions({ uiContext: ui } as never);
  const tab = join(person, TAB);
  const cards = (): Record<string, string> => { try { return Object.fromEntries(readdirSync(tab).filter((one) => one.endsWith(".md")).map((one) => [one, readFileSync(join(tab, one), "utf8")])); } catch { return {}; } };
  const close = async (): Promise<void> => { await session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" } as never); session.dispose(); };
  return { session, faux, cards, tab, notices, close };
}

const pressed = (card: string, what: string): string => card.replace(/\n---\n$/, `\npress: ${JSON.stringify(what)}\n---\n`);
const users = (session: { messages: readonly { role: string; content?: unknown }[] }): string[] =>
  session.messages.filter((one) => one.role === "user").map((one) => (typeof one.content === "string" ? one.content : (one.content as { text?: string }[]).map((part) => part.text ?? "").join("")));

it("a task cx makes in the conversation shows as its card, and the page's presses go through the scheduler's own commands", async () => {
  const pi = await box();
  try {
    pi.faux.setResponses([
      fauxAssistantMessage([fauxToolCall("scheduler_create", { name: "Price check", prompt: "Check my top listing's price", type: "cron", schedule: "30 8 * * 1-5" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("Set.")]),
    ]);
    await pi.session.prompt("check my price every weekday at 8:30");
    const [file, card] = await until(() => Object.entries(pi.cards())[0], "the task's card");
    expect(card).toMatch(/^---\nkind: "task"\ntype: "schedule"\nid: "[0-9a-f-]{36}"\nconversation: "[0-9a-f]{64}"\nheld: true\nname: "Price check"\nschedule: \{"type":"cron","expr":"30 8 \* \* 1-5"\}\nenabled: true\nnext: "[^"]+"\n---\n$/);

    // Off, by the switch.
    writeFileSync(join(pi.tab, file), pressed(card, "off"));
    const off = await until(() => (pi.cards()[file]?.includes("enabled: false") ? pi.cards()[file] : undefined), "the task off");
    expect(off).not.toContain("press:");
    expect(off).not.toContain("next:");

    // On again.
    writeFileSync(join(pi.tab, file), pressed(off, "on"));
    const on = await until(() => (pi.cards()[file]?.includes("enabled: true") ? pi.cards()[file] : undefined), "the task on");
    expect(on).toContain("next:");

    // Run now: the scheduler hands its prompt to cx, which answers; the card shows the run done.
    pi.faux.setResponses([fauxAssistantMessage([fauxText("$19.99, unchanged.")])]);
    writeFileSync(join(pi.tab, file), pressed(on, "run"));
    const ran = await until(() => (pi.cards()[file]?.includes('"status":"success"') ? pi.cards()[file] : undefined), "the run done");
    expect(ran).not.toContain("press:");
    await until(() => (users(pi.session).includes("Check my top listing's price") ? true : undefined), "the run's prompt in the conversation");

    // No press left a message of its own: the commands ran as commands. What the seller saw is the scheduler's notice.
    expect(users(pi.session).filter((one) => one.startsWith("/cron"))).toEqual([]);
    expect(pi.notices).toEqual(["Disabled: Price check", "Enabled: Price check", "Triggered: Price check"]);
  } finally {
    await pi.close();
  }
}, 30_000);
