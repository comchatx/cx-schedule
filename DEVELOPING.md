# Developing cx-schedule

What a seller reads is `README.md`, which npm and the Plugins page show. This page is for whoever works on the package.

A [pi](https://pi.dev) package for scheduled tasks in a [ComChatX](https://comchatx.com) box, run by [`@amaster.ai/pi-task-scheduler`](https://www.npmjs.com/package/@amaster.ai/pi-task-scheduler). It schedules nothing itself and carries no copy of the scheduler: it needs it, as one plugin can be a part of another.

It is one skill, a page on the board with the extension that writes the page's cards, and an extension that hands a scheduled run to cx as the package's notice. It was published as `cx-heartbeat` until 2026-10-22, built around `@bacnh85/pi-cron`, and as 0.2.0 it carried the scheduler in its tarball; from 0.3.0 it names it instead (Jack, 2026-10-22).

## What it needs

- **Its manifest names the scheduler as required.** The `comchatx` field's `builds` lists `@amaster.ai/pi-task-scheduler`: the Plugins page shows it under Plugins it uses, installs it with this package where it is missing, and uses the seller's own copy where there is one, so either order ends with one copy.
- **cx knows it is installed by its tools.** The scheduler ships no skill, so the skill's description says that where no `scheduler_*` tool is there it is not installed, and that the seller installs it in Plugins.
- **The tasks live in the seller's tree.** The scheduler keeps its tasks in `<agent directory>/data` unless its own `pi-scheduler.dataDir` setting says otherwise, and a box makes the agent directory afresh at each start. The ComChatX box sets that option to `/tenant/.pi/pi-scheduler` at each start; its repository's `src/sandbox/steward/task-store.test.ts` runs the pinned pi with the scheduler and a stand-in of this package, installed in either order, and checks that a task fires after a stop and a start on a fresh agent directory, from one copy.

## The skill

`cx-schedule` tells the model what the scheduler's own words miss in a box: when a task runs (only while the box is awake, which is billed), what happens to a time the box slept through, where a task lands, the clock's zone, and where the tasks are kept.

## The board's page

The tab 后台任务 is declared in `comchatx.board` and drawn by `page/tasks.html`. Its rows are cards that `extensions/board-cards.ts` writes in the tab, `schedule-<task id>.md`, with no model call.

**The cards**
- **One truth.** A card is a view of the scheduler's own task file, `tasks-<sha256 of the conversation's id>.json` in the directory its `pi-scheduler.dataDir` setting names, read by the scheduler's own reader (`@amaster.ai/pi-shared/settings`). The extension keeps no record of its own.
- **What a card carries.** Only what the signed sheet draws: the name (else the prompt's first line), the type and the schedule as stored, whether it is on, the next run, and the last run's result. For a failure the time is that run's own start in `runHistory`, since the scheduler writes no `lastRunAt` for a failure.
- **When it is written.** Again whenever the scheduler's directory changes (`fs.watch`). A card whose task is gone is removed. The tab's other files are not the package's and are left alone: a later package's rows may stand there.
- **Every conversation.** Every conversation's tasks are listed. A card says whether its conversation is the one this pi holds (`held`), the conversation's key being the scheduler's own. When the seller opens another conversation, `session_start` writes the cards again: the rows of the newly open conversation gain ▶ and a switch that turns, and the others lose them. A row whose conversation is not open has no ▶, and its switch cannot be turned. Only that conversation's scheduler acts, and it runs only while its conversation is open.
- **Helpers.** Nothing is done in a helper's process (`PI_SUBAGENT_CHILD=1`).

**The presses**
- **How they reach the scheduler.** The page writes `press: "run" | "on" | "off"` into the card. The extension does it through the scheduler's own command, `/cron run|enable|disable <id>`, sent by `pi.sendUserMessage(text, { expandPromptTemplates: true })`. pi then runs the command's handler and records no message. The scheduler's instance is private to its extension, its tools are the model's, and its store reads its file once, so no other road reaches it.
- **What the seller sees.** Each press shows the scheduler's own notice in the chat for a moment, in English: `Triggered: <name>`, `Enabled: <name>`, `Disabled: <name>`.
- **When a press ends.** The card is written again without the press when the scheduler writes its file.
  - Where a switch's command leaves the task as it was, the card is written again at once. The page then says main's line 「没有成功，请重试。」 / "That did not go through. Try again."
  - A run-now the scheduler does not take, because its scheduler is idle while another process holds that conversation's lock, keeps the turning mark until the task file next changes. It is rare, and nothing is lost by it.

**The page**
- The page leaves the place after its list free; the background-command group is not drawn.
- The outline of a failed row is the theme's `--bad-line`, which the board does not hand a page. The page carries its two values, as the helpers' page does.

## The scheduled run's notice

The scheduler hands a run to cx as `pi.sendUserMessage(prompt, { deliverAs: "followUp" })`, which the chat would draw as a message the seller wrote. `extensions/run-notice.ts` takes it at pi's `input` event and sends the same words as `pi.sendMessage({ customType: "cx-schedule.run", content, display: true }, { triggerTurn: true, deliverAs: "followUp" })`.

- **cx sees the same words.** pi gives cx a custom message's words as a user's. The turn starts as the scheduler's would, after any turn under way.
- **What is taken.** Only an extension's message (`source: "extension"`) whose words are the prompt of a task of this conversation that the conversation's task file shows as `running`. The scheduler writes `running` before it hands the prompt over. A seller's message, typed or sent by the app, is never taken.
- **How the chat draws it.** As a notice under the heading `comchatx.notices` gives the type: 定时任务 / Scheduled tasks.
- **When it is not taken.** pi may hold a prompt that arrives while it is telling extensions a run has settled. If it holds the run's prompt until the scheduler has already recorded the run, the run goes to cx as the seller's message, as it did before this extension. Nothing is lost.
- **Helpers.** Nothing is done in a helper's process.

## Install

```bash
pi install -l npm:@comchatx/cx-schedule
pi install -l npm:@amaster.ai/pi-task-scheduler
```

Run in `/tenant`; without `-l` the install is gone at the box's next start. On ComChatX, a seller installs it from the Plugins page, which installs the scheduler with it.

## Develop

```bash
npm ci
npm run typecheck
npm test
```

- `test/package.test.ts` loads the package on the pinned pi. It checks:
  - one skill and two extensions;
  - the manifest naming the scheduler as required, the board's page declared, and `@amaster.ai/pi-shared` pinned to the scheduler's;
  - a tarball holding the skill, the extensions and the page.
- `test/board-cards.test.ts` covers the extension on fixture task files.
- `test/board.pi.test.ts` runs pi 1.7.0 in-process on pi-ai's faux provider, with no vendor called. It loads the scheduler the box installs (a development dependency) and this extension, and checks each press against the scheduler's own file.
- `test/page.dom.test.ts` loads the page in happy-dom, with the board's bridge stood in for.
- `test/run-notice.test.ts` covers the run's match on fixture task files.
- `test/run-notice.pi.test.ts` runs a scheduled run through the real scheduler in-process: it reaches cx as the notice, the same words typed stay the seller's, and a helper's process is left alone.

## Release

A `v*` tag whose name is the version publishes by npm's trusted publishing (`.github/workflows/release.yml`).
