import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Every test's folder lies in one, let go after the last test: the scheduler saves without waiting, and a write still out finds its folder. */
export default function () {
  const all = process.env["TMPDIR"] = mkdtempSync(join(tmpdir(), "cx-schedule-"));
  return () => { rmSync(all, { recursive: true, force: true, maxRetries: 5 }); };
}
