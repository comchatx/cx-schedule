import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { chrome, chromeAt } from "./chrome.js";
import { pageWithParts } from "./parts.js";

const at = chromeAt();
const ROOT = join(import.meta.dirname, "..");
const THEME = JSON.parse(readFileSync(join(ROOT, "test", "rig", "theme.json"), "utf8")) as Record<"light" | "dark", Record<string, string>>;
/** The helpers' faces as cx-subagents gives them: 108 ordered pairs of eleven colours, forest with sand left out (`page/helpers.html` 0.15.0). */
const RING = ["lake", "rust", "sand", "lilac", "cobalt", "olive", "mauve", "forest", "jade", "plum", "rose"];
const PAIRS: [string, string][] = [];
for (let round = 0; round < RING.length - 1; round++) for (let n = 0; n < RING.length; n++) {
  const pair: [string, string] = [RING[n]!, RING[(n + 1 + round) % RING.length]!];
  if (!(pair.includes("forest") && pair.includes("sand"))) PAIRS.push(pair);
}
const token = (name: string): string => (name === "forest" || name === "sand" ? `var(--cx-${name})` : `var(--helper-${name})`);

/** The board's figure stood in for: its parts painted with cx's four colours, as the platform's `cx.js` paints its figure. */
const figure = `<script>
window.CxCharacter = {
  MARK_W: 126, BODY_BOX: { x: 0, y: 0, w: 113, h: 77 },
  mount(place) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.innerHTML = ["--cx-forest", "--cx-forest-shade", "--cx-sand", "--cx-sand-shade"].map((name) => '<rect width="4" height="4" fill="var(' + name + ')"/>').join("");
    place.append(svg);
    return { element: svg };
  },
};
</script>`;
const bridge = `<script>
(() => {
  const files = new Map();
  let stamp = 1000;
  const set = (file, facts) => files.set(file, { modified: ++stamp, text: "---\\n" + Object.entries(facts).map(([key, value]) => key + ": " + JSON.stringify(value)).join("\\n") + "\\n---\\n" });
  for (let n = 0; n < ${String(PAIRS.length)}; n++) set("schedule-h" + n + ".md", { kind: "task", type: "schedule", id: "h" + n, name: "Task " + n, schedule: { type: "cron", expr: "30 8 * * 1-5" }, enabled: true, runner: "h" + n, who: { title: { zh: "H" + n, en: "H" + n }, face: n }, runs: [] });
  set("schedule-mine.md", { kind: "task", type: "schedule", id: "mine", name: "Mine", schedule: { type: "cron", expr: "30 8 * * 1-5" }, enabled: true, runner: "cx", runs: [] });
  window.cxBoard = { context: { locale: "en" }, on: () => {}, list: async () => [...files].map(([file, one]) => ({ file, modified: one.modified, size: one.text.length })), read: async (file) => files.get(file).text, write: async () => { throw new Error("at rest"); }, command: async (name, args) => { if (navigator.userActivation?.isActive !== true) { (window.refused ??= []).push(name + " " + args); throw new Error("no_press"); } return { ok: true }; } };
})();
</script>`;

let server: Server;
let address = "";
beforeAll(async () => {
  const html = pageWithParts();
  server = createServer((request, response) => {
    const theme = new URL(request.url ?? "/", "http://faces.invalid").searchParams.get("theme") === "dark" ? "dark" : "light";
    const values = Object.entries(THEME[theme]).map(([name, value]) => `${name}: ${value};`).join(" ");
    const head = `<script>document.documentElement.dataset.theme = "${theme}"; document.documentElement.dataset.locale = "en";</script><style>:root { ${values} }</style>${figure}${bridge}`;
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html.replace('<body class="kit">', `<body class="kit">${head}`));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const where = server.address();
  address = typeof where === "object" && where !== null ? `http://127.0.0.1:${String(where.port)}` : "";
});
afterAll(async () => { await new Promise((done) => server.close(done)); });

for (const theme of ["light", "dark"] as const) {
  it.skipIf(at === undefined)(`paints each helper's figure on its task's row in its face's two colours, and cx's in cx's, for every face, ${theme}`, async () => {
    const browser = await chrome(at!, 900, 900);
    try {
      await browser.open(`${address}/?theme=${theme}`);
      await new Promise((done) => setTimeout(done, 800));
      // What each colour paints on this page: a part filled with it directly, outside any mark.
      const paint = await browser.evaluate<Record<string, string>>(`(() => {
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        document.body.append(svg);
        const found = {};
        for (const value of ${JSON.stringify([...new Set([...RING.map(token), "var(--cx-forest-shade)", "var(--cx-sand-shade)"])])}) {
          const part = document.createElementNS("http://www.w3.org/2000/svg", "rect");
          part.setAttribute("fill", value);
          svg.append(part);
          found[value] = getComputedStyle(part).fill;
        }
        svg.remove();
        return found;
      })()`);
      const drawn = await browser.evaluate<Record<string, string[] | null>>(`(() => {
        const found = {};
        for (const row of document.querySelectorAll(".tk-row")) { const svg = row.querySelector(".tk-who svg"); found[row.id] = svg ? [...svg.querySelectorAll("[fill]")].map((part) => getComputedStyle(part).fill) : null; }
        return found;
      })()`);
      const want: Record<string, string[]> = { "schedule-mine.md": ["forest", "forest-shade", "sand", "sand-shade"].map((name) => paint[`var(--cx-${name})`]!) };
      PAIRS.forEach(([left, right], n) => { want[`schedule-h${String(n)}.md`] = [paint[token(left)]!, paint[token(left)]!, paint[token(right)]!, paint[token(right)]!]; });
      expect(drawn).toEqual(want);
    } finally { await browser.close(); }
  }, 60_000);
}
