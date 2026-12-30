# Changelog

## 0.19.0

- A helper makes, lists, changes, runs and deletes its own scheduled tasks, with the same scheduler cx has. A task a helper makes runs as that helper, and stays when the helper's work ends. A helper sees its own tasks only; cx sees all, as before. A helper whose name begins with `_` or `-` can have no task of its own. Until now a helper was refused and cx made the task for it.
- The scheduler, `@amaster.ai/pi-task-scheduler` 0.1.50, comes with this package. Where it is also installed as a plugin of its own, that one goes on alone until cx's computer next starts or reloads, and a helper is refused until then as before; its entry leaves the list of installed plugins. Where it was switched off there, it stays off and no task runs.
- Tasks that are there keep their file, ids and times.

## 0.18.0

- The 后台任务 / Background tasks page no longer carries its own copy of the task row and the command row: the board hands it both. It looks as before and is about a quarter lighter.

## 0.17.0

- Where cx's computer may go off by itself before a run, one line over the tasks says that they run only while it is on, with the time set at 自动关机 / Switch off when idle: 「定时任务只在 cx 的电脑开着时运行。 自动关机 10 分钟 ›」. A press opens the window of cx's computer, where that is changed. The line goes once the task has missed a run. A task that repeats within that time keeps the computer on by itself and brings no line. It stands on the 后台任务 page and wherever a page places the tasks.
- A run missed because cx's computer was off says so in the task's runs: 当时 cx 的电脑关着 / cx's computer was off. Where that is not known it says 没有运行 / Missed alone, as before. ⊖ and its time in the task's row open the runs, as the task's name does.
- A next run whose time has passed is no longer shown as the next one while the computer is off.
- An app that does not tell the page when the computer goes off draws neither the line nor the reason.

## 0.16.0

- A task whose time passed while cx's computer was off shows ⊖ and that time where its last run stands, until its next run; its runs list the time with 没有运行 / Missed. A `once` task that missed its time showed nothing, or 失败 / Failed. The run is still not made up.
- A run of cx's own that was cut off as cx's computer went off is kept in the task's runs as 已停止 / Stopped, with its time. It was left out.
- The answers of the `scheduler_*` tools give a task's next run in the seller's time zone, with its offset. They gave it in UTC.
- A task's row leaves out a time that no words say, such as `0 0-7,20-23 23,24 12 *`; its next run says when. It showed the expression. An interval of whole minutes, or of days, is said in words too: 每 90 分钟 / Every 90 minutes.
- With cx's computer off, the rows of tasks and commands no longer ask for their tab every three seconds: they read it again once the board says that files changed, which it does when the computer comes on. All the rows' parts on a page now share one reading; each asked for itself.

## 0.15.1

- When cx makes a scheduled task of any kind, the answer it gets says that the task runs only while cx's computer is on, that a run missed is not made up, and when the computer switches itself off; for an `interval`, also that its count begins anew whenever its scheduler loads it. The list of tasks says it too, once.
- The skill says that a scheduler belongs to one person's session and loads that session's tasks when it starts. It said that every start of cx's computer loads every task.

## 0.15.0

- A task whose helper is paused shows no next run and no ▶, on 后台任务 and on the helper's card; the switch stays as it is. It needs cx-subagents 0.23.0.
- `<cx-schedule-commands fit="card">` draws the commands that still run: one that has ended is on 后台任务 alone.
- A part whose last row left hands the keyboard to the control its page names, by the element's `none`.

## 0.14.1

- A task's row says more schedules in words: 每 3 分钟 / Every 3 minutes, 每分钟 / Every minute, 每 2 小时 / Every 2 hours, and chosen weekdays, 每周一、三 08:30 / Every Monday and Wednesday at 08:30. A step that does not divide the hour or the day, and any other schedule, stays as stored. A line too long for a narrow card wraps.
- The skill calls cx's computer that, and no longer "the box", and says that it is in the cloud and not the seller's own.
- The skill says that a `cron` or `interval` task has no end of its own, and that a helper cannot switch a task off.

## 0.14.0

- A task its helper runs is drawn 正在运行 from when it comes due, as cx-subagents 0.22.0 puts the work into the helper at once: 排队中 / "Queued" is gone. What an older cx-subagents says as `waiting` is drawn the same.
- A run the seller stopped reads 已停止 / Stopped with its own mark, and no longer 失败 / Failed. Runs already listed as failed stay so.
- Rows taken off a page read nothing more; put back, they are read again.

## 0.13.1

- 后台任务 shows every scheduled task and background command. With more than 32 of them, the rest did not show, scheduled tasks first; the tasks themselves ran as before.
- A task keeps showing its last result when its helper is paused.

