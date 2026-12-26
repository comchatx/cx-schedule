/*
 * One scheduled task's row, as the 后台任务 page draws it: its card read, its name, how often, its last and next run, ▶, the switch, ×
 * after a question, and its runs under it at a press on its name. This file is the one copy: the package's own page and cx Helpers' card
 * (`@comchatx/cx-subagents`, each helper's 定时任务) take it in whole at the region marked `task-row.js` (`scripts/fill-task-row.mjs`), and
 * each repository's tests hold the region to this file. It defines `window.cxTaskRow(host)`, the row, for a page that holds the state
 * and the presses and hands them in; `window.cxTaskRows(…)`, the host that holds them, reads the tab and draws the rows (the package's own
 * page draws through it); and the part `cx-schedule-tasks`, that host in an element another package's page places.
 *
 * `host`: `h(tag, attrs, ...children)` and `icon(...paths)`, the page's own builders; `zh()`; `state`, the page's sets and maps by a card's
 * file (`asking`, `open`, `every`, `calling`, `settling`; `calling` holds each row's presses out, in the order pressed, as `{ press }`;
 * `failed`, where the page has one, each row whose last press did not go through, to whether its line has been said);
 * `keyed()`, whether the board lets the page call a command; `press(one, press)`, the page's press, sent at once and answering, granted
 * or not, once the row has been read again after its answer; `draw()`; `focusOn(one, selector)`; `say(words)`; `page`, the element the rows stand in;
 * `context()`, the board's context; `fit`: "page" for the 后台任务 page's row, "card" for a helper's card (the facts across the row under
 * the name and its keys, the name in two lines, designer correction 8). On a card: `prefix`, put before each key's `data-act`; `level`,
 * the name's heading; `within(one)`, the element the row's block stands in, and `none(one)`, where the keyboard goes once the block's
 * last row left; `movable`, whether the move key may stand (the 后台任务 page's alone).
 */
