# Developing cx-schedule

What a seller reads is `README.md`, which npm and the Plugins page show. This page is for whoever works on the package.

A [pi](https://pi.dev) package for scheduled tasks in a [ComChatX](https://comchatx.com) box, run by [`@amaster.ai/pi-task-scheduler`](https://www.npmjs.com/package/@amaster.ai/pi-task-scheduler). It schedules nothing itself and carries no copy of the scheduler: it needs it, as one plugin can be a part of another.

It is one skill, a page on the board with the extension that writes the page's cards, and an extension that hands a scheduled run to cx as the package's notice. It was published as `cx-heartbeat` until 2026-10-22, built around `@bacnh85/pi-cron`, and as 0.2.0 it carried the scheduler in its tarball; from 0.3.0 it names it instead (Jack, 2026-10-22).

## What it needs

- **Its manifest names the helpers plugin as optional.** `comchatx.builds` lists `@comchatx/cx-subagents` with `need: "optional"`: with it, a helper's schedule pi-subagents keeps is listed on the page too (see *A helper's schedule*).
- **Its manifest names the scheduler as required.** The `comchatx` field's `builds` lists `@amaster.ai/pi-task-scheduler`: the Plugins page shows it under Plugins it uses, installs it with this package where it is missing, and uses the seller's own copy where there is one, so either order ends with one copy.
- **cx knows it is installed by its tools.** The scheduler ships no skill, so the skill's description says that where no `scheduler_*` tool is there it is not installed, and that the seller installs it in Plugins.
- **The tasks live in the seller's tree.** The scheduler keeps its tasks in `<agent directory>/data` unless its own `pi-scheduler.dataDir` setting says otherwise, and a box makes the agent directory afresh at each start. The ComChatX box sets that option to `/tenant/.pi/pi-scheduler` at each start; its repository's `src/sandbox/steward/task-store.test.ts` runs the pinned pi with the scheduler and a stand-in of this package, installed in either order, and checks that a task fires after a stop and a start on a fresh agent directory, from one copy.

## The skill

`cx-schedule` tells the model what the scheduler's own words miss in a box: when a task runs (only while the box is awake, which is billed), what happens to a time the box slept through, where a task lands, the clock's zone, and where the tasks are kept.

## The board's page

The tab `background-tasks`, 后台任务 / Background tasks, is declared in `comchatx.board` and drawn by `page/tasks.html`. Its rows are cards that `extensions/board-cards.ts` writes in the tab, `schedule-<task id>.md`, with no model call.

