import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import taskScheduler from "@amaster.ai/pi-task-scheduler";
import { fauxProvider } from "@earendil-works/pi-ai";
import { createAgentSession, DefaultResourceLoader, type ExtensionAPI, ModelRuntime, SessionManager, SettingsManager } from "@earendil-works/pi-coding-agent";
import { afterEach, vi } from "vitest";
import { TAB } from "../extensions/board-cards.js";
import { scratch } from "./pi.js";

// pi itself, in-process, on a scripted model, with the scheduler the box installs and this package's extensions: no vendor is called.
afterEach(() => { vi.unstubAllEnvs(); });

export async function until<T>(read: () => T | undefined, what: string): Promise<T> {
  for (let n = 0; n < 200; n++) {
    const found = read();
    if (found !== undefined) return found;
    await new Promise((done) => setTimeout(done, 25));
  }
  throw new Error(`never: ${what}`);
}

/** pi with the scheduler and the given extensions; `wrap` stands between the scheduler and pi, as a fixture needs. */
export async function box(extensions: readonly ((pi: ExtensionAPI) => void)[], wrap: (pi: ExtensionAPI) => ExtensionAPI = (pi) => pi) {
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
    extensionFactories: [(pi: ExtensionAPI) => taskScheduler(wrap(pi)), ...extensions] } as never);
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
  return { session, faux, cards, tab, data, notices, close };
}

export const pressed = (card: string, what: string): string => card.replace(/\n---\n$/, `\npress: ${JSON.stringify(what)}\n---\n`);
export const users = (session: { messages: readonly { role: string; content?: unknown }[] }): string[] =>
  session.messages.filter((one) => one.role === "user").map((one) => (typeof one.content === "string" ? one.content : (one.content as { text?: string }[]).map((part) => part.text ?? "").join("")));