(() => {
  "use strict";
  const CSS = `
  .tk-row { flex-wrap: wrap; align-items: flex-start; }
  .tk-row[data-state="running"] { border-color: var(--live-edge); }
  .tk-row[data-state="failed"] { border-color: var(--bad-line); }
  /* A press that did not go through, under its row: one line in the form of the road's .road-bad (main's road.css). */
  .tk-bad { flex: 0 0 100%; margin: var(--space-2) 0 0; color: var(--bad); font-size: var(--size-small); line-height: var(--leading-small); }
  .tk-row > .bp-words { gap: var(--space-1); min-width: 0; }
  .tk-name { margin: 0; padding-top: var(--space-1); display: flex; min-width: 0; overflow-wrap: normal; }
  .tk-name > span { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  /* Who runs a task, before its name on the page (designer, tk): cx's figure still and without its hands, 20 × 13.6 px, in cx's colours or
     the helper's face's two. The board hands cx's colours; a helper's are the 帮手 card's, kept here once for both pages. */
  :root, [data-theme="light"] {
    --helper-lake: #2B85AA; --helper-plum: #792F67; --helper-lilac: #9478C4; --helper-cobalt: #274893; --helper-jade: #0D844C; --helper-rust: #6F2A00; --helper-mauve: #846375; --helper-rose: #C1628A; --helper-olive: #848F1E;
  }
  [data-theme="dark"] {
    --helper-lake: #66B6DB; --helper-plum: #AF609A; --helper-lilac: #C0AAEC; --helper-cobalt: #5077CA; --helper-jade: #72D699; --helper-rust: #B66946; --helper-mauve: #A7919C; --helper-rose: #FF99C2; --helper-olive: #A2AE44;
  }
  .tk-who { flex: none; display: inline-block; height: var(--size-small); aspect-ratio: 113 / 77; align-self: center; margin-inline-end: var(--space-2); }
  .tk-who > svg { display: block; width: 100%; height: 100%; }
  /* The pair is resolved on the mark (--a, --b, either of which may be cx's own colour) and taken by its figure, as the 帮手 card's
     face holds it: set on the same element, cx's colours and the pair would each name the other. */
  .tk-who[data-who="helper"] > svg { --cx-forest: var(--a); --cx-forest-shade: var(--a); --cx-sand: var(--b); --cx-sand-shade: var(--b); }
  .tk-facts { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-1) var(--space-5); margin: 0; font-variant-numeric: tabular-nums; }
  .tk-facts:empty { display: none; }
  .tk-facts > .tk-end { margin-inline-start: auto; }
  .tk-fact { display: inline-flex; align-items: center; gap: var(--space-2); white-space: nowrap; }
  .tk-fact[data-step="todo"], .tk-fact[data-step="now"], .tk-age[data-since] { color: var(--ink); }
  .tk-mark { flex: none; display: inline-flex; align-items: center; justify-content: center; width: var(--size-small); height: var(--size-small); }
  .tk-mark > svg { display: block; width: var(--size-small); height: var(--size-small); }
  .tk-mark[data-step="done"] { color: var(--quiet); }
  .tk-mark[data-step="failed"] { color: var(--bad); }
  .tk-mark[data-step="todo"], .tk-mark[data-step="stopped"] { color: var(--edge); }
  .tk-keys { flex: none; display: flex; align-items: center; gap: var(--space-1); margin-inline-end: calc(var(--space-2) * -1); }
  .tk-slot { flex: none; width: var(--space-7); height: var(--space-7); }
  .tk-row :is(button):focus-visible { outline: 2px solid var(--act); outline-offset: 2px; }
  .tk-switch { flex: none; display: inline-flex; align-items: center; min-height: var(--space-7); padding: 0 var(--space-2); border: none; background: none; cursor: pointer; }
  .tk-switch > i { position: relative; display: block; width: 2rem; height: 1.15rem; border: 1px solid var(--edge); border-radius: var(--radius-round); background: var(--wash); }
  .tk-switch > i::after { content: ""; position: absolute; top: 1px; left: 1px; width: calc(1.15rem - 4px); height: calc(1.15rem - 4px); border-radius: var(--radius-round); background: var(--quiet); }
  .tk-switch[aria-checked="true"] > i { border-color: var(--act); background: var(--act); }
  .tk-switch[aria-checked="true"] > i::after { left: calc(100% - 1.15rem + 3px); background: var(--act-ink); }
  .tk-switch:focus-visible { outline: 2px solid var(--act); outline-offset: 2px; border-radius: var(--radius-round); }
  .tk-switch:hover:not(:disabled) { background: none; }
  .tk-switch:disabled { cursor: default; }
  .tk-switch:disabled > i { opacity: 0.45; }
  .tk-person { flex: none; display: inline-grid; place-items: center; width: calc(var(--size-small) + var(--space-3)); height: calc(var(--size-small) + var(--space-3)); margin-inline: var(--space-2); border-radius: var(--radius-round); background: var(--ink); color: var(--raised); font-size: var(--size-caption); font-weight: var(--weight-strong); line-height: 1; }
  .tk-org { flex: none; display: grid; place-items: center; width: 18px; height: 18px; border-radius: var(--radius-small); background: currentColor; font-size: var(--size-caption); font-weight: var(--weight-strong); line-height: 1; }
  .tk-org > span { color: var(--raised); }
  .tk-row > .hc-ask { flex: 1 0 100%; }
  .tk-name.tk-named { overflow: visible; padding-top: 0; }
  .tk-open { display: block; width: calc(100% + 2 * var(--space-2)); margin: 0 calc(var(--space-2) * -1); padding: var(--space-1) var(--space-2); border: none; border-radius: var(--radius); background: none; color: inherit; font: inherit; text-align: start; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; cursor: pointer; }
  .tk-open:hover { background: var(--float-hover); }
  .tk-runs { flex: 1 0 100%; display: flex; flex-direction: column; gap: var(--space-2); margin: 0; padding: 0; list-style: none; color: var(--quiet); font-size: var(--size-small); line-height: var(--leading-small); font-variant-numeric: tabular-nums; }
  .tk-runs > li { display: flex; align-items: center; gap: var(--space-2); }
  .tk-runs > li:focus { outline: none; }
  .tk-runs > .tk-more { margin-top: var(--space-1); }
  /* A press that opens the window of cx's computer, in the form of that window's own rows (main's .cw-row-link), a quiet › at its end:
     the line over the tasks (its words and the switch's value), and a missed run in the list of runs. */
  .tk-awake, .tk-run-open { box-sizing: border-box; display: flex; align-items: center; padding: var(--space-1) var(--space-2); border: none; border-radius: var(--radius); background: none; color: inherit; font: inherit; text-align: start; }
  .tk-awake { justify-content: space-between; gap: var(--space-2) var(--space-4); width: calc(100% + 2 * var(--space-2)); margin: 0 calc(var(--space-2) * -1); color: var(--quiet); font-size: var(--size-small); line-height: var(--leading-small); }
  .tk-awake > :first-child { flex: 1; min-width: 0; text-wrap: balance; }
  .tk-awake > :last-child { flex: none; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .tk-runs > li > .tk-run-open { flex: 1; gap: var(--space-2); min-width: 0; margin: calc(var(--space-1) * -1) calc(var(--space-2) * -1); }
  .tk-run-open > :last-child { margin-inline-start: auto; }
  button:is(.tk-awake, .tk-run-open) { cursor: pointer; }
  button:is(.tk-awake, .tk-run-open):hover { background: var(--float-hover); }
  button:is(.tk-awake, .tk-run-open):focus-visible { outline: 2px solid var(--act); outline-offset: 2px; }
  /* On a helper's card (designer correction 8, after Home Assistant's automations list): the name and its keys on the first line, the
     name in two lines before it is cut; the facts across the whole row under them, breaking between two facts only, every line from the
     name's edge, the next run at the line's end where it fits; the question and the runs after. */
  .tk-row[data-fit="card"] > .tk-facts { order: 1; flex: 1 0 100%; justify-content: space-between; margin-top: calc(var(--space-1) - var(--space-4)); }
  .tk-row[data-fit="card"] > .hc-ask, .tk-row[data-fit="card"] > .tk-runs { order: 2; }
  .tk-row[data-fit="card"] > .tk-facts > .tk-end { margin-inline-start: 0; }
  .tk-was { display: inline-flex; flex-wrap: wrap; align-items: center; gap: var(--space-1) var(--space-5); min-width: 0; }
  .tk-pair { display: inline-flex; align-items: center; gap: var(--space-5); white-space: nowrap; }
  .tk-row[data-fit="card"] .tk-open { white-space: normal; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; }
  `;

  /**
   * The row's lines, by language, as the signed 后台任务 page has them. A schedule's words are Claude's for its list (Once with 飞书's 不重复
   * for its Chinese, 明天); a time is main's row time (days.ts `rowTime`); a span and a key are the signed helper card's; a press that did
   * not go through says main's own line (`pl.toastNotDone`). A delete's words and a task's runs are the signed sheet's, after Claude's for
   * its scheduled tasks.
   */
  const WORDS = {
    zh: {
      seconds: (n) => `${n} 秒`, minutes: (n) => `${n} 分钟`, hoursMinutes: (hr, m) => `${hr} 小时 ${m} 分钟`,
      schedule: "定时任务",
      hourly: "每小时", daily: (t) => `每天 ${t}`, weekly: (day, t) => `每${day} ${t}`, weekdays: (t) => `工作日 ${t}`, everyHours: (n) => `每 ${n} 小时`, everyMinutes: (n) => `每 ${n} 分钟`, everyMinute: "每分钟", dayList: (days) => days.map((day, n) => (n === 0 ? day : day.slice(1))).join("、"), once: "不重复",
      dayNames: ["周日", "周一", "周二", "周三", "周四", "周五", "周六"],
      step: { todo: "下次运行", now: "正在运行", done: "已完成", failed: "失败", stopped: "已停止" },
      ran: (t) => `已运行 ${t}`,
      named: (words, name) => `${words}“${name}”`,
      move: "移到组织看板", moved: "已移到组织看板",
      // A Chinese name joined without spaces, any other with one each side, as main writes a name into a line.
      madeBy: (name) => (/^[一-鿿]/.test(name) ? `由${name}创建` : `由 ${name} 创建`),
      run: "立即运行", del: "删除", cancel: "取消",
      delAsk: (name) => `删除“${name}”？其运行记录会一并删除。此操作无法撤销。`, delAskLeft: (name) => `删除“${name}”？此操作无法撤销。`, deleted: "已删除定时任务",
      runs: "运行记录", noRuns: "暂无运行记录", more: "显示更多",
      did: { success: "已完成", error: "失败", stopped: "已停止", missed: "没有运行", running: "正在运行", paused: "已暂停", resumed: "已恢复" }, didAt: (how, when) => `${when} ${how}`,
      yesterday: "昨天", tomorrow: "明天",
      onlyOn: "定时任务只在 cx 的电脑开着时运行。", autoOff: "自动关机", hours: (n) => `${n} 小时`, wasOff: "当时 cx 的电脑关着",
      notDone: "没有成功，请重试。",
    },
    en: {
      seconds: (n) => `${n} sec`, minutes: (n) => `${n} min`, hoursMinutes: (hr, m) => `${hr} hr ${m} min`,
      schedule: "Scheduled tasks",
      hourly: "Hourly", daily: (t) => `Daily at ${t}`, weekly: (day, t) => `Every ${day} at ${t}`, weekdays: (t) => `Weekdays at ${t}`, everyHours: (n) => `Every ${n} hours`, everyMinutes: (n) => `Every ${n} minutes`, everyMinute: "Every minute", dayList: (days) => new Intl.ListFormat("en-GB").format(days), once: "Once",
      dayNames: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
      step: { todo: "Next run", now: "Running now", done: "Done", failed: "Failed", stopped: "Stopped" },
      ran: (t) => `Running for ${t}`,
      named: (words, name) => `${words} “${name}”`,
      move: "Move to organisation board", moved: "Moved to organisation board", madeBy: (name) => `Created by ${name}`,
      run: "Run now", del: "Delete", cancel: "Cancel",
      delAsk: (name) => `Delete “${name}”? Its past runs will be deleted. This can't be undone.`, delAskLeft: (name) => `Delete “${name}”? This can't be undone.`, deleted: "Scheduled task deleted",
      runs: "Runs", noRuns: "No runs yet", more: "Show more",
      did: { success: "Done", error: "Failed", stopped: "Stopped", missed: "Missed", running: "Running now", paused: "Paused", resumed: "Resumed" }, didAt: (how, when) => `${how} · ${when}`,
      yesterday: "Yesterday", tomorrow: "Tomorrow",
      onlyOn: "Scheduled tasks run only while cx's computer is on.", autoOff: "Switch off when idle", hours: (n) => `${n} hr`, wasOff: "cx's computer was off",
      notDone: "That did not go through. Try again.",
    },
  };

  const NS = "http://www.w3.org/2000/svg";
  /** A card's front matter: one fact a line, as JSON where it reads as JSON. */
  function factsOf(raw) {
    const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(raw);
    if (match === null) return undefined;
    const facts = {};
    for (const line of match[1].split(/\r?\n/)) {
      const at = line.indexOf(": ");
      if (at <= 0) continue;
      try { facts[line.slice(0, at)] = JSON.parse(line.slice(at + 2)); } catch { facts[line.slice(0, at)] = line.slice(at + 2); }
    }
    return facts;
  }
  const DAY = 86_400_000;
  /** How long past its time a run is still drawn as the next: the card is written again as it begins. */
  const LATE = 60_000;
  /** The numbers a field of a `cron` names, below `of`; none where it does not read. */
  function field(text, of) {
    const named = new Set();
    for (const part of String(text).split(",")) {
      const read = /^(?:\*|(\d+)(?:-(\d+))?)(?:\/([1-9]\d*))?$/.exec(part);
      if (read === null) return undefined;
      const [, from, to, step] = read, last = Number(to ?? (from === undefined || step !== undefined ? of - 1 : from));
      for (let n = Number(from ?? 0); n <= last && n < of; n += Number(step ?? 1)) named.add(n);
    }
    return named;
  }
  /** The run after the one at `at`; none after a `once`. One whose days are picked, or whose form does not read, is taken a day on: the computer never waits so long. */
  function after(schedule, at) {
    const expr = String(schedule?.expr ?? "").trim();
    if (schedule?.type === "once") return Infinity;
    const [, n, unit] = /^([1-9]\d*)([smhd])$/.exec(expr) ?? [];
    if (schedule?.type === "interval" && n !== undefined) return at + Number(n) * { s: 1000, m: 60_000, h: 3_600_000, d: DAY }[unit];
    const [minute, hour, ...days] = expr.split(/\s+/), minutes = field(minute, 60), hours = field(hour, 24);
    if (days.join(" ") !== "* * *" || !minutes?.size || !hours?.size) return at + DAY;
    const next = new Date(at);
    next.setSeconds(0, 0);
    do {
      next.setMinutes(next.getMinutes() + 1);
      if (!hours.has(next.getHours())) next.setHours(next.getHours() + 1, 0);
    } while (!hours.has(next.getHours()) || !minutes.has(next.getMinutes()));
    return next.getTime();
  }
  const time = (value) => { const at = Date.parse(value); return Number.isFinite(at) ? at : undefined; };
  /** A helper's facts on a card (`who`), as its rows draw it; none where they do not read whole. */
  const whoOf = (who) => (who && typeof who === "object" && typeof who.title?.zh === "string" && typeof who.title?.en === "string"
    && who.title.zh.trim() !== "" && who.title.en.trim() !== "" && Number.isSafeInteger(who.face) && who.face >= 0
    ? { cx: false, title: { zh: who.title.zh.trim(), en: who.title.en.trim() }, face: who.face, paused: who.paused === true } : undefined);
  /**
   * A task's card (`schedule-<id>.md`, `kind "task"`, `type "schedule"`), read; none for any other. A task run in a named helper is drawn
   * from its helper's runs alone: the one at work, else the last it ended, else none; a pause is no run, so the last
   * result is the run's before it. `runner` is the helper that runs it, none where cx does.
   */
  function readTask(file, raw, facts = factsOf(raw)) {
    if (facts === undefined || facts.kind !== "task" || facts.type !== "schedule") return undefined;
    const runs = (Array.isArray(facts.runs) ? facts.runs : []).map((one) => ({ status: String(one?.status ?? ""), at: time(one?.at), missed: one?.missed === true, off: one?.off === true })).filter((one) => one.at !== undefined);
    const helped = typeof facts.runner === "string" && facts.runner !== "cx";
    const newest = runs.findLast((one) => one.status !== "paused");
    const last = helped
      ? newest === undefined ? undefined : { ...newest, status: ["running", "success", "stopped"].includes(newest.status) ? newest.status : "error" }
      : facts.last && typeof facts.last === "object" ? { status: String(facts.last.status ?? ""), at: time(facts.last.at), missed: facts.last.missed === true } : undefined;
    // A key acts on the task its file names: the card's own id must agree with the name, or the row has no keys.
    const named = /^schedule-([A-Za-z0-9_-]{1,80})\.md$/.exec(file)?.[1];
    return ({ file, type: "schedule", id: named, agrees: named !== undefined && facts.id === named,
      name: typeof facts.name === "string" ? facts.name : "", schedule: facts.schedule && typeof facts.schedule === "object" ? facts.schedule : {},
      enabled: facts.enabled !== false, next: time(facts.next), last: last?.at === undefined ? undefined : last,
      runs,
      runner: helped && facts.runner !== "" ? facts.runner : undefined,
      // Who runs it, as its row draws them: cx where cx does; a helper by the facts its last report gave, none where no report did.
      who: facts.runner === "cx" ? { cx: true, title: { zh: "cx", en: "cx" } }
        : helped ? whoOf(facts.who) : undefined,
      owner: typeof facts.owner === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(facts.owner) ? facts.owner : undefined });
  }
  /** A row as its key draws it pressed, while the scheduler's command is out. */
  function pressedAs(one, press) {
    if (press === "off") return { ...one, enabled: false, next: undefined };
    if (press === "on") return { ...one, enabled: true };
    if (press === "run") return { ...one, last: { status: "running", at: Date.now() } };
    return one;
  }
  /** How a task stands: its prompt being handed to cx; off; its last run failed; else waiting. */
  function standing(one) {
    if (one.last?.status === "running") return "running";
    if (!one.enabled) return "off";
    return one.last?.status === "error" ? "failed" : "waiting";
  }
  /** The tasks by their next run, the ones off after them. */
  const off = (one) => (standing(one) === "off" ? 1 : 0);
  const before = (a, b) => off(a) - off(b) || (a.next ?? Infinity) - (b.next ?? Infinity) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) || (a.file < b.file ? -1 : 1);
  const sorted = (all) => [...all].sort(before);

  /**
   * A helper's face is a number: the next of 108 ordered pairs of eleven colours. The colours stand round a ring in an order in which
   * neighbours differ most; face n in the first round takes a colour and its neighbour, in the next round the colour two along, and so on.
   * Forest with sand, either way round, is left out: forest left and sand right is cx.
   */
  const RING = ["lake", "rust", "sand", "lilac", "cobalt", "olive", "mauve", "forest", "jade", "plum", "rose"];
  const OWN = new Set(["forest", "sand"]);
  const PAIRS = [];
  for (let round = 0; round < RING.length - 1; round++) for (let at = 0; at < RING.length; at++) {
    const left = RING[at], right = RING[(at + 1 + round) % RING.length];
    if (!(OWN.has(left) && OWN.has(right))) PAIRS.push([left, right]);
  }
  const token = (name) => (OWN.has(name) ? `var(--cx-${name})` : `var(--helper-${name})`);
  const pair = (n) => PAIRS[((n % PAIRS.length) + PAIRS.length) % PAIRS.length];
  /** cx's figure as the board hands it, still and without its hands, one copy a mark; none where the board hands no figure. */
  let still, marks = 0;
  function figure() {
    const Cx = window.CxCharacter;
    if (Cx === undefined) return undefined;
    still ??= Cx.mount(document.createElement("div"), { size: Cx.MARK_W, state: "ready", motion: "still" }).element;
    const drawn = still.cloneNode(true);
    drawn.querySelector(".cx-hands")?.remove();
    const own = `-who${++marks}`;
    for (const named of drawn.querySelectorAll("[id]")) named.id += own;
    for (const user of drawn.querySelectorAll("[mask], [clip-path]")) for (const key of ["mask", "clip-path"]) {
      const ref = user.getAttribute(key);
      if (ref !== null) user.setAttribute(key, ref.replace(/url\(#([^)]+)\)/, `url(#$1${own})`));
    }
    const box = Cx.BODY_BOX;
    drawn.setAttribute("viewBox", `${box.x} ${box.y} ${box.w} ${box.h}`);
    drawn.removeAttribute("width"); drawn.removeAttribute("height"); drawn.removeAttribute("style");
    drawn.setAttribute("aria-hidden", "true"); drawn.setAttribute("focusable", "false");
    return drawn;
  }
  /** Who runs a task, as its mark: cx's figure in cx's colours, or a helper's in its face's two, named on hover and for a screen reader. */
  function whoMark(who, zh) {
    if (who === undefined) return undefined;
    const fig = figure();
    if (fig === undefined) return undefined;
    const one = document.createElement("span");
    one.className = "tk-who";
    one.dataset.who = who.cx ? "cx" : "helper";
    one.setAttribute("role", "img");
    const name = zh ? who.title.zh : who.title.en;
    one.setAttribute("aria-label", name);
    one.title = name;
    if (!who.cx) {
      const [left, right] = pair(who.face);
      one.dataset.face = `${left}-${right}`;
      one.style.setProperty("--a", token(left));
      one.style.setProperty("--b", token(right));
    }
    one.append(fig);
    return one;
  }

  /** The page's own style, once a document. */
  function styled(doc) {
    if (doc.getElementById("cx-task-row-style") !== null) return;
    const style = doc.createElement("style");
    style.id = "cx-task-row-style";
    style.textContent = CSS;
    doc.head.append(style);
  }

  const taskRow = window.cxTaskRow = (host) => {
    /**
     * The rows keep the places they were given when the page was opened, for as long as it stays open: a task switched off or on, by
     * the pointer or the keyboard, stays where it is, so nothing moves from under a hand and a second press acts on the same task. A
     * task that comes while the page is open is put after the rows already drawn, so none of them moves; one that goes leaves its place.
     * The page opened again sorts them anew.
     */
    const rank = new Map();
    const placed = (all) => {
      for (const one of sorted(all.filter((each) => !rank.has(each.file)))) rank.set(one.file, rank.size);
      return all.filter((one) => rank.has(one.file)).sort((x, y) => rank.get(x.file) - rank.get(y.file));
    };
    const { h, icon, zh, state } = host;
    const fit = host.fit === "card" ? "card" : "page";
    /** A key's name: on a helper's card each carries `tk-`, so none is taken for a key of the card's own of the same name. */
    const a = (act) => `${host.prefix ?? ""}${act}`;
    styled(document);
    const w = () => (zh() ? WORDS.zh : WORDS.en);

    // ---- Time, in the build's own words (main's days.ts `rowTime`, and the helper card's spans) ----
    const span = (seconds) => seconds < 60 ? w().seconds(Math.max(1, Math.floor(seconds))) : seconds < 3600 ? w().minutes(Math.floor(seconds / 60)) : w().hoursMinutes(Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60));
    const two = (n) => String(n).padStart(2, "0");
    const clock = (ms) => { const at = new Date(ms); return `${two(at.getHours())}:${two(at.getMinutes())}`; };
    const dayKey = (ms) => { const at = new Date(ms); return `${at.getFullYear()}-${at.getMonth()}-${at.getDate()}`; };
    const shifted = (days) => { const at = new Date(Date.now()); at.setDate(at.getDate() + days); return dayKey(at.getTime()); };
    function dayName(ms) {
      if (dayKey(ms) === shifted(-1)) return w().yesterday;
      if (dayKey(ms) === shifted(1)) return w().tomorrow;
      const at = new Date(ms);
      const sameYear = at.getFullYear() === new Date(Date.now()).getFullYear();
      if (zh()) return `${sameYear ? "" : `${at.getFullYear()}年`}${at.getMonth() + 1}月${at.getDate()}日 ${new Intl.DateTimeFormat("zh-CN", { weekday: "short" }).format(at)}`;
      return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) }).format(at);
    }
    /** A time as a row's time says it: the clock alone for today's, the day before it for any other (tomorrow's as Claude's 明天). */
    const rowTime = (ms) => (dayKey(ms) === dayKey(Date.now()) ? clock(ms) : `${dayName(ms)}${zh() ? " " : ", "}${clock(ms)}`);
    /** A schedule in Claude's words for its list where they fit; any other is left out, and the row's next run says when. */
    function everyWords(schedule) {
      const expr = String(schedule?.expr ?? "").trim();
      if (schedule?.type === "interval") {
        // The scheduler's own units; whole hours or minutes have words, seconds that make neither have none.
        const [, n, unit] = /^(\d+)([smhd])$/.exec(expr) ?? [], minutes = (Number(n) * { s: 1, m: 60, h: 3600, d: 86400 }[unit]) / 60;
        if (minutes > 0 && minutes % 60 === 0) return minutes === 60 ? w().hourly : w().everyHours(minutes / 60);
        if (minutes > 0 && Number.isInteger(minutes)) return minutes === 1 ? w().everyMinute : w().everyMinutes(minutes);
        return undefined;
      }
      if (schedule?.type === "once") return w().once;
      if (schedule?.type !== "cron") return undefined;
      const parts = expr.split(/\s+/);
      const [minute, hour, dom, month, dow] = parts;
      const at = () => `${two(Number(hour))}:${two(Number(minute))}`;
      const minuteOk = /^\d+$/.test(minute ?? "") && Number(minute) < 60;
      const hourOk = /^\d+$/.test(hour ?? "") && Number(hour) < 24;
      // A step is even only where it divides the hour or the day: any other has no words.
      const step = (field, of) => { const n = Number(/^\*\/(\d+)$/.exec(field ?? "")?.[1]); return n > 0 && n < of && of % n === 0 ? n : undefined; };
      if (parts.length === 5 && dom === "*" && month === "*" && dow === "*") {
        const minutes = minute === "*" ? 1 : step(minute, 60), hours = step(hour, 24);
        if (hour === "*" && minutes !== undefined) return minutes === 1 ? w().everyMinute : w().everyMinutes(minutes);
        if (minuteOk && hours !== undefined) return hours === 1 ? w().hourly : w().everyHours(hours);
      }
      if (parts.length === 5 && minuteOk && hour === "*" && dom === "*" && month === "*" && dow === "*") return w().hourly;
      if (parts.length === 5 && minuteOk && hourOk && dom === "*" && month === "*") {
        if (dow === "*") return w().daily(at());
        if (dow === "1-5") return w().weekdays(at());
        if (/^[0-7](,[0-7])*$/.test(dow ?? "")) return w().weekly(w().dayList(dow.split(",").map((day) => w().dayNames[Number(day) % 7])), at());
      }
      return undefined;
    }

    // ---- Marks and facts ----
    const ring = () => h("span", { class: "hc-spin", "aria-hidden": "true" });
    /** The helper card's step marks, and a cross in a filled round for a failure. */
    const draft = (markup) => { const svg = document.createElementNS(NS, "svg"); svg.setAttribute("viewBox", "0 0 16 16"); svg.setAttribute("aria-hidden", "true"); svg.innerHTML = markup; return svg; };
    function stepMark(step) {
      if (step === "now") return ring();
      if (step === "done") return draft('<circle cx="8" cy="8" r="7" fill="currentColor"/><path d="M4.8 8.3l2.2 2.2 4.2-4.6" fill="none" stroke="var(--raised)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>');
      if (step === "failed") return draft('<circle cx="8" cy="8" r="7" fill="currentColor"/><path d="M5.6 5.6l4.8 4.8M10.4 5.6l-4.8 4.8" fill="none" stroke="var(--raised)" stroke-width="1.6" stroke-linecap="round"/>');
      if (step === "stopped") return draft('<circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M5.2 8h5.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>');
      return draft('<circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-dasharray="2.4 2.2"/>');
    }
    /** One fact: a mark, then its time; its words for a screen reader after the time. */
    const fact = (step, at, end, said) => h("span", { class: `tk-fact${end ? " tk-end" : ""}`, "data-step": step },
      h("span", { class: "tk-mark", "data-step": step }, stepMark(step)),
      at !== undefined && h("span", { dir: "auto" }, rowTime(at)),
      h("span", { class: "unseen" }, zh() ? `（${said || w().step[step]}）` : ` (${said || w().step[step]})`));
    /** How long: ticking on its own while under way, else from its start to its end; at the line's end where `end` says. */
    const age = (from, to, end) => {
      const t = span(Math.max(0, Math.floor(((to ?? Date.now()) - from) / 1000)));
      return h("span", { class: `tk-age${end ? " tk-end" : ""}`, ...(to === undefined ? { "data-since": String(from), "aria-label": w().ran(t) } : {}) }, t);
    };
    /** Every time under way, ticked on its own, the row left as it is. */
    const tick = (within) => {
      for (const at of within.querySelectorAll(".tk-age[data-since]")) {
        const t = span(Math.max(0, Math.floor((Date.now() - Number(at.dataset.since)) / 1000)));
        if (at.textContent !== t) { at.textContent = t; at.setAttribute("aria-label", w().ran(t)); }
      }
    };

    /** Whether the task has a run to come. */
    const comes = (one) => one.type === "schedule" && one.enabled && !one.who?.paused && one.next !== undefined;

    // ---- cx's computer going off by itself, as the platform tells the page (`context.autoOff`); one that does not tell it draws none of this ----
    const autoOff = () => host.context?.()?.autoOff ?? undefined;
    /** After how many idle minutes it goes off; none where it is kept on, or not told. */
    const idle = () => (Number(autoOff()?.minutes) > 0 ? Number(autoOff().minutes) : undefined);
    /** Whether a press may open the window of cx's computer, where the person changes that: not a member's, nor one of an app without the call. */
    const changes = () => idle() !== undefined && autoOff().mayChange === true && typeof window.cxBoard?.computer === "function";
    const openComputer = () => { try { void Promise.resolve(window.cxBoard.computer()).catch(() => {}); } catch { /* no window to open */ } };
    /**
     * The one line over the tasks shown: said while a run of theirs falls after the computer goes off, until that task's first missed run.
     * A forecast from now: a run that comes in time keeps the computer on for its minutes more, whichever task's it is, so it goes through
     * the runs of `all`, one after the other, for two days; a day's runs are the next day's again.
     */
    function awake(tasks, all = tasks) {
      const minutes = idle();
      if (minutes === undefined) return null;
      const runs = all.filter(comes).map((one) => ({ at: one.next, schedule: one.schedule })), until = Date.now() + 2 * DAY;
      let end = Date.now() + minutes * 60_000, off = false;
      while (runs.length > 0) {
        const first = runs.reduce((a, b) => (b.at < a.at ? b : a));
        off = first.at !== Infinity && first.at > end;
        if (off || first.at > until) break;
        end = Math.max(end, first.at + minutes * 60_000);
        first.at = after(first.schedule, first.at);
      }
      const misses = (one) => comes(one) && one.last?.missed !== true && !one.runs.some((run) => run.missed) && (one.schedule?.type !== "once" || one.next > end);
      if (!off || !tasks.some(misses)) return null;
      const may = changes(), hours = Math.floor(minutes / 60), long = minutes < 60 ? w().minutes(minutes) : minutes % 60 === 0 ? w().hours(hours) : w().hoursMinutes(hours, minutes % 60);
      return h(may ? "button" : "p", { class: "tk-awake", ...(may ? { type: "button", onclick: openComputer } : {}) }, h("span", {}, w().onlyOn),
        h("span", {}, `${w().autoOff} ${long}`, may && h("span", { "aria-hidden": "true" }, " ›")));
    }

    function facts(one) {
      const status = one.last?.status;
      const said = everyWords(one.schedule), every = said === undefined ? null : h("span", { class: "tk-every" }, said);
      // Off, a task has no next run (the scheduler drops it), and none comes while its helper is paused: nothing is drawn in its place.
      // Nor is a time that has passed: with cx's computer off nothing writes the card again.
      const later = comes(one) && one.next > Date.now() - LATE ? fact("todo", one.next, true) : null;
      if (fit === "card") {
        // How often and the last run as one part, the next run as the other: a narrow line breaks between facts only; a run under way and
        // its age stay together.
        const last = one.last === undefined ? null : status === "running" ? h("span", { class: "tk-pair" }, fact("now", one.last.at), age(one.last.at))
          : fact(STEP[status] ?? "done", one.last.at, false, one.last.missed && w().did.missed);
        return h("p", { class: "bp-line tk-facts" }, every === null && last === null ? null : h("span", { class: "tk-was" }, every, last), later);
      }
      const last = one.last === undefined ? null : status === "running" ? [fact("now", one.last.at), age(one.last.at)]
        : fact(STEP[status] ?? "done", one.last.at, false, one.last.missed && w().did.missed);
      return h("p", { class: "bp-line tk-facts" }, every, last, later);
    }

    // ---- A task's runs, under its row ----
    const STEP = { success: "done", error: "failed", stopped: "stopped", running: "now" };
    /** What the scheduler keeps of a task, the newest first: five, then all of them (at most 25) at a press, as Claude's history shows more. */
    function runsOf(one) {
      const all = [...one.runs].reverse();
      const cut = all.length > 5 && !state.every.has(one.file);
      const shown = cut ? all.slice(0, 5) : all;
      // A pause and a resume are not runs: their mark's place is left empty, their words in line with the runs'.
      // A run missed with the computer off says so; the newest such is the press that opens its window, while it still goes off by itself.
      const wasOff = (r) => r.missed && r.off && autoOff() !== undefined, press = changes() ? all.findIndex(wasOff) : -1;
      const entry = (r, n) => {
        const parts = [h("span", { class: "tk-mark", "data-step": STEP[r.status] ?? "todo", "aria-hidden": "true" }, STEP[r.status] === undefined ? null : stepMark(STEP[r.status])),
          h("span", { dir: "auto" }, w().didAt(w().did[r.missed ? "missed" : r.status] ?? r.status, rowTime(r.at))), wasOff(r) && h("span", {}, w().wasOff)];
        return h("li", { "data-run": String(n), tabindex: "-1" }, ...(n !== press ? parts
          : [h("button", { type: "button", class: "tk-run-open", "data-act": a("computer"), onclick: openComputer }, ...parts, h("span", { "aria-hidden": "true" }, "›"))]));
      };
      return h("ul", { class: "tk-runs", id: `${one.file}-runs`, "aria-label": w().runs },
        all.length === 0 ? h("li", {}, w().noRuns) : shown.map(entry),
        cut && h("li", { class: "tk-more" }, h("button", { type: "button", "data-act": a("more"), onclick: () => {
          state.every.add(one.file); host.draw(); document.getElementById(`${one.file}-runs`)?.querySelector('[data-run="5"]')?.focus({ preventScroll: true });
        } }, w().more)));
    }

    /** A key whose command is out, or whose card is waited on, shows the ring in place of its mark and takes no second press. */
    const waits = (one, ...presses) => (state.calling.get(one.file) ?? []).some((each) => presses.includes(each.press))
      || presses.includes(state.settling?.get(one.file)?.press);
    const busyWith = (one) => state.calling.has(one.file) || state.settling?.has(one.file) === true;
    /** Answered, a row that left hands the keyboard on as main's board does when a card leaves: the row after it as they stood, else the one before; there `act`, else its first key; with none left, the empty line. */
    const block = (one) => host.within?.(one) ?? host.page;
    const placeOf = (one) => [...block(one).querySelectorAll(".tk-row")].findIndex((each) => each.id === one.file);
    const handOn = (one, place, act) => {
      if (document.activeElement !== document.body && document.activeElement !== null) return;
      const left = [...block(one).querySelectorAll(".tk-row")];
      const next = left[Math.min(place, left.length - 1)];
      (next?.querySelector(`[data-act="${a(act)}"]`) ?? next?.querySelector(".tk-keys [data-act]") ?? next?.querySelector("[data-act]") ?? host.none?.(one) ?? host.page.querySelector(".board-empty"))?.focus({ preventScroll: true });
    };

    /**
     * A row as the page draws it: its card, then each press out over it in the order pressed. Every press is sent at the press itself,
     * since the board refuses a command a page makes later than a press; pi runs a row's commands in the order they come.
     */
    const shown = (one) => {
      const drawn = (state.calling.get(one.file) ?? []).reduce((row, each) => pressedAs(row, each.press), one);
      return makerLeft(one) ? { ...drawn, enabled: false, next: undefined, makerLeft: true } : drawn;
    };
    /**
     * On the organisation's board, a task whose maker the board no longer names among its members is drawn off, whatever its card says:
     * the platform stops a removed member's cx. Until the board has read its members it names none, and every row is drawn as its card says.
     */
    const makerLeft = (one) => {
      const context = host.context?.() ?? {};
      const people = Array.isArray(context.people) ? context.people : [];
      return context.board === "organization" && one.owner !== undefined && people.length > 0 && !people.some((each) => each?.person === one.owner);
    };

    /** The switch turns on Space as on Enter, the keyboard left on it as the row is drawn again. */
    /**
     * A row whose switch was pressed keeps the height it had at the press while the page stays open, and so do its facts: switched off,
     * a task drops its next run, and on a narrow page its facts would be a line shorter, its switch beside or under them and the rows under it
     * rising from under the hand.
     */
    const tall = new Map();
    const turn = (one) => {
      // A task being deleted or moved off this board takes no other press: its × or move key shows the ring.
      if (waits(one, "delete", "move")) return;
      const drawn = document.getElementById(one.file);
      const facts = drawn?.querySelector(".tk-facts");
      if (drawn && !tall.has(one.file)) tall.set(one.file, { row: drawn.getBoundingClientRect().height, facts: facts?.getBoundingClientRect().height });
      void host.press(one, one.enabled ? "off" : "on");
      host.focusOn(one, `[data-act="${a("switch")}"]`);
    };
    function row(one) {
      const standsAs = standing(one);
      const context = host.context?.() ?? {};
      const onOrg = context.board === "organization";
      // ▶ stands only on a task that is on and neither at work nor waiting in its helper's line.
      // ▶ stands only on a task the scheduler holds on: while a switch press is out the row has none, as an off row has none, and it
      // comes with the read after the on's answer. A run asked before the on is saved is read off by the scheduler and never runs.
      // A task whose maker left the organisation is drawn off with no ▶ and no switch; × stays, for whoever may delete it.
      // Nor on one whose helper is paused: the press would start nothing.
      const runs = one.makerLeft !== true && one.enabled && !one.who?.paused && standsAs !== "running" && !waits(one, "on", "off");
      // On the organisation's board a task carries its maker's mark: whose conversation runs it, whose use it counts as.
      const maker = !onOrg || one.owner === undefined ? undefined : context.people?.find?.((each) => each.person === one.owner);
      // A maker with no display name is named by the letter the mark shows.
      const named = typeof maker?.name === "string" && maker.name.trim() !== "" ? maker.name : maker?.letter;
      const made = maker !== undefined && h("span", { class: "tk-person", role: "img", "aria-label": w().madeBy(named), title: w().madeBy(named) }, maker.letter);
      // On one's own board, where the board says the person is a member of an organisation, the move key: the organisation's mark.
      const org = host.movable === true && context.board === "own" ? context.organization : undefined;
      const move = typeof org?.letter === "string" && org.letter !== "" && h("button", { type: "button", class: "hc-mark", "data-act": a("move"), "aria-label": w().named(w().move, one.name), title: w().move, "aria-disabled": waits(one, "move") && "true",
        onclick: () => {
          if (waits(one, "move", "delete")) return;
          const place = placeOf(one);
          host.press(one, "move").then((done) => {
            if (!done) return;
            state.open.delete(one.file); state.every.delete(one.file);
            host.say(w().moved);
            handOn(one, place, "move");
          });
        } }, waits(one, "move") ? ring() : h("span", { class: "tk-org", "aria-hidden": "true" }, h("span", {}, org.letter)));
      const keys = !host.keyed() || !one.agrees ? (made ? [made] : []) : [made, move,
        runs ? h("button", { type: "button", class: "hc-mark", "data-act": a("run"), "aria-label": w().named(w().run, one.name), title: w().run,
          onclick: () => { if (waits(one, "delete", "move")) return; void host.press(one, "run"); host.focusOn(one, `[data-act="${a("switch")}"]`); host.say(w().step.now); } }, icon("M8 5.5v13l10.5-6.5z")) : h("span", { class: "tk-slot", "aria-hidden": "true" }),
        one.makerLeft !== true && h("button", { type: "button", class: "tk-switch", role: "switch", "data-act": a("switch"), "aria-checked": String(one.enabled), "aria-label": one.name,
          onclick: (event) => turn(one, event),
          onkeydown: (event) => { if (event.key === " ") { event.preventDefault(); if (!event.repeat) turn(one); } },
          onkeyup: (event) => { if (event.key === " ") event.preventDefault(); } }, h("i", { "aria-hidden": "true" })),
        // Delete: the question first, across the row.
        h("button", { type: "button", class: "hc-mark", "data-act": a("delete"), "aria-label": w().named(w().del, one.name), title: w().del, "aria-disabled": waits(one, "delete") && "true",
          onclick: () => { if (waits(one, "delete", "move") || state.settling?.has(one.file) === true) return; state.asking.add(one.file); host.draw(); host.focusOn(one, `[data-act="${a("keep")}"]`); } }, waits(one, "delete") ? ring() : icon("M6.5 6.5l11 11", "M17.5 6.5l-11 11")),
      ];
      const keep = () => { state.asking.delete(one.file); host.draw(); host.focusOn(one, `[data-act="${a("delete")}"]`); };
      const asks = (one.makerLeft === true ? w().delAskLeft : w().delAsk)(one.name);
      const ask = host.keyed() && one.agrees && state.asking.has(one.file) && h("div", { class: "hc-ask", role: "group", "aria-label": asks,
        onkeydown: (event) => { if (event.key === "Escape") { event.preventDefault(); keep(); } } },
        h("p", { dir: "auto" }, asks), h("div", {},
          h("button", { type: "button", "data-act": a("keep"), onclick: keep }, w().cancel),
          h("button", { type: "button", "data-act": a("delete-yes"), onclick: () => {
            // The row stays, its × under the keyboard, while pi has the call. Answered, the row leaves and the keyboard is handed on.
            // Refused, the row stays and the page says so.
            const place = placeOf(one);
            state.asking.delete(one.file);
            host.draw();
            host.focusOn(one, `[data-act="${a("delete")}"]`);
            host.press(one, "delete").then((done) => {
              if (!done) return;
              state.open.delete(one.file); state.every.delete(one.file);
              host.say(w().deleted);
              handOn(one, place, "delete");
            });
          } }, w().del)));
      const shows = state.open.has(one.file);
      // The face of who runs it stands before the name on the page; a helper's card is the helper, so its rows draw none.
      const name = h(host.level ?? "h3", { class: "bp-name tk-name tk-named", id: `${one.file}-name`, dir: "auto" },
        fit === "page" ? whoMark(one.who, zh()) : undefined,
        h("button", { type: "button", class: "tk-open", "data-act": a("runs"), "aria-expanded": String(shows), "aria-controls": `${one.file}-runs`,
          onclick: () => { if (shows) { state.open.delete(one.file); state.every.delete(one.file); } else state.open.add(one.file); host.draw(); host.focusOn(one, `[data-act="${a("runs")}"]`); } },
          h("span", { title: one.name }, one.name)));
      const attrs = { class: "bp-row tk-row", id: one.file, "data-state": standsAs, "data-fit": fit, "aria-labelledby": `${one.file}-name` };
      // On a card the facts follow the name for a reader and stand under the name and its keys across the row.
      const drawn = fit === "card"
        ? h("li", attrs, h("div", { class: "bp-words" }, name), facts(one), h("div", { class: "tk-keys" }, keys), ask, failedLine(one), shows && runsOf(one))
        : h("li", attrs, h("div", { class: "bp-words" }, name, facts(one)), h("div", { class: "tk-keys" }, keys), ask, failedLine(one), shows && runsOf(one));
      // Held at the press, the row and its facts both: on a narrow page the keys stand beside or under the facts, so the switch stays put too.
      const held = tall.get(one.file);
      if (held !== undefined) {
        Object.assign(drawn.style, { boxSizing: "border-box", minHeight: `${String(held.row)}px` });
        const facts = drawn.querySelector(".tk-facts");
        if (facts !== null && held.facts !== undefined) Object.assign(facts.style, { boxSizing: "border-box", minHeight: `${String(held.facts)}px` });
      }
      return drawn;
    }

    /**
     * The line under a row whose last press did not go through (`state.failed`, file → whether it was said): an alert where it is first
     * drawn, so a reader hears it once; the page draws it again without the role until the row's next press or the next whole read.
     */
    function failedLine(one) {
      const said = state.failed?.get(one.file);
      if (said === undefined) return undefined;
      state.failed.set(one.file, true);
      return h("p", { class: "tk-bad", role: said ? undefined : "alert" }, w().notDone);
    }

    // A helper's face's two colours, for the 帮手 card's own faces: the one table both pages draw from.
    return { pair, token, whoOf, whoMark: (who) => whoMark(who, zh()), words: w, readTask, factsOf, pressedAs, standing, sorted: placed, span, rowTime, everyWords, ring, stepMark, fact, age, tick, waits, busyWith, handOn, shown, awake, row };
  };

  /** An element with its attributes and children, as the rows build theirs; `on…` is a listener. */
  const h = (tag, attrs, ...children) => {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs ?? {})) {
      if (value === undefined || value === null || value === false) continue;
      if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? "" : String(value));
    }
    for (const child of children.flat(Infinity)) if (child !== undefined && child !== null && child !== false) node.append(child);
    return node;
  };
  const icon = (...paths) => {
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("class", "icon"); svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("aria-hidden", "true");
    for (const d of paths) { const path = document.createElementNS(NS, "path"); path.setAttribute("d", d); svg.append(path); }
    return svg;
  };
  /** The scheduler's own words for each key (`/cron run|enable|disable <id>`). */
  const VERBS = { run: "run", on: "enable", off: "disable", delete: "delete" };
  /** The package's own command, whose `move` the move key calls. */
  const COMMAND = "cx-schedule";
  /**
   * A read that fails, its list or a card it needs, reads again AGAIN_MS later. One list and a read of each card are each a job of their
   * own on the computer, bounded at 10 s there: a few seconds apart, a computer that answers slowly is not asked faster than it answers.
   */
  const AGAIN_MS = 3000;
  /**
   * What the rows of a page ask of the board waits its turn in one queue, `AT_ONCE` out at once whatever the page draws: the board refuses
   * a page's asks past 32 out at once, and would refuse the same ones at each read again.
   */
  const AT_ONCE = 8, turns = [];
  let out = 0;
  const inTurn = async (ask) => {
    if (out < AT_ONCE) out += 1; else await new Promise((go) => { turns.push(go); });
    try { return await ask(); } finally { if (turns.length > 0) turns.shift()(); else out -= 1; }
  };

  /**
   * The parts of a page that ask for the same tab at the same moment share one list and one read of each card. `retry` is the page's one
   * timer after a read that failed. With cx's computer off nothing is asked by the clock: the board says that files changed when it comes on.
   * Where that word comes before the computer is seen to be on, the parts ask once more (`told`).
   */
  const asking = new Map(), owed = new Set();
  let timer = null, told = false;
  const shared = (board, tab) => {
    let one = asking.get(tab);
    if (one === undefined) {
      const files = new Map(), named = (file) => (tab === undefined ? file : { tab, file });
      const read = (file) => { if (!files.has(file)) files.set(file, inTurn(() => board.read(named(file)))); return files.get(file); };
      one = { read, listed: Promise.resolve().then(() => { asking.delete(tab); return tab === undefined ? board.list() : board.list({ tab }); }) };
      asking.set(tab, one);
    }
    return one;
  };
  const retry = (read, error) => {
    if (timer === null && error?.message === "box_not_running" && !told) return;
    told = false;
    owed.add(read);
    timer ??= setTimeout(() => { timer = null; const reads = [...owed]; owed.clear(); for (const again of reads) again(); }, AGAIN_MS);
  };

  /**
   * The rows' host: it reads the tab's task cards, holds each row's state, presses a key through the board and draws the rows into
   * `where`. `window.cxTaskRows({ where, runner?, tab?, … })` answers `{ rows, start, read, draw, … }`; `start()` draws and reads.
   *
   * `runner`: the helper whose tasks alone are drawn; every task where none is given. `tab`: the tab its cards are read from, the page's
   * own where none is given. `over`: where the line over the rows stands, that they run only while the computer is on. `fit`: as `cxTaskRow`'s. `say(words)`: what a reader hears; `movable`: whether the move key may stand.
   * The 后台任务 page adds its own cards beside the tasks: `files(file)`, which of the tab's files are read; `card(file, raw, facts)`, how
   * one is read; `draw(all, known)`, the page itself, drawn from every card read, with `rows.awake(tasks)` over the tasks; `heard()`, after each read; `told()`, at a change of context.
   */
  const taskRows = window.cxTaskRows = (given) => {
    const board = window.cxBoard;
    const root = document.documentElement;
    const zh = () => !/^en\b/i.test(root.dataset.locale || board?.context?.locale || root.lang);
    const { where, runner, tab } = given;
    const say = given.say ?? (() => {});
    const isOurs = given.files ?? ((file) => file.startsWith("schedule-"));

    const cards = new Map();
    /**
     * The rows with presses out, each row's in the order pressed (`{ press, done }`, `done` once answered): the row is drawn with each over
     * its card until the read after its answer. A task's row takes its next press meanwhile.
     */
    const calling = new Map();
    /**
     * The rows whose press pi answered, each with the last read begun before that answer: the first read begun after it draws the row as
     * it reads it, and never as the card read before the press.
     */
    const answered = new Map();
    /** Whether a read of the tab has answered: until one has, the rows are drawn loading, never empty. */
    let known = false;
    /** Whether the board lets the page call a command; one that cannot leaves the cards without keys. */
    let keyed = typeof board?.command === "function";
    /** The tasks asked about before a delete, the tasks whose runs are open, and those showing all of them. */
    const asking = new Set(), open = new Set(), every = new Set();
    /** The tasks pi deleted or moved whose card is still listed: not drawn again in between. */
    const gone = new Set();
    /** Rows waiting on their card after an answer, by file (the 后台任务 page's commands). */
    const settling = new Map();
    /** The rows whose last press did not go through: file → whether its line was said (`cxTaskRow`'s `failedLine`). */
    const failed = new Map();
    /**
     * Of each such row, the card it was drawn with when its line was first drawn (its listed time, unknown until then) and the reads begun
     * before the refusal: the line goes when the row is pressed again or its card changes, never at a read alone, so it stays to be read.
     */
    const failedAt = new Map();
    /** Each card's listed time, as last read. */
    const stamps = new Map();
    const focusOn = (one, selector) => document.getElementById(one.file)?.querySelector(selector)?.focus({ preventScroll: true });
    /** Which board the page is on, as the board says (`context.board`). */
    const onOrg = () => board?.context?.board === "organization";
    /** A command answered `unavailable` takes the keys away: there is no command to call. */
    const refused = (error) => { if (error?.message === "unavailable") keyed = false; };

    const rows = taskRow({ h, icon, zh, state: { asking, open, every, calling, settling, failed }, keyed: () => keyed, press: (one, press) => press_(one, press),
      draw: () => draw(), focusOn, say, page: where, context: () => board?.context, movable: given.movable === true, fit: given.fit, none: () => given.none?.() });

    /**
     * A key's command. The move is the package's own (`/cx-schedule move <id>`), on the presser's pi. Any other is the scheduler's, on the
     * pi of the person whose conversation holds the task: on the organisation's board its card's `owner`.
     */
    const commandOf = (one, press) => (press === "move" ? [COMMAND, `move ${one.id}`] : ["cron", `${VERBS[press]} ${one.id}`, ...(onOrg() && one.owner !== undefined ? [{ person: one.owner }] : [])]);
    /**
     * A press: the scheduler's command, called once on the seller's pi at the press itself, since the board refuses a command a page makes
     * later than a press; pi runs a row's commands in the order they come. A row takes each press as it comes, another of its presses out or
     * not, and is drawn with each press out over its card; answered, the tab is read and the row drawn as that read says, with the presses
     * still out over it; refused, the press leaves the row at once, which is drawn as the last whole read had it, with main's line under
     * it. The cards follow the scheduler's file by the package's own watch of its folder, which the board's word that the files changed
     * brings to the page.
     */
    async function press_(one, press) {
      if (settling.has(one.file) || !keyed) return false;
      const mine = { press, done: false };
      calling.set(one.file, [...(calling.get(one.file) ?? []), mine]);
      failed.delete(one.file); failedAt.delete(one.file);
      draw();
      let granted = true;
      try { await board.command(...commandOf(one, press)); } catch (error) { granted = false; refused(error); }
      // Refused, the press is no more than a press that did not happen: the row is drawn at once as the last whole read had it, and the
      // next read settles it. A read may not come at all while the board that refused the press cannot be read either.
      if (!granted) {
        // What the press said at once (▶'s 正在运行) did not happen: the line under the row says what did.
        say("");
        failed.set(one.file, false);
        failedAt.set(one.file, { stamp: undefined, before: reads });
        const left = (calling.get(one.file) ?? []).filter((each) => each !== mine);
        if (left.length === 0) calling.delete(one.file); else calling.set(one.file, left);
        draw();
        // A row not drawn (its card not read) keeps its line until a read draws it; the reader hears it now.
        if (failed.get(one.file)) failedAt.get(one.file).stamp = stamps.get(one.file); else say(rows.words().notDone);
        return false;
      }
      if (press === "delete" || press === "move") gone.add(one.file);
      mine.done = true;
      answered.set(one.file, reads);
      // Answered once the first read begun after the answer has drawn the row: the one under way where it began after, else the next.
      await (current !== null && current.n > answered.get(one.file) ? current.done : read());
      return true;
    }

    /** The rows alone, where no page draws itself: a helper's tasks, or every task, in their places; nothing until the first read. */
    const drawRows = (all) => {
      if (!known) return;
      const tasks = all.filter((one) => one.type === "schedule" && (runner === undefined || one.runner === runner));
      given.over?.replaceChildren(...[rows.awake(tasks, all)].filter(Boolean));
      where.replaceChildren(...rows.sorted(tasks).map((one) => rows.row(one)));
    };
    /** When the first next run drawn has passed, and the rows are drawn without it. */
    let passes = Infinity;
    function draw() {
      const focused = document.activeElement;
      const held = focused?.closest?.(".tk-row") ? { file: focused.closest(".tk-row").id, act: focused.dataset.act } : undefined;
      // A card with an owner is the organisation's: drawn on its board alone, never as one's own.
      const all = [...cards.values()].filter((one) => !gone.has(one.file) && (one.owner === undefined || onOrg())).map((one) => (one.type === "schedule" ? rows.shown(one) : one)).filter(Boolean);
      const line = focused?.classList?.contains("tk-awake") === true;
      (given.draw ?? drawRows)(all, known);
      passes = Math.min(...all.map((one) => (one.next + LATE > Date.now() ? one.next + LATE : Infinity)));
      if (line) (given.over ?? where).querySelector("button.tk-awake")?.focus({ preventScroll: true });
      if (held?.act) {
        const again = document.getElementById(held.file)?.querySelector(`[data-act="${held.act}"]`);
        // A part's row that left by itself hands the keyboard on; one deleted is its press's to hand on.
        const on = () => (given.none === undefined || gone.has(held.file) ? undefined : where.querySelector("[data-act]") ?? given.none());
        (again ?? document.getElementById(held.file)?.querySelector('[data-act="switch"]') ?? on())?.focus({ preventScroll: true });
      }
    }

    // ---- Reading the tab: every card file of this package's, again when the board says its files changed ----
    /**
     * One read at a time. A read asked while one is under way is the one read after it, shared by every caller and every word from the
     * board meanwhile, so each change told is read once more and no more. `reads` counts the reads begun; `current` is the read under way.
     * A read that fails is owed (`retry`); a whole read owes nothing. Every ask (the opening, an answer, the board's word that
     * the files changed) starts a read or waits on the next, so only a failed read leaves the rows short.
     */
    let reads = 0;
    let current = null;
    let next = null;
    let away = false;
    let shown = false;
    function read() {
      // A part taken off its page reads no more; put back, its next tick reads.
      shown ||= where.isConnected;
      if (shown && !where.isConnected) { away = true; return Promise.resolve(); }
      if (current === null) return begin();
      const after = () => { next = null; return read(); };
      next ??= current.done.then(after, after);
      return next;
    }
    function begin() {
      const n = ++reads;
      const done = pass(n).finally(() => { if (current?.n === n) current = null; });
      current = { n, done };
      return done;
    }
    async function pass(mine) {
      // The rows this read is the first after their press's answer: drawn as it finds them, never from the card read before the press.
      const settles = () => [...answered].filter(([, before]) => mine > before).map(([file]) => file);
      const settle = (files) => {
        for (const file of files) {
          answered.delete(file);
          const left = (calling.get(file) ?? []).filter((each) => !each.done);
          if (left.length === 0) calling.delete(file); else calling.set(file, left);
        }
      };
      let listed;
      // A list not read keeps every row as drawn, each press out still over its card, until a read finds the tab.
      const from = shared(board, tab);
      try { listed = await from.listed; } catch (error) { retry(read, error); return; }
      const ours = listed.filter((one) => isOurs(one.file) && one.file.endsWith(".md"));
      for (const file of gone) if (!ours.some((one) => one.file === file)) gone.delete(file);
      const pressed = new Set(settles());
      const now = new Map();
      // A card not read is left out of this read, or kept as last read, so the rest are drawn; the read is not whole.
      let missed;
      await Promise.all(ours.map(async (one) => {
        let raw;
        try { raw = await from.read(one.file); } catch (error) { raw = undefined; missed = error; }
        // A card not read keeps its last read, except a pressed row's: that is the card before the press.
        const card = raw === undefined ? (pressed.has(one.file) ? undefined : cards.get(one.file))
          : given.card === undefined ? rows.readTask(one.file, raw) : given.card(one.file, raw, rows.factsOf(raw));
        if (card !== undefined) now.set(one.file, card);
        if (raw !== undefined) stamps.set(one.file, one.modified);
      }));
      cards.clear();
      for (const [file, card] of now) cards.set(file, card);
      for (const file of [...stamps.keys()]) if (!now.has(file)) stamps.delete(file);
      // A line drawn goes once its row's card has changed; a read begun before the refusal only names the card the row now shows.
      for (const [file, at] of [...failedAt]) {
        if (at.stamp === undefined || !now.has(file)) continue;
        if (mine <= at.before) at.stamp = stamps.get(file);
        else if (stamps.get(file) !== at.stamp) { failed.delete(file); failedAt.delete(file); }
      }
      given.heard?.();
      settle(settles());
      known = true;
      if (missed !== undefined) retry(read, missed); else { owed.delete(read); told = false; }
      draw();
      for (const [file, at] of failedAt) if (at.stamp === undefined && failed.get(file)) at.stamp = stamps.get(file);
    }
    function start() {
      board.on("files", () => { told = true; read(); });
      board.on("context", () => { given.told?.(); draw(); });
      draw();
      read();
      // Each time under way ticks on its own, the row left as it is, while the rows are on the page.
      setInterval(() => {
        if (!where.isConnected) return;
        if (away) { away = false; read(); }
        if (Date.now() >= passes) draw();
        rows.tick(where);
      }, 1000);
    }
    return { rows, where, say, h, icon, zh, board, cards, calling, settling, asking, focusOn, onOrg, refused, keyed: () => keyed, press: press_, read, draw, start };
  };

  /**
   * The rows as a part another package's page places (`comchatx.parts`): `<cx-schedule-tasks runner="<helper>">` draws that helper's
   * tasks, read from this package's tab, and every task where it names none; `fit="card"` fits them to a card. It runs as its page's own
   * script, so its keys go through that page's board and call the commands that page's package declares. Drawn once, however often the
   * element is put back. A page that sets the element's `none` answers it with the control the keyboard goes to once the last row left.
   */
  const TAB = "background-tasks";
  /** What a part's rows need of a page that is not the package's own, under its element alone, and the part's `own`; once a document. */
  window.cxPartStyle = (tag, own = "") => {
    if (document.getElementById(`${tag}-style`) !== null) return;
    const style = document.createElement("style");
    style.id = `${tag}-style`;
    style.textContent = `
  ${tag} { display: block; --bad-line: #D8A398; }
  [data-theme="dark"] ${tag} { --bad-line: #714F46; }
  ${tag} > .bp-rows { margin: 0; }
  ${tag} .unseen { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
  ${tag} .hc-spin { display: inline-block; width: var(--size-caption); height: var(--size-caption); border: 1.5px solid var(--live-edge); border-top-color: var(--ink); border-radius: var(--radius-round); }
  ${tag} .hc-mark { flex: none; display: inline-flex; align-items: center; justify-content: center; width: var(--space-7); height: var(--space-7); padding: 0; border: none; border-radius: var(--radius-round); background: none; color: var(--quiet); }
  ${tag} .hc-mark:hover:not(:disabled) { color: var(--ink); }
  ${tag} .hc-mark > .icon { width: var(--size-body); height: var(--size-body); }
  ${tag} .hc-ask { flex: 1 0 100%; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-3) var(--space-4); }
  ${tag} .hc-ask > p { flex: 1 1 14rem; margin: 0; font-size: var(--size-small); line-height: var(--leading-small); overflow-wrap: anywhere; }
  ${tag} .hc-ask > div { display: flex; gap: var(--space-4); margin-inline-start: auto; }
  ${own}`;
    document.head.append(style);
  };
  if (window.customElements !== undefined && window.customElements.get("cx-schedule-tasks") === undefined) {
    window.customElements.define("cx-schedule-tasks", class extends window.HTMLElement {
      connectedCallback() {
        if (this.dataset.drawn !== undefined) return;
        this.dataset.drawn = "";
        window.cxPartStyle("cx-schedule-tasks", "cx-schedule-tasks .tk-awake { margin-bottom: var(--space-3); }");
        const over = h("div"), rowsAt = h("ul", { class: "bp-rows" });
        const said = h("span", { class: "unseen", role: "status" });
        this.append(over, rowsAt, said);
        let saying;
        const say = (words) => { clearTimeout(saying); said.textContent = ""; if (words !== "") saying = setTimeout(() => { said.textContent = words; }, 50); };
        // This file's own, not the page's: a page may hold an older copy of it, which has set `window.cxTaskRows` since.
        taskRows({ where: rowsAt, over, runner: this.getAttribute("runner") ?? undefined, tab: this.getAttribute("tab") ?? TAB,
          fit: this.getAttribute("fit") === "card" ? "card" : "page", say, none: () => this.none?.() }).start();
      }
    });
  }
})();
