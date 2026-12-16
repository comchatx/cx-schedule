import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { chrome, chromeAt } from "./chrome.js";
import { SCENES, serve, VARIANTS, WIDTHS } from "./rig/serve.js";

/**
 * The rig's stills, taken only where `RIG_STILLS` names a folder: each scene at the board's pane (384), a narrow board (288) and a
 * phone (390), in zh and en, light and dark, one PNG a scene. The suite run alone opens no browser.
 */
const into = process.env["RIG_STILLS"];
const at = chromeAt();

it.skipIf(into === undefined || into === "" || at === undefined)("the rig draws each scene at three widths, in both languages and both themes", async () => {
  mkdirSync(into!, { recursive: true });
  const { server, address } = await serve();
  const browser = await chrome(at!, 1140, 900, 2);
  try {
    for (const scene of Object.keys(SCENES)) {
      await browser.open(`${address}/?scene=${scene}`);
      await new Promise((done) => setTimeout(done, SCENES[scene]!.wait ?? 1500));
      const drawn = await browser.evaluate<number>(`[...document.querySelectorAll("iframe")].filter((frame) => frame.contentDocument?.querySelector(".tk-row") !== null).length`);
      expect(drawn, scene).toBe(WIDTHS.length * VARIANTS.length);
      // Each frame's stopped row, and what its page said: the reprice command's in `stopped`, the running one's in `refused`.
      const rows = await browser.evaluate<string[]>(`[...document.querySelectorAll("iframe")].map((frame) => {
        const d = frame.contentDocument, row = [...d.querySelectorAll('[data-kind="command"]')].find((one) => /reprice|keepa/.test(one.textContent));
        return [row?.dataset.state, [...(row?.querySelectorAll(".tk-keys [data-act]") ?? [])].map((key) => key.dataset.act + (key.querySelector(".hc-spin") ? "~" : "")).join(","), d.getElementById("said")?.textContent].join("|");
      })`);
      if (scene === "stopped") expect(new Set(rows), scene).toEqual(new Set(["stopped|remove|已停止", "stopped|remove|Stopped"]));
      if (scene === "notdone") expect(new Set(await browser.evaluate<string[]>(`[...document.querySelectorAll("iframe")].map((frame) => { const row = frame.contentDocument.querySelector(".tk-row"); return [row.querySelector('[data-act="switch"]').getAttribute("aria-checked"), row.querySelector(".tk-bad")?.textContent].join("|"); })`)), scene).toEqual(new Set(["true|没有成功，请重试。", "true|That did not go through. Try again."]));
      if (scene === "refused") expect(new Set(rows), scene).toEqual(new Set(["running|stop|没有成功，请重试。", "running|stop|That did not go through. Try again."]));
      writeFileSync(join(into!, `${scene}.png`), await browser.shot());
    }
  } finally {
    await browser.close();
    await new Promise((done) => server.close(done));
  }
}, 180_000);