## 0.13.0

- `@comchatx/cx-board` is required (`comchatx.builds`): installing 定时任务 installs 看板 with it, since its page stands on the board.
- The 后台命令 rows are the part `cx-schedule-commands`, `page/command-row.js`, beside `cx-schedule-tasks`: `<cx-schedule-commands runner="<helper>">` on another package's page draws that helper's background commands. The 后台任务 page places it too, and is drawn as before.
- A background command a helper started, as cx-background 0.3.0 writes it, is listed with the helper's face before it. Its ■ calls `/cx-background stop`, since the helper's jobs are numbered in its own pi.
- Deleting a task whose maker left the organisation asks 「删除“{name}”？此操作无法撤销。」 / "Delete “{name}”? This can't be undone.", without the words about past runs.
- The skill says `success` is when the timer hands a task over, and that its card says when cx finished. DEVELOPING keeps how to place a part, how to run the tests and how to release.
- In a helper's own pi, the `scheduler_*` tools are refused with what is so. Before, `scheduler_create` there answered that it worked and the task never ran, since its timer ended with the helper's work. The helper is told that cx can make the task, and that its first line `helper: <name>` makes it the helper's.

## 0.12.0

- The task row's host moves from the page into `page/task-row.js` as `window.cxTaskRows`: reading the tab, each row's state, a task's presses and their refusals. The 后台任务 page draws through it and is drawn as before.
- The rows are handed out as the part `cx-schedule-tasks` (`comchatx.parts`): `<cx-schedule-tasks runner="<helper>">` on another package's page draws that helper's tasks.
- DEVELOPING says the part (where its page cannot read the tab or call `cron`, and which of its styles are its own), the 32 asks a page's frame has out, and what the due event leaves.

## 0.11.0

- A run of a task whose prompt's first line is `helper: <name>` is said due on this package's own event, `cx-schedule:due:v1` `{ version: 1, key, prompt, name? }`, and a package that runs helpers takes it by setting `taken`. Before, it was sent as `cx-subagents:run:v1`. cx Helpers 0.19.0 and later takes it; with an older cx Helpers nothing does, and the task runs as cx's turn until cx Helpers is updated.
- The task's row hears its helper's runs and faces on `cx-schedule:run:v1:state` alone, the helper named by `by`.
- The manifest no longer names cx Helpers as an optional build.
- The skill says the `helper:` line as a fact of a task, and names no plugin and no event.

## 0.10.9

- The skill says what a task whose prompt's first line is `helper: <name>` does: where cx-subagents is installed each run goes to that helper as its job with no turn of cx's, and without it to cx as any run; the task's row draws the helper's runs; and a run the helper could not start is drawn failed while the task stays on.

## 0.10.8

- A scheduled task that hands its work to a helper now gives the helper the task's own name, so the job is titled with it in the helper's list, as on the task's card. Before, the job was titled with the first line of the task's instructions. Jobs finished before keep their titles.
- The skill says an `interval` task begins anew each time the scheduler loads, what a `cron` schedule can and cannot write, and how a standing interval moves to the clock with `scheduler_update`.

## 0.10.7

- A scheduled task cx runs itself shows 「正在运行」 / "Running now" from the moment it comes due until cx has answered it, then 「已完成」 / "Done" at the time cx finished. Before, a task that came due while cx was answering something else showed done at once, before cx had begun it. An answer that ends in an error, or that you stop, shows 「失败」 / "Failed".
- A task cx runs itself is not started again while its last run is still waiting for cx or being answered: that time is passed over, as one that comes while cx's computer is off is. Before, a task due every ten minutes behind an hour of other work was answered six times.

## 0.10.6

- A switch, a delete, a run or a move that did not go through puts its row back at once as the last whole read of the tab had it, without waiting for another read: a board that refused the press and cannot be read either no longer leaves the row drawn as if the press had gone through (a switch drawn off, a ring where × stood) while the task stays as it was. A press that went through waits for the read after it, as before.
- Such a press prints 「没有成功，请重试。」 / "That did not go through. Try again." under its row, in the form of the road's failure line, said once as an alert; the row's next press or the next whole read takes it away. Before, only a screen reader heard it.

## 0.10.5