**The cards**
- **One truth: this conversation's file.** A card is a view of the one task file the scheduler of this pi's conversation holds: `tasks-<sha256 of the conversation's id>.json` in the directory its `pi-scheduler.dataDir` setting names. The extension finds it by the scheduler's own name for it and its own reader (`@amaster.ai/pi-shared/settings`). It lists no directory and reads no other task file. In an organisation the directory is the tree's, so a member's board shows only what that member's open conversation scheduled. The extension keeps no record of its own.
- **What a card carries.** Only what the signed sheet draws: the name (else the prompt's first line), the type and the schedule as stored, whether it is on, the next run, the last run's result, and `runs`: the task's `runHistory` as the scheduler keeps it (at most 25, the oldest first), each entry's `status` and its `createdAt` as `at`. For a failure the time is that run's own start in `runHistory`, since the scheduler writes no `lastRunAt` for a failure.
  - The runs are what the scheduler records: each run with its result, each pause and each resume. It records no skipped run and not who pressed ▶, so the card carries neither.
- **When they are written.** At each `session_start` the tab's cards are replaced by this conversation's, a card whose task is not in the file removed; again at each change of the scheduler's directory (`fs.watch`) while the session lasts. The extension lists the tab's files to find its own cards and reads each of them to compare with what it would write; it takes no instruction from the tab.
  - The watcher is closed at shutdown and on an error. A missed event is mended at the next event on a live watcher, else at the next session start; no timer rescans.
  - Two pis for one person would share one tab, and the last to write draws it. Nothing is built for this: the platform opens one.
  - The tab's other files are not the package's and are left alone: a later package's rows may stand there.
- **The name before 0.9.0.** The tab's folder was `后台任务`. At each `session_start`, before the cards are written, `takeInOld` takes the person's `后台任务/` and the organisation's into `background-tasks/` (`extensions/take-in.ts`): each file is linked in, then unlinked, so it keeps its name, time and bytes; a name held with other bytes comes in as `-2`, and the same bytes drop the old copy. The cards then follow the task file as at every start; `@comchatx/cx-background`'s command rows, which it writes in the same tab, come in with the rest and are not the mirror's to remove. It looks and acts each time, with no marker: with no old folder it reads one directory and does nothing.
- **Between versions.** Until the next session start after an update, a card the version before writes shows in a tab named `后台任务`; the platform draws any folder under a board as a tab. On the organisation's board, a member still on the version before keeps writing their cards in `后台任务/`, and each start of a member on this version takes them into `background-tasks/`, where a card that came in as `-2` stays until its owner's mirror, once updated, removes it. Nothing is lost on either side.
- **Other conversations.** A task of another conversation runs only while that conversation is open, and is listed only then.
- **The organisation's board.** Where the computer names an organisation's board, on a line of its own after the person's (`They are a member of an organization, … its directory is <dir>/.`), the person can give a task to it.
  - **The move.** `/cx-background move <id>` runs on the presser's pi. It writes the task's card on the organisation's 后台任务 first; only once that card stands does it record the id in the package's own file beside the conversation's task file, `cx-schedule-org-<sha256 of the conversation's id>.json`, write the tabs again so the person's own card goes, and say `Moved: <id>`. It is refused by an error notice where the person is in no organisation, where the conversation holds no such task, and where the organisation's board does not take the card or the record is not written (「The organisation's board did not take the task.」); the task then stays on the person's own board. Nothing moves the task itself: it stays in the conversation that made it, which runs it and whose use it counts as.
  - **The cards.** The mirror draws a recorded task on the organisation's 后台任务, its card carrying `owner`, the person's board id (the name of their board directory), and draws it no longer on the person's own. It writes the organisation's tab before the person's own, so where the organisation's cannot be written the person's own card stays. On the organisation's tab it removes only cards whose `owner` is this person, so the members' pis share the tab.
  - **Facts, no code.** An id stays in the package's record after its task is deleted, and draws nothing. While the owner's pi is down, a deleted task's card stays on the organisation's board until the owner's next mirror. Two conversations holding one task id is not a supported state: the scheduler gives each task a new UUID.
  - **The page.** The board says which board the page is on (`context.board`, `"own"` or `"organization"`). A card with `owner` is drawn only where it says `"organization"`; anywhere else, its row is left out. On one's own, where it names the organisation (`context.organization.letter`), each row has the move key before ▶: the organisation's square with its letter, 「移到组织看板」 on hover and in its name. Answered, the row leaves, 「已移到组织看板」 is said, and the keyboard goes to the next row's move key. On the organisation's, each row has its maker's round letter from `context.people`, 「由{name}创建」, and ▶, the switch and × send `{ person: owner }`, so the platform runs the scheduler's command on the maker's pi, where the task lives.
  - **Not built:** moving a task back. Asked of cx, it is the record's file.
- **A large file.** The task file is read whole, as the scheduler itself reads it. A file of many megabytes slows each read; nothing bounds it.
- **Helpers.** Nothing is done in a helper's process (`PI_SUBAGENT_CHILD=1`).
- **A helper's schedule.** pi-subagents keeps its own schedules, each of which starts a helper at its times, in `.pi/subagents/schedules/<id>/` of the tree: `schedule.json` and `history.json` (its runs, the newest first, at most 100). The tab lists them beside the tasks, one list.
  - **Which.** Only a `sessionOnly` schedule whose `ownerSessionFile` is this conversation's session file, as a task is this conversation's. A schedule of the whole project, which fires in whichever pi of the tree claims it, and another conversation's are not listed. A conversation with no session file lists none. A `scheduledRuns.storeRoot` in pi-subagents' config moves the schedules elsewhere; the box sets none, and the tab then lists none.
  - **The card.** `helper-schedule-<id>.md`, with a task's facts: `name`; `schedule`, its trigger as stored (`interval` with its `every`, `once` with its `at`, `calendar` with `every`, `at`, `on` and `timezone`, and pi-subagents' own label as `expr`); `enabled`, not `paused`; `next`, the trigger's `nextRunAt` while on; `runs`, the 25 newest of its history, the oldest first, a run's start (or, where it never started, its planned time) as `at`, `running`, `completed` as `success`, and `failed_run` and `failed_launch` as `error`; and `last`, the newest of them. A skipped or missed time is not a run, and is left out.
  - **When.** With the tasks: at each session start, at each change under the schedules' directory (watched with `recursive`, made with mode 0700 where it is not yet there, as pi-subagents makes it), and at `sync`.
  - **Nothing of ours is kept.** The card is a view of pi-subagents' files; the extension writes none of them.

**The keys**
- **They call the scheduler's own command.** ▶ calls `cxBoard.command("cron", "run <id>")`, the switch `"enable <id>"` or `"disable <id>"`, × `"delete <id>"` after the page's question: the scheduler's `/cron` words, run on the seller's pi as a command, with no message and nothing drawn in the chat (the platform's `command`, `parts/board-asks.md` §1).
  - The package declares `comchatx.board.commands: ["cron", "bg", "cx-background"]`. Its page calls `cron`, `cx-background move <id>` and `cx-background sync`, which the package's own extension registers. `bg` (`/bg kill <id>`) and a `cx-background remove <key>` (the × on an ended row) are reserved for the background rows another package will write in the tab; where nothing registers them, no such row stands. No press is written into a card, and nothing in the package takes one.
- **What the seller sees.** While pi has the call, the row is drawn as the key pressed it: the switch turned, ▶ turning; the row takes no other press. Answered `handled`, the page calls the package's `/cx-background sync`, which writes the tab's cards as the scheduler's file stands and answers once they do: the scheduler has saved its file by the time it answers `enable`, `disable` and `delete`, and pi answers a command only once its handler has finished. The row is drawn pressed while the two are out; then the tab is read once and the row is drawn as that read says, its keys live, whether or not the press changed the card. The card read before the press is never drawn after it: where that read cannot read the row's card, the row is left out until a read finds it. A `/cron run` answers before its run has started, so its card may still show the last run; the run's own changes come while cx is at work, when the board says its files changed. A refused sync is said with main's line, and the row is drawn as the read finds it. When the package cannot write its cards (a filesystem error), the page says the press did not succeed and shows the cards as last written, though the scheduler has taken the press; the same press again sets it right once the cards can be written. Refused, the page says main's line 「没有成功，请重试。」 / "That did not go through. Try again." and the row is drawn as its card stands. The scheduler answers a task it does not hold by an error notice, `Task not found: <id>`, which the platform hands the page as a refusal.
- **A delete.** × asks under the row first, 「删除“{name}”？其运行记录会一并删除。此操作无法撤销。」 with 取消 and 删除; Escape is 取消. At 删除 the row stays, its × under the keyboard, while pi has the call, as ▶ waits for its answer. Answered `handled`, the row leaves, 「已删除定时任务」 is said, and the keyboard goes to the next row's ×; the row stays away until the package removes its card, which it does when the scheduler's file no longer holds the task. Refused, the row stays and only main's line is said.
- **A task that is off has no ▶** (Jack, 2026-12-07); its switch and × stay.
- **A helper's schedule's keys** call pi-subagents' own `manage`, through its in-process RPC (`subagents:rpc:v1:request`, its `extension-api.md`), by the package's `/cx-background helper <verb> <id>`: ▶ `run` (`schedule.run`, with `quiet` where the stored schedule has it, so ▶ on a quiet schedule runs as its timed fire does: a check that finds nothing wakes cx for no turn and puts no card in the Inbox, and an ask still gets its turn; pi-subagents runs a manual run loud unless the call says `quiet`), the switch `pause` and `resume`, × `delete` after the same question, which holds: pi-subagents removes the schedule's directory, its history with it. Then the page calls `sync`, as for a task. A refusal is pi-subagents' own words in an error notice, as `Schedule '<id>' not found.`, which the platform hands the page as a refusal. Such a row has no move key: a schedule is bound to the conversation's session file.
  - **The helpers plugin is optional.** `comchatx.builds` names `@comchatx/cx-subagents`, which brings pi-subagents, with `need: "optional"`: the scheduler's tasks work without it, and without it no helper's schedule is made, so no such row is drawn. Where a schedule's files stand in the tree but pi-subagents is not loaded, the row is drawn from them and a key's call gets no reply: the row stays drawn pressed, its keys still, until the page is opened again. Nothing is built for it: the files outlive pi-subagents only where the seller removed the helpers plugin after making one, and the schedule does not fire then either.
- **The words of a helper's schedule's time** are the page's own: `every` `1h` 每小时, `Nh` 每 N 小时; `day` at a time 每天 09:00, and a `week` on all seven days alike; `week` on Monday to Friday 工作日 09:00; `week` on one day 每周一 09:00; `at` 不重复. The time is as stored, in the schedule's own zone. Any other form, `every` in minutes, days or weeks, or a week on some days, is printed as stored, in the face for code, as a task's form the page has no words for.
- **Who runs it.** A helper's row is marked `data-by="helper"` and draws no mark yet: the mark is the designer's sheet's, and is built in once it is signed.
- **A task's runs.** The name is a press that shows the card's `runs` under the row, the newest first: five, then all of them at 「显示更多」. A pause and a resume take no mark. With none, 「暂无运行记录」. The press reads nothing more and calls nothing.
- **Between the answer and the card.** A switch's command writes the file before it returns, so the card follows within the watcher's delivery; until then the row shows the card as it stood. A run's card turns once the scheduler writes it as running, a moment after its command returns, and ends with its result.
- **A run the scheduler declines** (its task turned off meanwhile) is still `handled`: its command answers `Triggered:` and runs nothing. The card stays as it stands; nothing is said.
- **A key acts on the row its file names.** The id a key sends is taken from the card's file name, `schedule-<id>.md`. Keys are drawn only where the card's own `id` agrees with that name, so a card changed or copied under another name has none. Whether the task still exists is the scheduler's to say.
- **■ on a background row** (another package's) sends pi-background's bare job id. A press from a page not yet redrawn after a reload, when a new job has taken that id, stops the new job. That page draws ■ only on a row whose card reads running; nothing more is built for it.
- **On a board without the opening** (`typeof cxBoard.command !== "function"`, or a call answered `unavailable`), the cards are drawn without keys, and the running announcement is cleared with them.
- **The rows are the newest read.** The board answers reads in any order; a read begun before another and answered after it is not drawn.

**The page**
- The page leaves the place after its list free; the background-command group is not drawn.
- The outline of a failed row is the theme's `--bad-line`, which the board does not hand a page. The page carries its two values, as the helpers' page does.

## What the seller meets, as facts

- Closing a task prints pi-task-scheduler's own English line 「Disabled: <name>」 in the chat for 8 s.
- All four of the scheduler's notices, 「Disabled」, 「Enabled」, 「Triggered」 and 「Deleted」, are English on a Chinese page, and the delete one prints the task's id, not its name.
- A firing that comes while the chat is held, its model gone until the seller picks one, is dropped, and the scheduler records it as run: a once-only task is then spent.
- A helper's schedule runs only while cx's computer is on and the conversation that made it is open in it, and the latest time it missed runs once at the next start of that conversation.

## The scheduled run's notice

The scheduler hands a run to cx as `pi.sendUserMessage(prompt, { deliverAs: "followUp" })`, which the chat would draw as a message the seller wrote. `extensions/run-notice.ts` takes it at pi's `input` event and sends the same words as `pi.sendMessage({ customType: "cx-schedule.run", content, display: true }, { triggerTurn: true, deliverAs: "followUp" })`.

- **cx sees the same words.** pi gives cx a custom message's words as a user's. The turn starts as the scheduler's would, after any turn under way.
- **What is taken.** Only an extension's message (`source: "extension"`) whose words are the prompt of a task of this conversation that the conversation's task file shows as `running`. The scheduler writes `running` before it hands the prompt over. A seller's message, typed or sent by the app, is never taken.
- **What the match does not prove.** It proves the words and the task's `running` state, not that the scheduler itself sent them. Another extension's message with exactly a task's prompt, sent in the instant that task is `running`, would be headed 定时任务 too. That message is not the seller's words either.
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
  - one skill, two extensions and the templates `comchatx.prompts` names, each in Chinese there and sending its own description;
  - the manifest naming the scheduler as required, the board's page declared, and `@amaster.ai/pi-shared` pinned to the scheduler's;
  - a tarball holding the skill, the extensions, the page and the templates.
- `test/board-cards.test.ts` covers the extension on fixture task files.
- `test/helper-schedules.pi.test.ts` runs pi 1.8.0 in-process with pi-subagents 0.90.0 (a development dependency) and this extension, the conversation kept in a file: cx makes a `sessionOnly` schedule by pi-subagents' own tool; its card follows, and each key's `/cx-background helper` words, as the board's `command` hands them to pi, change pi-subagents' own files. A run now launches a fire, which ends without a model. ▶ is also pressed with the helper's own pi process on a scripted model on loopback in Google's protocol, cx on the in-process stand-in, which answers an ask and writes one Inbox card each time it is woken: on a quiet schedule that finds nothing, cx gets no request and no card; on a schedule that is not quiet, one turn and one card; on a quiet schedule whose helper asks, one turn and one card, and none when the run ends. pi-subagents' runs are kept in a folder of the test's own.
- `test/board.pi.test.ts` runs pi 1.8.0 in-process on pi-ai's faux provider, with no vendor called. It loads the scheduler the box installs (a development dependency) and this extension, and checks each key's `/cron` words, as the board's `command` hands them to pi, against the scheduler's own file.
- `test/page.dom.test.ts` loads the page in happy-dom, with the board's bridge stood in for.
- `test/run-notice.test.ts` covers the run's match on fixture task files.
- `test/run-notice.pi.test.ts` runs a scheduled run through the real scheduler in-process: it reaches cx as the notice, the same words typed stay the seller's, and a helper's process is left alone.

## Release

A `v*` tag whose name is the version publishes by npm's trusted publishing (`.github/workflows/release.yml`).
