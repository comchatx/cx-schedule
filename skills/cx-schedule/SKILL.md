---
name: cx-schedule
description: "Scheduled tasks in cx's computer (cx 的电脑), in the cloud and not the seller's own - a recurring check, a task at a time - run by `@amaster.ai/pi-task-scheduler`, which cx-schedule needs, and its `scheduler_*` tools; what the tools' own words miss here. cx-schedule needs `@amaster.ai/pi-task-scheduler`: where no `scheduler_*` tool is there, the scheduler is not installed, and the seller installs it in Plugins, which installs it with cx-schedule. cx-schedule installs from Plugins, or with `pi install -l npm:@comchatx/cx-schedule` run in /tenant (without -l it is gone at cx's computer's next start)."
---

## When a task runs

- A task runs only while cx's computer is awake: at work, for the time the seller set after its last work, or kept on by the seller's choice of Never, both at cx's computer › Switch off when idle (cx 的电脑 › 自动关机). A task waiting for its time is not work. Asleep, it runs no task, and no task wakes it. Awake time is billed.
- A task whose time falls while cx's computer sleeps does not run, and does not wake it: a `cron` task runs at its next time after it starts and an `interval` task counts its interval again from the start, neither saying it missed one; a `once` task whose time passed is turned off and marked `error`, "is in the past".
- An enabled `interval` counts from the moment its scheduler loads it. Each person's session has its own scheduler, which loads that session's tasks when the session starts, also after cx's computer restarted, and at each update of a plugin and each reload: each time, the interval begins anew. So an interval longer than cx's computer stays awake between two loads never runs: `1h` on one awake fifty minutes at a time does not. A `cron` time is the clock's and keeps through every load.
- A task to run every so often is `cron` where cron can write it: every hour at one minute, `17 * * * *`; every N minutes where N divides 60, `*/15 * * * *`; every N hours where N divides 24, `17 */2 * * *`. Cron cannot write a step that does not divide the hour or the day, such as every 90 minutes or every 7 hours: that is an `interval`, which begins anew at each load.
- A task that stands as an `interval` is moved to the clock by `scheduler_update` with its `taskId`, `type: "cron"` and the `schedule`: the same task, its name, prompt and runs kept. Nothing moves by itself.
- A `cron` or `interval` task has no end of its own: it runs until it is switched off or deleted, and a `cron` with a day and a month comes round again the next year.
- A task that runs more often than cx's computer's idle threshold keeps it awake, and that time is billed.
- A `cron` schedule, and a `once` date and time written with no zone, is read in the seller's time zone, which cx's computer keeps; `date '+%F %T %Z %z'` prints it. `nextRunAt` gives the same moment in UTC.

## Where a task lands

- A task belongs to the conversation it was made in. It runs as a follow-up turn there, after any turn under way, and only while that conversation is the open one; in another conversation it neither runs nor shows in `scheduler_list`.
- `success` is when the timer hands the task over; its card says when cx finished.
- A task runs on the conversation's own model: the `model` a task records is not used.
- The tasks live in `/tenant/.pi/pi-scheduler/`, where cx's computer points the scheduler, so they outlast its stops.

## A task a helper runs

- A task whose prompt's first line is `helper: <name>`, the name in letters, digits, `.`, `_` and `-` and the word `helper` in lower case, names a helper; the rest of the prompt is its task.
- Where an installed plugin runs helpers, each run of such a task goes to that helper as its job, the task's name the job's title, and cx takes no turn to start it.
- Where none is installed, each run goes to cx as any run, its first line included.
- A helper cannot switch a task off, its own included; cx can.
- The task's row on 定时任务 draws the helper's runs as that plugin says them: at work, then done, stopped, paused or failed. The scheduler's own record of each hand-over is not drawn.
- A run the helper could not start, as where no helper of that name is installed, is drawn failed; the task stays on and runs again at its next time.
