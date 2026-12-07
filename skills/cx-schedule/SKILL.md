---
name: cx-schedule
description: "Scheduled tasks in the seller's box - a recurring check, a task at a time - run by `@amaster.ai/pi-task-scheduler`, which cx-schedule needs, and its `scheduler_*` tools; what the tools' own words miss here. cx-schedule needs `@amaster.ai/pi-task-scheduler`: where no `scheduler_*` tool is there, the scheduler is not installed, and the seller installs it in Plugins, which installs it with cx-schedule. cx-schedule installs from Plugins, or with `pi install -l npm:@comchatx/cx-schedule` run in /tenant (without -l it is gone at the box's next start)."
---

## When a task runs

- A task runs only while the box is awake: at work, for the time the seller set after its last work, or kept on by the seller's choice of Never, both at cx's computer › Switch off when idle (cx 的电脑 › 自动关机). A task waiting for its time is not work. A sleeping box runs no task, and no task wakes it. Awake time is billed.
- A task whose time falls while the box sleeps does not run, and does not wake the box, and nothing says it was missed: a `cron` task runs at its next time after the box opens, an `interval` task counts its interval again from the open, and a `once` task whose time passed loses its next time and never runs; it is not marked `error` for the miss.
- A task that runs more often than the box's idle threshold keeps the box awake, and that time is billed.
- A `cron` schedule, and a `once` date and time written with no zone, is read in the box's own time zone, which is the seller's; `date '+%F %T %Z %z'` prints it. `nextRunAt` gives the same moment in UTC.

## Where a task lands

- A task belongs to the conversation it was made in. It runs as a follow-up turn there, after any turn under way, and only while that conversation is the open one; in another conversation it neither runs nor shows in `scheduler_list`.
- A run's `success` means pi took the turn, not that the work in it succeeded.
- A task runs on the conversation's own model: the `model` a task records is not used.
- The tasks live in `/tenant/.pi/pi-scheduler/`, where the box points the scheduler, so they outlast the box's stops.