- The README's English says "task" for what cx keeps on a schedule, as its Chinese says 定时任务, and its sentence on when tasks run opens "Scheduled tasks run only while cx's computer is on".
- A scheduler lock this conversation's pi left in the tree before the computer started is removed at session start: a pid reused in the new life by another live process kept the scheduler in standby, so no task of the conversation ran and ▶ ran nothing.
- A read of the tab that fails, its list or any card it needs, is tried again 3 s later, one try at a time, until a read is whole; a page whose last read was whole reads nothing. A row stayed on with ▶ after an off once the one read after the board's copy changed was refused, a task whose card was refused once on opening the page stayed away, and a page drawn anew while the list was refused stayed loading. Where the timer fired while a long read went on to succeed, one more list starts at that read's end, queued behind it, and then nothing: no two reads at once, and nothing old drawn.

## 0.10.4

- On the organisation's board, a task whose maker is no longer among the members the board names is drawn off, with no ▶ and no switch, whatever its card says; × stays. A maker invited back has their tasks drawn as their cards say again.
- A list of the tab that cannot be read keeps the 后台任务 page's rows as drawn, each press out still over its card, until a read succeeds: an answered row was dropped and, with none left, the empty line shown.

## 0.10.3

- Every press on a task's row sends its scheduler command at the press itself, another press of the same row out or not, and no press sends `/cx-schedule sync`: it read the scheduler's file before the command's save and could write the old side back; the cards follow the package's watch of the scheduler's folder. The board refuses a command a page makes more than a few seconds after a press, so a press kept waiting behind a slow answer, or a sync sent after one, was never sent: an on pressed while an off was out was lost, and a ▶ pressed after them was drawn running and never asked. pi runs a row's commands in the order they come. The row is drawn with each press out over its card until the read after its answer, and has no ▶ while a switch press is out: a run asked before the on is saved is skipped by the scheduler. The 后台任务 page reads its tab one read at a time, a read asked meanwhile shared as the one after it: two answers a millisecond apart could set two presses' reads cutting each other off without end, and ▶ never came back. A task being deleted or moved takes no other press. The 帮手 card's rows, drawn by the same module, do the same.
- The README says where Switch off when idle (自动关机) is set: on cx's computer card.

## 0.10.2

- A press's answer is its scheduler command's: a `/cx-schedule sync` refused or cut off after a `/cron` that pi took no longer fails the press or says it did not go through, and the row is drawn as the next read finds it.
- After every answer, granted or refused, a row's task is read again before anything more is sent, and that read decides: a switch press waiting is sent where the task does not stand so already, and finished without a send where it does. A refused press no longer drops what waits behind it; only a task gone meanwhile does. Switched off, and on again a few seconds later while the off is out, a task ends on, its next run drawn, also where the off's sync is refused or the off is answered refused after pi took it. The 帮手 card's rows, drawn by the same module, do the same.

## 0.10.1

- A press on a task's switch, ▶ or × while an earlier press of the same task is still being answered is no longer lost: each row keeps its presses in the order pressed and sends them one at a time, each once the one before is answered and the row read again. Switched off and on and then run before the first answer, a task is turned off, on and run, in that order. Switch presses waiting side by side count as the last of them, and nothing is sent where the task already stands so; a press refused, or a task gone meanwhile, drops the rest of that row's presses. Each row's presses are its own. The 帮手 card's rows, drawn by the same module, do the same.

## 0.10.0

- Each row on the 后台任务 page draws the face of who runs the task before its name: cx's own figure for a task cx runs, a helper's figure in its face's two colours for a task a helper runs, named on hover and for a screen reader. A helper's face comes from cx-subagents' report of its title and face, written on the task's own card (`who`); a task whose helper no report has named draws none. A helper's card on the 帮手 page draws none on its 定时任务 rows.
- `page/task-row.js` holds the helpers' colours and the pair a face's number takes, once for both pages; it hands them to the 帮手 card as `pair` and `token`.

## 0.9.0

