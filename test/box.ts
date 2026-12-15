import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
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

/**
 * pi with the scheduler and the given extensions; `wrap` stands between the scheduler and pi, as a fixture needs. `packages` are package
 * directories pi loads as it loads an installed package, each by its own `pi.extensions`; `before` writes to the scheduler's folder before pi
 * starts.
 */
export async function box(extensions: readonly ((pi: ExtensionAPI) => void)[], wrap: (pi: ExtensionAPI) => ExtensionAPI = (pi) => pi, member = false, packages: readonly string[] = [], before?: (data: string, sessionId: string) => void) {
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
  const org = join(cwd, "board", "org-1");
  vi.stubEnv("CX_PERSON_FACTS", `Their board directory is ${person}/.${member ? `\nThey are a member of an organization, whose board every member sees and changes alike; its directory is ${org}/.` : ""}`);
  const faux = fauxProvider();
  const resourceLoader = new DefaultResourceLoader({ cwd, agentDir, noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true,
    additionalExtensionPaths: [...packages], extensionFactories: [(pi: ExtensionAPI) => taskScheduler(wrap(pi)), ...extensions] } as never);
  await resourceLoader.reload();
  const modelRuntime = await ModelRuntime.create({ authPath: join(agentDir, "auth.json"), modelsPath: join(agentDir, "models.json") });
  modelRuntime.registerNativeProvider(faux.provider);
  await modelRuntime.setRuntimeApiKey(faux.getModel().provider, "stand-in");
  const { session } = await createAgentSession({ cwd, agentDir, model: faux.getModel(), modelRuntime, resourceLoader, sessionManager: SessionManager.inMemory(cwd),
    settingsManager: SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: false } }) } as never);
  const notices: string[] = [];
  const errors: string[] = [];
  const quiet = ["select", "confirm", "input", "onTerminalInput", "setStatus", "setWorkingMessage", "setWorkingVisible", "setWorkingIndicator", "setHiddenThinkingLabel",
    "setWidget", "setFooter", "setHeader", "setTitle", "pasteToEditor", "setEditorText", "getEditorText", "editor", "addAutocompleteProvider", "setEditorComponent",
    "getEditorComponent", "getAllThemes", "getTheme", "setTheme", "getToolsExpanded", "setToolsExpanded"];
  const ui = { ...Object.fromEntries(quiet.map((name) => [name, () => undefined])), notify: (words: string, kind?: string) => { notices.push(words); if (kind === "error") errors.push(words); } };
  // What the tree holds before pi starts, as a computer's earlier life left it.
  if (before !== undefined) { mkdirSync(data, { recursive: true }); before(data, session.sessionManager.getSessionId()); }
  await session.bindExtensions({ uiContext: ui } as never);
  const tab = join(person, TAB);
  const cards = (): Record<string, string> => { try { return Object.fromEntries(readdirSync(tab).filter((one) => one.endsWith(".md")).map((one) => [one, readFileSync(join(tab, one), "utf8")])); } catch { return {}; } };
  // The scheduler saves some of its records without waiting, a task's next time among them: a test ends once its writes have, so its
  // folder is let go only when the task files have stood unchanged for a while.
  const written = (): string => { try { return readdirSync(data).sort().map((one) => `${one}:${statSync(join(data, one)).mtimeMs}`).join(); } catch { return ""; } };
  const settled = async (): Promise<void> => {
    for (let last = written(), still = 0; still < 8; ) {
      await new Promise((done) => setTimeout(done, 25));
      const now = written();
      still = now === last ? still + 1 : 0;
      last = now;
    }
  };
  const close = async (): Promise<void> => { await settled(); await session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" } as never); session.dispose(); await settled(); };
  const orgTab = join(org, TAB);
  const orgCards = (): Record<string, string> => { try { return Object.fromEntries(readdirSync(orgTab).filter((one) => one.endsWith(".md")).map((one) => [one, readFileSync(join(orgTab, one), "utf8")])); } catch { return {}; } };
  return { session, faux, cards, orgCards, orgTab, tab, data, notices, errors, close };
}

export const users = (session: { messages: readonly { role: string; content?: unknown }[] }): string[] =>
  session.messages.filter((one) => one.role === "user").map((one) => (typeof one.content === "string" ? one.content : (one.content as { text?: string }[]).map((part) => part.text ?? "").join("")));
