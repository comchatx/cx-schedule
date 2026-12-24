import { readFileSync } from "node:fs";
import { PersistentTaskScheduler } from "@amaster.ai/pi-task-scheduler";
import { afterEach, expect, it, vi } from "vitest";

type Task = { id: string; name?: string; type: string; nextRunAt?: string; [key: string]: unknown };

/** The scheduler's store and lock as the box gives them, kept in memory so one store outlives a scheduler loaded again. */
function box() {
  const tasks = new Map<string, Task>();
  const store = {
    list: async () => [...tasks.values()],
    get: async (id: string) => tasks.get(id),
    create: async (task: Task) => { tasks.set(task.id, task); return task; },
    update: async (id: string, task: Task) => { tasks.set(id, task); return task; },
    delete: async (id: string) => tasks.delete(id),
  };
  const lock = { path: "held", acquire: async () => true, release: () => {}, isAcquired: () => true, holderPid: async () => undefined };
  const ran: string[] = [];
  const load = async () => {
    const scheduler = new PersistentTaskScheduler({ store, lock, runner: async (task: Task) => { ran.push(`${task.name} ${new Date().toISOString().slice(11, 16)}`); } } as never);
    await scheduler.start();
    return scheduler;
  };
  return { tasks, load, ran, next: (name: string) => [...tasks.values()].find((one) => one.name === name)?.nextRunAt };
}

const minutes = async (n: number) => { await vi.advanceTimersByTimeAsync(n * 60_000); };

afterEach(() => { vi.useRealTimers(); });

it("loaded again after forty minutes, an hourly cron task keeps its time of the clock and an hourly interval begins anew, so on a box awake fifty minutes at a time the interval never runs", async () => {
  vi.useFakeTimers({ now: new Date("2026-12-17T09:00:00Z") });
  const { load, ran, next } = box();
  let scheduler = await load();
  await scheduler.create({ name: "cron", type: "cron", schedule: "17 * * * *", intervalSeconds: 0, prompt: "check", enabled: true } as never);
  await scheduler.create({ name: "interval", type: "interval", schedule: "1h", intervalSeconds: 3600, prompt: "check", enabled: true } as never);
  expect([next("cron"), next("interval")]).toEqual(["2026-12-17T09:17:00.000Z", "2026-12-17T10:00:00.000Z"]);

  await minutes(40);
  await scheduler.stop();
  scheduler = await load();
  await vi.waitFor(() => expect(next("interval")).toBe("2026-12-17T10:40:00.000Z"));
  expect(next("cron")).toBe("2026-12-17T10:17:00.000Z");

  // Five hours of a box that sleeps after fifty minutes awake and opens again at once.
  for (let k = 0; k < 6; k += 1) {
    await minutes(50);
    await scheduler.stop();
    scheduler = await load();
  }
  await scheduler.stop();
  expect(ran).toEqual(["cron 09:17", "cron 10:17", "cron 11:17", "cron 12:17", "cron 13:17", "cron 14:17"]);
});

it("the skill says what an interval does at each load, what cron can write, and how a standing interval is moved", () => {
  const skill = readFileSync(new URL("../skills/cx-schedule/SKILL.md", import.meta.url), "utf8");
  for (const words of [
    "An enabled `interval` counts from the moment its scheduler loads it. Each person's session has its own scheduler, which loads that session's tasks when the session starts, also after cx's computer restarted, and at each update of a plugin and each reload: each time, the interval begins anew.",
    "A `cron` time is the clock's and keeps through every load.",
    "every hour at one minute, `17 * * * *`; every N minutes where N divides 60, `*/15 * * * *`; every N hours where N divides 24, `17 */2 * * *`.",
    "Cron cannot write a step that does not divide the hour or the day, such as every 90 minutes or every 7 hours",
    "is moved to the clock by `scheduler_update` with its `taskId`, `type: \"cron\"` and the `schedule`: the same task, its name, prompt and runs kept. Nothing moves by itself.",
  ]) expect(skill).toContain(words);
});
