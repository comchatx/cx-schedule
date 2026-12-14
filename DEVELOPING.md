# Developing cx-schedule

What a seller reads is `README.md`, which npm and the Plugins page show. This page is for whoever works on the package.

A [pi](https://pi.dev) package for scheduled tasks in a [ComChatX](https://comchatx.com) box, run by [`@amaster.ai/pi-task-scheduler`](https://www.npmjs.com/package/@amaster.ai/pi-task-scheduler). It schedules nothing itself and carries no copy of the scheduler: it needs it, as one plugin can be a part of another.

It is one skill, a page on the board with the extension that writes the page's cards, and an extension that hands a scheduled run to cx as the package's notice. It was published as `cx-heartbeat` until 2026-10-22, built around `@bacnh85/pi-cron`, and as 0.2.0 it carried the scheduler in its tarball; from 0.3.0 it names it instead (Jack, 2026-10-22).

## What it needs

- **Its manifest names the scheduler as required.** The `comchatx` field's `builds` lists `@amaster.ai/pi-task-scheduler`: the Plugins page shows it under Plugins it uses, installs it with this package where it is missing, and uses the seller's own copy where there is one, so either order ends with one copy.
- **Its manifest names the helpers plugin as optional.** `builds` lists `@comchatx/cx-subagents` with `need: "optional"`: with it, a task whose prompt names a helper runs in that helper (see *A run in a named helper*); without it, that task runs as a turn of cx's, as every task does.
- **cx knows it is installed by its tools.** The scheduler ships no skill, so the skill's description says that where no `scheduler_*` tool is there it is not installed, and that the seller installs it in Plugins.
- **The tasks live in the seller's tree.** The scheduler keeps its tasks in `<agent directory>/data` unless its own `pi-scheduler.dataDir` setting says otherwise, and a box makes the agent directory afresh at each start. The ComChatX box sets that option to `/tenant/.pi/pi-scheduler` at each start; its repository's `src/sandbox/steward/task-store.test.ts` runs the pinned pi with the scheduler and a stand-in of this package, installed in either order, and checks that a task fires after a stop and a start on a fresh agent directory, from one copy.

## The skill

`cx-schedule` tells the model what the scheduler's own words miss in a box: when a task runs (only while the box is awake, which is billed), what happens to a time the box slept through, where a task lands, the clock's zone, and where the tasks are kept.

## The board's page

The tab `background-tasks`, 后台任务 / Background tasks, is declared in `comchatx.board` and drawn by `page/tasks.html`. Its rows are cards that `extensions/board-cards.ts` writes in the tab, `schedule-<task id>.md`, with no model call.

**The cards**
- **One truth: this conversation's file.** A card is a view of the one task file the scheduler of this pi's conversation holds: `tasks-<sha256 of the conversation's id>.json` in the directory its `pi-scheduler.dataDir` setting names. The extension finds it by the scheduler's own name for it and its own reader (`@amaster.ai/pi-shared/settings`). It lists no directory and reads no other task file. In an organisation the directory is the tree's, so a member's board shows only what that member's open conversation scheduled. The extension keeps no record of its own.
- **What a card carries.** Only what the signed sheet draws: the name (else the prompt's first line, the task's first line where the prompt names a helper), the type and the schedule as stored, whether it is on, the next run, the last run's result, and `runs`: the task's `runHistory` as the scheduler keeps it (at most 25, the oldest first), each entry's `status` and its `createdAt` as `at`. For a failure the time is that run's own start in `runHistory`, since the scheduler writes no `lastRunAt` for a failure. Beside them, `runner`: the helper the prompt's first line names, else `cx`; and, for a task run in a named helper, `helper`: what the helper did with its last run (see *A run in a named helper*). The page draws no runner yet, its cell the designer's sheet's. It draws a named task's row from the card's `runs`, its helper's, alone: the last of them, the one waiting or at work as a run not yet ended (the row's live edge, 正在运行 with its time, no ▶), else the last the helper ended, done as done, failed as failed, a pause as no last result; with no runs, no last result. A named card carries no `last` of the scheduler's, and the page reads none for one. The sheet's 排队中 replaces the waiting look once it is signed.
  - The runs are what the scheduler records: each run with its result, each pause and each resume. It records no skipped run and not who pressed ▶, so the card carries neither.
- **When they are written.** At each `session_start` the tab's cards are replaced by this conversation's, a card whose task is not in the file removed; again at each change of the scheduler's directory (`fs.watch`) while the session lasts. The extension lists the tab's files to find its own cards and reads each of them to compare with what it would write; it takes no instruction from the tab.
  - The watcher is closed at shutdown and on an error. A missed event is mended at the next event on a live watcher, else at the next session start; no timer rescans.
  - Two pis for one person would share one tab, and the last to write draws it. Nothing is built for this: the platform opens one.
  - The tab's other files are not the package's and are left alone: a later package's rows may stand there.
- **The name before 0.8.0.** The tab's folder was `后台任务`. At each `session_start`, before the cards are written, `takeInOld` takes the person's `后台任务/` and the organisation's into `background-tasks/` (`extensions/take-in.ts`): each file is linked in, then unlinked, so it keeps its name, time and bytes; a name held with other bytes comes in as `-2`, and the same bytes drop the old copy. The cards then follow the task file as at every start; `@comchatx/cx-background`'s command rows, which it writes in the same tab, come in with the rest and are not the mirror's to remove. It looks and acts each time, with no marker: with no old folder it reads one directory and does nothing.
- **Between versions.** Until the next session start after an update, a card the version before writes shows in a tab named `后台任务`; the platform draws any folder under a board as a tab. On the organisation's board, a member still on the version before keeps writing their cards in `后台任务/`, and each start of a member on this version takes them into `background-tasks/`, where a card that came in as `-2` stays until its owner's mirror, once updated, removes it. Nothing is lost on either side.
- **Other conversations.** A task of another conversation runs only while that conversation is open, and is listed only then.
- **The organisation's board.** Where the computer names an organisation's board, on a line of its own after the person's (`They are a member of an organization, … its directory is <dir>/.`), the person can give a task to it.
  - **The move.** `/cx-schedule move <id>` runs on the presser's pi. It writes the task's card on the organisation's 后台任务 first; only once that card stands does it record the id in the package's own file beside the conversation's task file, `cx-schedule-org-<sha256 of the conversation's id>.json`, write the tabs again so the person's own card goes, and say `Moved: <id>`. It is refused by an error notice where the person is in no organisation, where the conversation holds no such task, and where the organisation's board does not take the card or the record is not written (「The organisation's board did not take the task.」); the task then stays on the person's own board. Nothing moves the task itself: it stays in the conversation that made it, which runs it and whose use it counts as.
  - **The cards.** The mirror draws a recorded task on the organisation's 后台任务, its card carrying `owner`, the person's board id (the name of their board directory), and draws it no longer on the person's own. It writes the organisation's tab before the person's own, so where the organisation's cannot be written the person's own card stays. On the organisation's tab it removes only cards whose `owner` is this person, so the members' pis share the tab.
  - **Facts, no code.** An id stays in the package's record after its task is deleted, and draws nothing. While the owner's pi is down, a deleted task's card stays on the organisation's board until the owner's next mirror. Two conversations holding one task id is not a supported state: the scheduler gives each task a new UUID.
  - **The page.** The board says which board the page is on (`context.board`, `"own"` or `"organization"`). A card with `owner` is drawn only where it says `"organization"`; anywhere else, its row is left out. On one's own, where it names the organisation (`context.organization.letter`), each row has the move key before ▶: the organisation's square with its letter, 「移到组织看板」 on hover and in its name. Answered, the row leaves, 「已移到组织看板」 is said, and the keyboard goes to the next row's move key. On the organisation's, each row has its maker's round letter from `context.people`, 「由{name}创建」, and ▶, the switch and × send `{ person: owner }`, so the platform runs the scheduler's command on the maker's pi, where the task lives.
  - **Not built:** moving a task back. Asked of cx, it is the record's file.
- **A large file.** The task file is read whole, as the scheduler itself reads it. A file of many megabytes slows each read; nothing bounds it.
- **Helpers.** Nothing is done in a helper's process (`PI_SUBAGENT_CHILD=1`).

**The keys**
- **They call the scheduler's own command.** ▶ calls `cxBoard.command("cron", "run <id>")`, the switch `"enable <id>"` or `"disable <id>"`, × `"delete <id>"` after the page's question: the scheduler's `/cron` words, run on the seller's pi as a command, with no message and nothing drawn in the chat (the platform's `command`, `parts/board-asks.md` §1).
  - The package declares `comchatx.board.commands: ["cron", "bg", "cx-background", "cx-schedule"]`. Its page calls `cron`, `cx-schedule move <id>` and `cx-schedule sync`, which the package's own extension registers. It also calls `bg kill <bgN>` (■) and `cx-background remove <key>` (×) on the background rows `@comchatx/cx-background` writes in the tab: pi-background's command and cx-background's own; where nothing registers them, no such row stands.
  - The package's own command is named `cx-schedule`, a name no other package of ours registers. pi lists two extensions' commands of one name as `<name>:1` and `<name>:2`, and the platform runs a page's command only by the name pi lists, so a name two packages share reaches neither. `test/commands.pi.test.ts` loads this package and `@comchatx/cx-background` as pi loads installed packages and tests each package's command by the name the page calls. No press is written into a card, and nothing in the package takes one.
- **What the seller sees.** While pi has the call, the row is drawn as the key pressed it: the switch turned, ▶ turning; the row takes no other press. Answered `handled`, the page calls the package's `/cx-schedule sync`, which writes the tab's cards as the scheduler's file stands and answers once they do: the scheduler has saved its file by the time it answers `enable`, `disable` and `delete`, and pi answers a command only once its handler has finished. The row is drawn pressed while the two are out; then the tab is read once and the row is drawn as that read says, its keys live, whether or not the press changed the card. The card read before the press is never drawn after it: where that read cannot read the row's card, the row is left out until a read finds it. A `/cron run` answers before its run has started, so its card may still show the last run; the run's own changes come while cx is at work, when the board says its files changed. A refused sync is said with main's line, and the row is drawn as the read finds it. When the package cannot write its cards (a filesystem error), the page says the press did not succeed and shows the cards as last written, though the scheduler has taken the press; the same press again sets it right once the cards can be written. Refused, the page says main's line 「没有成功，请重试。」 / "That did not go through. Try again." and the row is drawn as its card stands. The scheduler answers a task it does not hold by an error notice, `Task not found: <id>`, which the platform hands the page as a refusal.
- **A delete.** × asks under the row first, 「删除“{name}”？其运行记录会一并删除。此操作无法撤销。」 with 取消 and 删除; Escape is 取消. At 删除 the row stays, its × under the keyboard, while pi has the call, as ▶ waits for its answer. Answered `handled`, the row leaves, 「已删除定时任务」 is said, and the keyboard goes to the next row's ×; the row stays away until the package removes its card, which it does when the scheduler's file no longer holds the task. Refused, the row stays and only main's line is said.
- **A task that is off has no ▶** (Jack, 2026-12-07); its switch and × stay.
- **A task's runs.** The name is a press that shows the card's `runs` under the row, the newest first: five, then all of them at 「显示更多」. A pause and a resume take no mark. With none, 「暂无运行记录」. The press reads nothing more and calls nothing.
- **Between the answer and the card.** A switch's command writes the file before it returns, so the card follows within the watcher's delivery; until then the row shows the card as it stood. A run's card turns once the scheduler writes it as running, a moment after its command returns, and ends with its result.
- **A run the scheduler declines** (its task turned off meanwhile) is still `handled`: its command answers `Triggered:` and runs nothing. The card stays as it stands; nothing is said.
- **A key acts on the row its file names.** The id a key sends is taken from the card's file name, `schedule-<id>.md`. Keys are drawn only where the card's own `id` agrees with that name, so a card changed or copied under another name has none. Whether the task still exists is the scheduler's to say.
- **■ on a background row** (another package's) sends pi-background's bare job id. A press from a page not yet redrawn after a reload, when a new job has taken that id, stops the new job. That page draws ■ only on a row whose card reads running; nothing more is built for it.
- **On a board without the opening** (`typeof cxBoard.command !== "function"`), the cards are drawn without keys and nothing is said: nothing was pressed.
- **A press that did not go through**, on any key, a scheduled row's or a command's, whatever the reason, says main's 「没有成功，请重试。」 once. A call answered `unavailable` then also takes the keys away, since there is no command to call.
- **The rows are the newest read.** The board answers reads in any order; a read begun before another and answered after it is not drawn.
- **A key that waits shows it.** pi runs a page's command with no bound. While Delete's, Move's, ■'s or a command's ×'s command is out, the key shows the page's ring in place of its mark (× in ■'s place for ■) and takes no second press; on the answer it returns, or its row goes. ▶ and the switch show theirs in the row itself. Under reduced motion the ring turns slower, as the running row's does.
- **A page open across the update to 0.8.1.** A page loaded from 0.8.0 still calls `cx-background sync` and `cx-background move`. Once 0.8.1 runs beside cx-background, the bare name is cx-background's, which answers `sync` and `move` with an error: ▶, the switch and × have done their `/cron` and the page says 「没有成功，请重试。」, and a move does not happen, until the page is loaded again.
- **The language at first paint.** The page sets the document's `lang` and title as it loads, and again at each word from the board that its context changed.

**The background commands**
- **One record, the other package's.** Under the scheduled tasks the page lists the background commands `@comchatx/cx-background` writes in the same tab, `command-<pid>-<bgN>-<start ms>.md` with `kind "command"`, read as that package writes them; this package writes, adds and keeps nothing for them. A file whose name is not of that form, or whose `command`, `start` or `status` does not read, draws no row.
- **A row** is the signed sheet's (1529 correction 2, §二): the command as cx wrote it, one line in the face for code, whole on hover; its start with its mark; how long at the line's end, ticking while it runs, else from `start` to `end`. The marks: the spinner for `running`; ✓ for `exited` with `exit` 0; ✗ for any other exit and for `failed`; ⊖ for `killed` and `cut`, which joins the seller's stop, a stopped answer, the limit and cx's computer stopping (the sheet's §七 5). A `cut` card has no `end`, so no span is drawn. Running rows come first, then the newest start.
- **The list** has the sheet's heading, the prompt's mark, 后台命令 / Background commands and the count, and is drawn only where a command card is: with 定时任务 alone installed, or before cx has run a command in the background, the page is as it was. cx-background writes only on the person's own board, so an organisation's board shows none.
- **Installs.** cx-background builds on this package, so the Plugins page installs both; removing this package leaves cx-background installed and switched off. Every command row therefore stands on a board where this page is drawn.
- **■** asks the signed helper card's question first, 「停止“{command}”？停止后无法继续。」 with 取消 and 停止, Escape for 取消; 停止 calls `cxBoard.command("bg", "kill <bgN>")`, pi-background's own command, the job's id read from the file's name. The card is the one record of how the job stands; pi's answer is not. pi-background answers a kill for a job it no longer has with a warning, which the platform hands the page as done.
  - While the kill is out, and after its answer, the row stays as its card says, running. The ring is in ■'s place, with no × and nothing said, until a read finds the card ended.
  - Then the row is drawn as the card says (⊖ for `killed`, or the end it holds), × comes under the keyboard, and the page says how the card stands.
  - If the card still says running after 10 s, the row is as it was, ■ under the keyboard, and the page says main's 「没有成功，请重试。」. The 10 s is an allowance, not a bound: cx-background reads pi-background's end at its next look (each 1 s) and rewrites the card, and the board then tells the page its files changed, a few seconds in all. pi holds an end's report back while cx's turn streams, so an ordinary stop can land after the retry line. A later read then draws ⊖ and × from the card, with nothing said again.
  - A refused kill draws ■ again at once and says the same line.
  - How often a stop outlasts the wait: when pi holds pi-background's report back while cx's turn streams. The seller reads 「没有成功，请重试。」, and the row turns ⊖ once the card is written; pressing ■ again asks pi-background, which answers that the job has already ended.
- **×** on an ended row calls `cxBoard.command("cx-background", "remove <pid>-<bgN>-<start ms>")`, cx-background's own command, the key read from the file's name; it removes the card before it answers. While the remove is out, and after its answer, × shows the ring. The row leaves when a read no longer finds the file, and the keyboard goes on as after a delete. If the file is still there after 10 s, or the remove is refused, the row stays and the page says main's line.

**The page**
- The page leaves the place after its list free; the background-command group is not drawn.
- The outline of a failed row is the theme's `--bad-line`, which the board does not hand a page. The page carries its two values, as the helpers' page does.

## The scheduled run's notice

The scheduler hands a run to cx as `pi.sendUserMessage(prompt, { deliverAs: "followUp" })`, which the chat would draw as a message the seller wrote. `extensions/run-notice.ts` takes it at pi's `input` event and sends the same words as `pi.sendMessage({ customType: "cx-schedule.run", content, display: true }, { triggerTurn: true, deliverAs: "followUp" })`.

- **cx sees the same words.** pi gives cx a custom message's words as a user's. The turn starts as the scheduler's would, after any turn under way.
- **What is taken.** Only an extension's message (`source: "extension"`) whose words are the prompt of a task of this conversation that the conversation's task file shows as `running`. The scheduler writes `running` before it hands the prompt over. A seller's message, typed or sent by the app, is never taken.
- **Two tasks with the same words.** The match takes the first of this conversation's running tasks whose prompt is the run's words. Two tasks with the same words are the same job: whichever is named, its run is handed over, and both tasks run at their own times.
- **What the match does not prove.** It proves the words and the task's `running` state, not that the scheduler itself sent them. Another extension's message with exactly a task's prompt, sent in the instant that task is `running`, would be headed 定时任务 too. That message is not the seller's words either.
- **How the chat draws it.** As a notice under the heading `comchatx.notices` gives the type: 定时任务 / Scheduled tasks.
- **When it is not taken.** pi may hold a prompt that arrives while it is telling extensions a run has settled. If it holds the run's prompt until the scheduler has already recorded the run, the run goes to cx as the seller's message, as it did before this extension. Nothing is lost.
- **Helpers.** Nothing is done in a helper's process.

## A run in a named helper

A task whose prompt's first line is `helper: <agent>` runs in that helper, the rest of the prompt its task: `helper: buy-box`, then the guard's scope. The scheduler's one record holds both, so cx makes, changes and deletes them together, with the scheduler's own tools, and ▶, the switch and × act on it as on any task. The scheduler has no field for an agent; the prompt is the one field a run hands over.

- **The hand-over.** At pi's `input`, a run of this conversation's task (as *What is taken* above) whose prompt names a helper is sent to cx-subagents as `cx-subagents:run:v1`, `{ version: 1, agent, task, key }`, the key the task's id, on the session's bus. pi's bus calls each listener before `emit` returns; where the request comes back `taken`, the run is `handled` and cx gets no turn and no notice. cx-subagents starts the helper by pi-subagents' own `spawn`; its card is the helper's.
- **Without cx-subagents** nothing takes the request, and the run goes to cx as any run, its words whole, the helper's line among them.
- **A run that meets its helper busy** waits in cx-subagents' line for that helper and starts when the helper's jobs before it have ended, in the order they came due; the same task waiting is not added again, by its key. What waits is gone at a reload, and the task's next time runs it. cx-subagents tells cx where pi-subagents refused the start.
- **The run's end wakes cx once.** pi-subagents starts a turn of cx's with its completion notice at each helper run's end; it is silent only for its own quiet schedules, which this road does not use. Where cx writes a line, it is drawn in the chat; where it writes nothing, pi-subagents asks again, and two notices are drawn. Nothing in this package silences it.
- **A task whose last run has not finished is not started again.** cx-subagents keeps one occurrence of a task at a time: a due time that meets the task's own earlier run, waiting or at work, starts nothing and says nothing new. The scheduler still records a run then.
- **A named task's runs are its helper's.** For a task run in a helper, the scheduler's record of a run says it handed the prompt over, never that the run was done, and pi-task-scheduler can record nothing else (a run is `success` once its runner returns, `error` only where it throws: `dist/index.js:288-302`, `:310-325`; its runner, `dist/extension.js:60-64`, does not wait). So the card's `runs` for such a task are the runs its helper ended, as cx-subagents said them (`done` as done, `paused` as paused, any other end as failed, at its end), then the one waiting or at work as running, the newest 25; the scheduler's records are not drawn. They are read back at each session start from the cards the package wrote, so a reload keeps them; a task whose helper was never heard from draws no runs. A task changed from a `helper:` task to a plain one is drawn from the scheduler's record from then on, including the handoffs made while it was named.
- **The scheduler records the run** as it does any: `success` once it has handed the prompt over, whatever the helper then does, so its `last` says the run was handed over, not that the helper did it.
- **What the helper did, on the card.** cx-subagents says on the bus how each job stands, under the task's id (`cx-subagents:run:v1:state`), and the card carries the last it said as `helper`, beside the scheduler's `last`, rewritten at each:
  - `{ "state": "waiting", "since" }`: in the helper's line since the run came due; a run due again while it waits keeps its time;
  - `{ "state": "running", "started" }`: the helper took it at `started`;
  - `{ "state": "<end>", "started", "ended" }`: its run ended, `done`, `failed`, `stopped`, `paused` or `timeout`;
  - `{ "state": "not-started", "at" }`: cx-subagents dropped it (pi-subagents refused it, or its status could not be read), and told cx.
  - No `helper`: nothing was heard in this conversation since its start, or the task names no helper. What was heard is kept in memory, and goes at a reload, as the line itself does.
  - ▶ on a named task whose helper is busy puts that run in the same line, and the card says so the same way.
- **A time missed** while cx's computer is off or the conversation is closed is not run later: the scheduler goes on from its next time.

## What the seller meets, as facts

- Closing a task prints pi-task-scheduler's own English line 「Disabled: <name>」 in the chat for 8 s.
- All four of the scheduler's notices, 「Disabled」, 「Enabled」, 「Triggered」 and 「Deleted」, are English on a Chinese page, and the delete one prints the task's id, not its name.
- A run that comes while the chat is held, its model gone until the seller picks one, is dropped, and the scheduler records it as run: a once-only task is then spent.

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
- `test/board.pi.test.ts` runs pi 1.8.0 in-process on pi-ai's faux provider, with no vendor called. It loads the scheduler the box installs (a development dependency) and this extension, and checks each key's `/cron` words, as the board's `command` hands them to pi, against the scheduler's own file.
- `test/page.dom.test.ts` loads the page in happy-dom, with the board's bridge stood in for.
- `test/run-notice.test.ts` covers the run's match on fixture task files.
- `test/run-notice.pi.test.ts` runs a scheduled run through the real scheduler in-process: it reaches cx as the notice, the same words typed stay the seller's, and a helper's process is left alone. A run whose prompt names a helper goes, by ▶'s `/cron run`, to a stand-in for cx-subagents on the bus, with its task and no request or notice of cx's; without the stand-in it goes to cx whole; the same words sent otherwise ask no helper. The helper's own start is cx-subagents' to test.
- `test/rig/serve.ts` draws the page in a browser as the board does (`npm run rig`, then <http://127.0.0.1:9612/?scene=both>). The page gets the root's theme and language marks, the platform's theme values (`test/rig/theme.json`, copied from comchatx `src/web/site/theme.css` for the names `THEME_VALUES` hands a page), a stand-in for the board's bridge, and the kit from `@comchatx/cx-board` (a development dependency). The bridge reads canned cards and answers each command after `delay` ms (`/page?scene=…&lang=zh|en&theme=light|dark&delay=…`). `/?scene=` shows one scene at 384, 288 and 390 px, in both languages and both themes. Its scenes are `both`, `ask`, `stopped` (■ and 停止 pressed, the card written killed), `refused` (■ and 停止 pressed, answered as handled with no card written: after 10 s ■ is back), `waiting` and `plain`.
- `test/stills.chrome.test.ts` writes one PNG a scene into the folder `RIG_STILLS` names, in a headless Chrome (`test/chrome.ts`, borrowed from `@comchatx/cx-subagents`). Without `RIG_STILLS` it is skipped, so `npm test` opens no browser. None of `test/` is in the tarball: `files` names only `extensions`, `page`, `skills`, `prompts` and the Chinese README.
- `test/board-cards.test.ts` also reads a prompt's helper line: the runner, the name from the task, and the lines that do not name one.

## Release

A `v*` tag whose name is the version publishes by npm's trusted publishing (`.github/workflows/release.yml`).
