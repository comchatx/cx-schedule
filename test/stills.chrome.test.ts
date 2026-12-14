import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { chrome, chromeAt } from "./chrome.js";
import { SCENES, serve } from "./rig/serve.js";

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
      await new Promise((done) => setTimeout(done, 1500));
      const drawn = await browser.evaluate<number>(`[...document.querySelectorAll("iframe")].filter((frame) => frame.contentDocument?.querySelector(".tk-row") !== null).length`);
      expect(drawn, scene).toBe(12);
      writeFileSync(join(into!, `${scene}.png`), await browser.shot());
    }
  } finally {
    await browser.close();
    await new Promise((done) => server.close(done));
  }
}, 120_000);