- The rows keep the places they had when the page was opened: a task switched off or on, by the pointer or the keyboard, stays where it is while the page is open, so a second press at the same place is the same task's. A task that comes is put after them. A row whose switch was pressed keeps its height until the page is next opened, so the rows under it do not rise.
- A task whose prompt's first line is `helper: <agent>` runs in that helper, the rest its task: the run goes to `@comchatx/cx-subagents` on the session's bus, with the task's id as its key, and no turn of cx's. A run that meets its helper busy waits in cx-subagents' line. Without cx-subagents it goes to cx as any run. The run's end wakes cx once, as any helper's does.
- Each card carries `runner`, the helper's agent or `cx`, and for a task run in a named helper `helper`: `waiting` since it came due, `running` since its start, its run's end with its start and end, or `not-started`, as cx-subagents says it under the task's id. The scheduler's `last` says only that the run was handed over. The page draws a waiting or working run as a run not yet ended, not ✓, in the row and in the newest of its runs; at the helper's end ✓, or failed where it failed or was stopped; a paused run with no last result in the row and 已暂停 in its runs; all in the looks the page already has. It draws no runner yet. A task with no name is named by its task's first line, not by the helper line.
- A task whose last run in its helper has not finished is not started again; the README says so in one line. A named task's runs on its card are its helper's: the runs it ended and the one at work, read back from the cards at each start. The scheduler's records of such a task, which say only that a run was handed over, are not drawn: its card carries no `last` of the scheduler's, and its row is drawn from its helper's runs, after a reload too.
- `comchatx.builds` names `@comchatx/cx-subagents` as optional.
- A scheduled task's row is one module, `page/task-row.js`, filled into the page's script by `npm run fill` and shipped with `scripts/fill-task-row.mjs`; cx Helpers draws a helper's 定时任务 with the same module, fitted to its card, and reads a card's id and runner with `readCard`. The page draws as before.
- DEVELOPING says what the seller meets: the scheduler's English notices, a run dropped while the chat is held, and a missed time not run later.
- The tests run on pi 1.8.0.
- A named task's run waiting in its busy helper's line reads 「{time} 排队中」 / "Queued · {time}" behind the dashed ring in 「上次」, and heads the expanded runs; the row has no ▶ until the helper takes it. It was drawn at work.
- Under reduced motion the page's ring stands; it turned slower.
- Until its first read of the tab answers, the page draws a row's shape, breathing, with 正在加载 / Loading for a screen reader, never the empty line 后台任务会显示在这里。.

## 0.8.2

- The page lists the background commands `@comchatx/cx-background` writes in the tab, under the scheduled tasks, as the signed sheet draws them: the heading 后台命令 / Background commands with the count; each command as cx wrote it, its start with its mark (running, done, failed, stopped), and how long. ■ stops a running one after a question, by pi-background's own `/bg kill`; × removes an ended one, by cx-background's own `/cx-background remove`. With no command card the list is not drawn.
- While a key's command is out, Delete, Move to organisation board and a command's × show the page's ring and take no second press.
- A command's ■ and × wait on its card, not on pi's answer: the row shows the ring until a read finds the card ended (■) or gone (×), then draws and says what the card holds; after 10 s with the card unchanged, the row is as it was and the page says 「没有成功，请重试。」.
- The page names its language as it loads: an English page no longer first declares Chinese.

## 0.8.1

- The package's own command, which the page calls for `sync` and `move`, is named `cx-schedule`; it was `cx-background`, which `@comchatx/cx-background` also registers. With both installed, pi listed the two as `cx-background:1` and `cx-background:2`, and the platform, which runs a page's command by the name pi lists, refused the page's `sync` and `move`: after ▶, the switch or ×, the page said the press did not go through, and a move to the organisation's board did not happen. `comchatx.board.commands` adds `cx-schedule`.

## 0.8.0

- The tab's folder is `background-tasks`, a plain name in no interface language, in place of `后台任务`: on the person's board and the organisation's, and in the tab's address. The seller still reads it as 后台任务 / Background tasks.
- At each session start, before the cards are written, the person's old tab and the organisation's are taken into the new one. Each file is linked in under its own name before it leaves the old folder, keeping its name, its time and its bytes; a name the tab holds already is not written over, and other bytes come in as `-2`. The cards are then written as the task file stands, so a card of a task that is gone, or one that came in under a second name, is removed as before; a file of the seller's stays. An old folder left empty is removed, and nothing records that the step ran.

## 0.7.0

- `/cx-background move <id>` gives a task to the organisation's board: its card is written there with `owner` first, and only then does the person's own card go and `Moved:` get said; a board that does not take the card refuses the move. The mirror removes there only its own person's cards.
- A card with `owner` is drawn only on the organisation's board.
- A maker the board names with no display name is named on the mark by its letter.
- On one's own 后台任务, in an organisation, the move key 「移到组织看板」 before ▶. On the organisation's, each row has its maker's letter 「由{name}创建」, and ▶, the switch and × send `{ person: owner }`.

## 0.6.1

- A press answered no longer draws its row as it stood before the press, the switch on again after a task was switched off. After the scheduler's command, the page calls the package's new `/cx-background sync`, which writes the tab's cards and answers once they stand; the page then reads the tab once and draws it, the row's keys live.

## 0.6.0

