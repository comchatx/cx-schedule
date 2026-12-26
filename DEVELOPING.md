# Developing cx-schedule

What a seller reads is `README.md`, which npm and the Plugins page show. This page is for whoever works on the package. What the package does is in its code, beside the code that does it, and in its tests.

## Placing a part

`comchatx.parts` hands out two elements, which the platform defines on a page of any package that names `@comchatx/cx-schedule` in its `builds`, required or optional:

- `<cx-schedule-tasks runner="<helper>">`: that helper's scheduled tasks (`page/task-row.js`).
- `<cx-schedule-commands runner="<helper>">`: that helper's background commands (`page/command-row.js`), from the cards `@comchatx/cx-background` writes.

Each draws its rows as the 后台任务 page does. With no `runner` it draws every one; `fit="card"` fits it to a helper's card. What the placing package must do:

- **Declare the commands the keys call**, in its own `board.commands`: `cron` for the tasks; `bg` and `cx-background` for the commands. A key whose command is not declared draws main's 「没有成功，请重试。」 and the row stays as it was.
- **Draw the heading, the loading shape and the empty line itself.** Until its first read, and with nothing to list, an element is empty; so it is where this package is not installed, is switched off, or is older than the part (tasks 0.12.0, commands 0.13.0).
- **Leave `.tk-*` and the `--helper-*` colours to the rows.** Their rules are written once for the document. Two elements on one page that draw the same card draw two rows with one id.
- **Count the reads.** The platform lets a page have 32 asks out at once and refuses the rest `busy`; an element asks for all of its kind's cards together, and again three seconds after a refusal. On a tab with more than 32 cards some may stay undrawn.

Over a helper's tasks the element draws by itself the line that they run only while cx's computer is on, from the board's `context.autoOff` and `cxBoard.computer()`; the placing page says nothing of it.

A missed run's reason, 当时 cx 的电脑关着, is told from when cx closed and when the computer next started, so it is untrue in one case: cx closes by itself, the computer stays on, a run falls due in those minutes, and the computer then stops before cx opens again.

A page that carries the task row in its own script instead (cx Helpers) fills its region with `scripts/fill-task-row.mjs <page> --from <task-row.js>`.

## Develop

```bash
npm ci
npm run typecheck
npm test
npm run fill   # after a change to page/task-row.js or page/command-row.js: writes both into page/tasks.html
npm run rig    # the page in a browser, as the board draws it: http://127.0.0.1:9612/?scene=both
```

- pi and the scheduler run in-process on a scripted model; no vendor is called.
- `test/*.chrome.test.ts` open a headless Chrome. `RIG_STILLS=<folder>` makes `test/stills.chrome.test.ts` write one PNG a scene there; without it that file is skipped.

## Release

A `v*` tag whose name is the version publishes by npm's trusted publishing (`.github/workflows/release.yml`).