- A card carries the task's runs, `runs: [{ status, at }]`, from the scheduler's `runHistory` (at most 25): each run's result, each pause and each resume, with when it began.
- On the 后台任务 page a task's name shows its runs under the row, the newest first: five, then up to 25 at 「显示更多」.
- × after the switch deletes a task after the question 「删除“{name}”？其运行记录会一并删除。此操作无法撤销。」, by the scheduler's own `/cron delete <id>`.

## 0.5.3

- The skill says what pi-task-scheduler 0.1.45 does with a once-task whose time passed while the box slept: it turns the task off and marks it `error`, its `lastError` ending "is in the past". It said the task was not marked `error`.

## 0.5.2

- Templates the Plugins page draws under Try it: `weekly-review`, `stock-watch` in `prompts/`, each one task in the seller's words, its Chinese in `comchatx.prompts`.

## 0.5.1

- The README says where the setting is that keeps cx's computer on: Switch off when idle set to Never, on cx's computer card.

## 0.5.0

- A scheduled run reaches cx as the package's notice, headed 定时任务 (Scheduled tasks) by `comchatx.notices`, in place of a message in the seller's name.
  - A new extension, `extensions/run-notice.ts`, takes the scheduler's message at pi's `input`. It does so only for an extension's message whose words are the prompt of a task of this conversation that the task file shows as handing its prompt over now.
  - It sends the prompt again as `customType: "cx-schedule.run"`, which starts cx's turn as before.
  - Words the seller types are never taken.

## 0.4.0

- The board gains the tab 后台任务 (Background tasks), the package's page `page/tasks.html`. It lists the scheduled tasks of the conversation that is open under 定时任务, one row each, with:
  - the task's name, else its prompt's first line;
  - how often, in the short forms, any other schedule as stored;
  - the last run, ✓ or ✗ with its time;
  - the next run;
  - a run-now key and an on/off switch.
- A new extension, `extensions/board-cards.ts`, writes one card a task in that tab from the one task file this conversation's scheduler holds, and writes it again when the file changes. It reads no other task file and keeps no record of its own.
- The page's run-now key and switch call the scheduler's own `/cron run`, `/cron enable` and `/cron disable` through the board's `cxBoard.command`, which runs them on the seller's pi with no message and nothing in the chat. The package declares `comchatx.board.commands: ["cron", "bg", "cx-background"]`.
  - A refused call says main's line 「没有成功，请重试。」; a handled one says nothing, and the card follows the file.
  - On a board without `cxBoard.command` the cards are drawn without keys.
- `@amaster.ai/pi-shared` is a dependency, pinned to the scheduler's, so the scheduler's directory is read from its own setting.
- The skill says a once-task whose time passed while the box slept loses its next time, and is not marked `error` for the miss.

## 0.3.10

- The pi development dependency and `overrides` follow 1.7.0, the version cx's computer runs.
- The tarball test reads `npm pack --json` as an array or as an object keyed by the package's name.

## 0.3.9

- The skill says a task's time is read in the box's own time zone, which is the seller's, and how to read it, in place of UTC; that a missed time is said nowhere; and what keeps the box awake, in place of `keep_awake`, which nothing reads.

## 0.3.8

- The Chinese README's first paragraph ends 「读取店铺数据的任务，要先连接你的亚马逊店铺。」, and its first example reads 「每天早上 9 点，按站点汇总前一天的订单数和销售额。」.
- `comchatx.skills` gives the skill's line in the chat's `/` list, in both languages: "Tells cx when a scheduled task runs and in which conversation." / 「告诉 cx 定时任务何时运行、在哪个对话里做。」.
- The skill's description says "in the seller's box" in place of "in a ComChatX box".

## 0.3.7

- The tile's mark on the Plugins page is the signed drawing.

## 0.3.6

- The README's first paragraph ends "Jobs that read your store need your Amazon seller account connected." / 「读取店铺数据的任务，要先连上你的亚马逊卖家账户。」 in place of the sentence naming Amazon SP-API (signed on 2026-11-18).
- The README's "What it needs" section goes, its heading with it: the Plugins page draws pi-task-scheduler from `comchatx.builds`.
- The Chinese README's "任务何时运行" reads 「……即你正在使用 cx 时，或在设置里打开「保持开机」之后。」 (signed on 2026-11-15).
- `comchatx.awake` is removed: the platform no longer reads it.

## 0.3.5

- The card's name is the one signed on 2026-11-17: "Scheduled Tasks" on the English page (`comchatx.name`) and 「定时任务」 on the Chinese page (`comchatx.nameZh`).
- The README, in English and Chinese, calls each plugin of ours it names by the card's name signed on 2026-11-17.
- The README names each other plugin it speaks of by the card's name in its own language, a link to that plugin's page on npm, never by the npm name.
