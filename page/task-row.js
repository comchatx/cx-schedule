/*
 * One scheduled task's row, as the 后台任务 page draws it: its card read, its name, how often, its last and next run, ▶, the switch, ×
 * after a question, and its runs under it at a press on its name. This file is the one copy: the package's own page and cx Helpers' card
 * (`@comchatx/cx-subagents`, each helper's 定时任务) take it in whole at the region marked `task-row.js` (`scripts/fill-task-row.mjs`), and
 * each repository's tests hold the region to this file. It defines `window.cxTaskRow(host)`; the page that calls it holds the state and
 * the presses, and hands them in.
 *
 * `host`: `h(tag, attrs, ...children)` and `icon(...paths)`, the page's own builders; `zh()`; `state`, the page's sets and maps by a card's
 * file (`asking`, `open`, `every`, `calling`, `settling`); `keyed()`, whether the board lets the page call a command; `press(one, press)`,
 * the page's press, answering true once answered and the row read again; `card(file)`, the task as last read, undefined once gone; `draw()`; `focusOn(one, selector)`; `say(words)`; `page`, the element the rows stand in;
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
  .tk-facts > .tk-end { margin-inline-start: auto; }
  .tk-fact { display: inline-flex; align-items: center; gap: var(--space-2); white-space: nowrap; }
  .tk-fact[data-step="todo"], .tk-fact[data-step="now"], .tk-age[data-since], .tk-row[data-fit="card"] .tk-fact[data-step="queued"] { color: var(--ink); }
  .tk-every { white-space: nowrap; }
  .tk-every > code { font-size: var(--size-caption); }
  .tk-mark { flex: none; display: inline-flex; align-items: center; justify-content: center; width: var(--size-small); height: var(--size-small); }
  .tk-mark > svg { display: block; width: var(--size-small); height: var(--size-small); }
  .tk-mark[data-step="done"] { color: var(--quiet); }
  .tk-mark[data-step="failed"] { color: var(--bad); }
  .tk-mark[data-step="todo"], .tk-mark[data-step="stopped"], .tk-mark[data-step="queued"] { color: var(--edge); }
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
   * its scheduled tasks; 「排队中」 the signed word for a run waiting in its helper's line (「tk——签」 12-12; 「re——签」 12-14).
   */
  const WORDS = {
    zh: {
      seconds: (n) => `${n} 秒`, minutes: (n) => `${n} 分钟`, hoursMinutes: (hr, m) => `${hr} 小时 ${m} 分钟`,
      schedule: "定时任务",
      hourly: "每小时", daily: (t) => `每天 ${t}`, weekly: (day, t) => `每${day} ${t}`, weekdays: (t) => `工作日 ${t}`, everyHours: (n) => `每 ${n} 小时`, once: "不重复",
      dayNames: ["周日", "周一", "周二", "周三", "周四", "周五", "周六"],
      step: { todo: "下次运行", now: "正在运行", done: "已完成", failed: "失败", stopped: "已停止" },
      ran: (t) => `已运行 ${t}`,
      named: (words, name) => `${words}“${name}”`,
      move: "移到组织看板", moved: "已移到组织看板",
      // A Chinese name joined without spaces, any other with one each side, as main writes a name into a line.
      madeBy: (name) => (/^[一-鿿]/.test(name) ? `由${name}创建` : `由 ${name} 创建`),
      run: "立即运行", del: "删除", cancel: "取消",
      delAsk: (name) => `删除“${name}”？其运行记录会一并删除。此操作无法撤销。`, deleted: "已删除定时任务",
      runs: "运行记录", noRuns: "暂无运行记录", more: "显示更多",
      did: { success: "已完成", error: "失败", running: "正在运行", paused: "已暂停", resumed: "已恢复", queued: "排队中" }, didAt: (how, when) => `${when} ${how}`,
      yesterday: "昨天", tomorrow: "明天",
      notDone: "没有成功，请重试。",
    },
    en: {
      seconds: (n) => `${n} sec`, minutes: (n) => `${n} min`, hoursMinutes: (hr, m) => `${hr} hr ${m} min`,
      schedule: "Scheduled tasks",
      hourly: "Hourly", daily: (t) => `Daily at ${t}`, weekly: (day, t) => `Every ${day} at ${t}`, weekdays: (t) => `Weekdays at ${t}`, everyHours: (n) => `Every ${n} hours`, once: "Once",
      dayNames: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
      step: { todo: "Next run", now: "Running now", done: "Done", failed: "Failed", stopped: "Stopped" },
      ran: (t) => `Running for ${t}`,
      named: (words, name) => `${words} “${name}”`,
      move: "Move to organisation board", moved: "Moved to organisation board", madeBy: (name) => `Created by ${name}`,
      run: "Run now", del: "Delete", cancel: "Cancel",
      delAsk: (name) => `Delete “${name}”? Its past runs will be deleted. This can't be undone.`, deleted: "Scheduled task deleted",
      runs: "Runs", noRuns: "No runs yet", more: "Show more",
      did: { success: "Done", error: "Failed", running: "Running now", paused: "Paused", resumed: "Resumed", queued: "Queued" }, didAt: (how, when) => `${how} · ${when}`,
      yesterday: "Yesterday", tomorrow: "Tomorrow",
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
  const time = (value) => { const at = Date.parse(value); return Number.isFinite(at) ? at : undefined; };
  /**
   * A task's card (`schedule-<id>.md`, `kind "task"`, `type "schedule"`), read; none for any other. A task run in a named helper is drawn
   * from its helper's runs alone: the one at work, else the last it ended, else none; a pause is neither an end nor a failure, so no last
   * result. A run waiting in its busy helper's line is queued since it joined: the newest of its runs, and its last, until the helper takes
   * it. `runner` is the helper that runs it, none where cx does.
   */
  function readTask(file, raw, facts = factsOf(raw)) {
    if (facts === undefined || facts.kind !== "task" || facts.type !== "schedule") return undefined;
    const runs = (Array.isArray(facts.runs) ? facts.runs : []).map((one) => ({ status: String(one?.status ?? ""), at: time(one?.at) })).filter((one) => one.at !== undefined);
    const helped = typeof facts.runner === "string" && facts.runner !== "cx";
    const since = helped && facts.helper && typeof facts.helper === "object" && facts.helper.state === "waiting" ? time(facts.helper.since) : undefined;
    if (since !== undefined && runs.at(-1)?.at === since) runs.splice(-1, 1, { status: "queued", at: since });
    const newest = runs.at(-1);
    const last = helped
      ? newest === undefined || newest.status === "paused" ? undefined : { status: ["running", "success", "queued"].includes(newest.status) ? newest.status : "error", at: newest.at }
      : facts.last && typeof facts.last === "object" ? { status: String(facts.last.status ?? ""), at: time(facts.last.at) } : undefined;
    // A key acts on the task its file names: the card's own id must agree with the name, or the row has no keys.
    const named = /^schedule-([A-Za-z0-9_-]{1,80})\.md$/.exec(file)?.[1];
    return ({ file, type: "schedule", id: named, agrees: named !== undefined && facts.id === named,
      name: typeof facts.name === "string" ? facts.name : "", schedule: facts.schedule && typeof facts.schedule === "object" ? facts.schedule : {},
      enabled: facts.enabled !== false, next: time(facts.next), last: last?.at === undefined ? undefined : last,
      runs,
      runner: helped && facts.runner !== "" ? facts.runner : undefined,
      // Who runs it, as its row draws them: cx where cx does; a helper by the facts its last report gave, none where no report did.
      who: facts.runner === "cx" ? { cx: true, title: { zh: "cx", en: "cx" } }
        : helped && facts.who && typeof facts.who === "object" && typeof facts.who.title?.zh === "string" && typeof facts.who.title?.en === "string"
          && facts.who.title.zh.trim() !== "" && facts.who.title.en.trim() !== "" && Number.isSafeInteger(facts.who.face) && facts.who.face >= 0
          ? { cx: false, title: { zh: facts.who.title.zh.trim(), en: facts.who.title.en.trim() }, face: facts.who.face } : undefined,
      owner: typeof facts.owner === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(facts.owner) ? facts.owner : undefined });
  }
  /** A row as its key draws it pressed, while the scheduler's command is out; a run pressed while its helper works waits in its line. */
  function pressedAs(one, press, busy = false) {
    if (press === "off") return { ...one, enabled: false, next: undefined };
    if (press === "on") return { ...one, enabled: true };
    if (press === "run") return { ...one, last: { status: busy ? "queued" : "running", at: Date.now() } };
    return one;
  }
  /** How a task stands: its prompt being handed to cx; its run queued in its helper's line; off; its last run failed; else waiting. */
  function standing(one) {
    if (one.last?.status === "running") return "running";
    if (one.last?.status === "queued") return "queued";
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

  window.cxTaskRow = (host) => {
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
    /** A schedule as it is stored, in Claude's words for its list where they fit; any other expression as stored, in the face for code. */
    function everyWords(schedule) {
      const expr = String(schedule?.expr ?? "").trim();
      if (schedule?.type === "interval") {
        const hours = /^(\d+)h$/.exec(expr);
        if (hours !== null && Number(hours[1]) > 0) return Number(hours[1]) === 1 ? w().hourly : w().everyHours(Number(hours[1]));
        return h("code", { dir: "ltr" }, expr);
      }
      if (schedule?.type === "once") return w().once;
      if (schedule?.type !== "cron") return h("code", { dir: "ltr" }, expr);
      const parts = expr.split(/\s+/);
      const [minute, hour, dom, month, dow] = parts;
      const at = () => `${two(Number(hour))}:${two(Number(minute))}`;
      const minuteOk = /^\d+$/.test(minute ?? "") && Number(minute) < 60;
      const hourOk = /^\d+$/.test(hour ?? "") && Number(hour) < 24;
      if (parts.length === 5 && minuteOk && hour === "*" && dom === "*" && month === "*" && dow === "*") return w().hourly;
      if (parts.length === 5 && minuteOk && hourOk && dom === "*" && month === "*") {
        if (dow === "*") return w().daily(at());
        if (dow === "1-5") return w().weekdays(at());
        if (/^[0-7]$/.test(dow ?? "")) return w().weekly(w().dayNames[Number(dow) % 7], at());
      }
      return h("code", { dir: "ltr" }, expr);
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
    const fact = (step, at, end) => h("span", { class: `tk-fact${end ? " tk-end" : ""}`, "data-step": step },
      h("span", { class: "tk-mark", "data-step": step }, stepMark(step)),
      at !== undefined && h("span", { dir: "auto" }, rowTime(at)),
      h("span", { class: "unseen" }, zh() ? `（${w().step[step]}）` : ` (${w().step[step]})`));
    /** A run waiting in its helper's line: the dashed ring, then 「{time} 排队中」 / "Queued · {time}". */
    const queued = (at) => h("span", { class: "tk-fact", "data-step": "queued" },
      h("span", { class: "tk-mark", "data-step": "queued" }, stepMark("queued")), h("span", { dir: "auto" }, w().didAt(w().did.queued, rowTime(at))));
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

    function facts(one) {
      const status = one.last?.status;
      const every = h("span", { class: "tk-every" }, everyWords(one.schedule));
      // Off, a task has no next run (the scheduler drops it): the switch says so, and nothing is drawn in its place.
      const later = one.enabled && one.next !== undefined ? fact("todo", one.next, true) : null;
      if (fit === "card") {
        // How often and the last run as one part, the next run as the other: a narrow line breaks between facts only; a run under way and
        // its age stay together.
        const last = one.last === undefined ? null : status === "running" ? h("span", { class: "tk-pair" }, fact("now", one.last.at), age(one.last.at))
          : status === "queued" ? queued(one.last.at) : fact(status === "error" ? "failed" : "done", one.last.at);
        return h("p", { class: "bp-line tk-facts" }, h("span", { class: "tk-was" }, every, last), later);
      }
      const last = one.last === undefined ? null : status === "running" ? [fact("now", one.last.at), age(one.last.at)]
        : status === "queued" ? queued(one.last.at) : fact(status === "error" ? "failed" : "done", one.last.at);
      return h("p", { class: "bp-line tk-facts" }, every, last, later);
    }

    // ---- A task's runs, under its row ----
    const STEP = { success: "done", error: "failed", running: "now", queued: "queued" };
    /** What the scheduler keeps of a task, the newest first: five, then all of them (at most 25) at a press, as Claude's history shows more. */
    function runsOf(one) {
      const all = [...one.runs].reverse();
      const cut = all.length > 5 && !state.every.has(one.file);
      const shown = cut ? all.slice(0, 5) : all;
      // A pause and a resume are not runs: their mark's place is left empty, their words in line with the runs'.
      const entry = (r, n) => h("li", { "data-run": String(n), tabindex: "-1" },
        h("span", { class: "tk-mark", "data-step": STEP[r.status] ?? "todo", "aria-hidden": "true" }, STEP[r.status] === undefined ? null : stepMark(STEP[r.status])),
        h("span", { dir: "auto" }, w().didAt(w().did[r.status] ?? r.status, rowTime(r.at))));
      return h("ul", { class: "tk-runs", id: `${one.file}-runs`, "aria-label": w().runs },
        all.length === 0 ? h("li", {}, w().noRuns) : shown.map(entry),
        cut && h("li", { class: "tk-more" }, h("button", { type: "button", "data-act": a("more"), onclick: () => {
          state.every.add(one.file); host.draw(); document.getElementById(`${one.file}-runs`)?.querySelector('[data-run="5"]')?.focus({ preventScroll: true });
        } }, w().more)));
    }

    /** A key whose command is out, or whose card is waited on, shows the ring in place of its mark and takes no second press. */
    const waits = (one, ...presses) => presses.includes(state.calling.get(one.file)) || presses.includes(state.settling?.get(one.file)?.press)
      || (queues.get(one.file)?.list ?? []).some((each) => presses.includes(each.press));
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
     * A row's presses, kept in the order pressed and sent one at a time: the next once the answer to the one before has landed and the
     * row has been read again (`host.press` answers then). The page does not choose which press matters. Two reductions only: switch
     * presses waiting side by side fold into the last of them, which is not sent where the task, as read, already stands so (off, on and
     * off before the first answer sends the off alone); and a press refused, or a read that no longer has the task (deleted, moved, or
     * gone from another place), drops the rest of that row's presses, nothing sent for them. Each row's presses are its own. The promise is
     * the press's own answer, false where it was folded, dropped or not sent.
     */
    const queues = new Map();
    const SWITCH = new Set(["on", "off"]);
    const send = (one, press) => new Promise((done) => {
      const queue = queues.get(one.file) ?? { list: [], out: false };
      queues.set(one.file, queue);
      const last = queue.list.at(-1);
      if (SWITCH.has(press) && last !== undefined && SWITCH.has(last.press)) { last.done(false); queue.list[queue.list.length - 1] = { press, done }; }
      else queue.list.push({ press, done });
      if (queue.out) { host.draw(); return; }
      void pump(one.file, queue);
    });
    const pump = async (file, queue) => {
      queue.out = true;
      // What the task stands at: as read at the first press, then as each switch press answered left it. A copy of the task read again may
      // lag its answer (the 帮手 card's copy is written by another package after the scheduler's), so the read says only whether it is there.
      let stands;
      while (queue.list.length > 0) {
        const next = queue.list.shift();
        const task = host.card(file);
        if (task === undefined) { next.done(false); for (const left of queue.list.splice(0)) left.done(false); break; }
        stands ??= task.enabled ? "on" : "off";
        if (SWITCH.has(next.press) && stands === next.press) { next.done(false); continue; }
        const answered = await host.press(task, next.press);
        next.done(answered);
        if (answered && SWITCH.has(next.press)) stands = next.press;
        // A task deleted or moved off this board is no task to send the rest for.
        if (!answered || next.press === "delete" || next.press === "move") { for (const left of queue.list.splice(0)) left.done(false); break; }
      }
      queue.out = false;
      queues.delete(file);
      host.draw();
    };
    /** A row as the page draws it: pressed by the press out, then by each press waiting, in order. */
    const shown = (one, busy = false) => {
      const out = state.calling.get(one.file);
      const drawn = out === undefined ? one : pressedAs(one, out, busy);
      return (queues.get(one.file)?.list ?? []).reduce((row, each) => pressedAs(row, each.press, busy), drawn);
    };

    /** The switch turns on Space as on Enter, the keyboard left on it as the row is drawn again. */
    /**
     * A row whose switch was pressed keeps the height it had at the press while the page stays open, and so do its facts: switched off,
     * a task drops its next run, and on a narrow page its facts would be a line shorter, its switch beside or under them and the rows under it
     * rising from under the hand.
     */
    const tall = new Map();
    const turn = (one) => {
      const drawn = document.getElementById(one.file);
      const facts = drawn?.querySelector(".tk-facts");
      if (drawn && !tall.has(one.file)) tall.set(one.file, { row: drawn.getBoundingClientRect().height, facts: facts?.getBoundingClientRect().height });
      void send(one, one.enabled ? "off" : "on");
      host.focusOn(one, `[data-act="${a("switch")}"]`);
    };
    /** `busy`: on a helper's card, the helper has a job at work, so a run pressed now waits in its line and is said so. */
    function row(one, busy = false) {
      const standsAs = standing(one);
      const context = host.context?.() ?? {};
      const onOrg = context.board === "organization";
      // ▶ stands only on a task that is on and neither at work nor waiting in its helper's line.
      const runs = one.enabled && standsAs !== "running" && standsAs !== "queued";
      // On the organisation's board a task carries its maker's mark: whose conversation runs it, whose use it counts as.
      const maker = !onOrg || one.owner === undefined ? undefined : context.people?.find?.((each) => each.person === one.owner);
      // A maker with no display name is named by the letter the mark shows.
      const named = typeof maker?.name === "string" && maker.name.trim() !== "" ? maker.name : maker?.letter;
      const made = maker !== undefined && h("span", { class: "tk-person", role: "img", "aria-label": w().madeBy(named), title: w().madeBy(named) }, maker.letter);
      // On one's own board, where the board says the person is a member of an organisation, the move key: the organisation's mark.
      const org = host.movable === true && context.board === "own" ? context.organization : undefined;
      const move = typeof org?.letter === "string" && org.letter !== "" && h("button", { type: "button", class: "hc-mark", "data-act": a("move"), "aria-label": w().named(w().move, one.name), title: w().move, "aria-disabled": waits(one, "move") && "true",
        onclick: () => {
          const place = placeOf(one);
          send(one, "move").then((done) => {
            if (!done) return;
            state.open.delete(one.file); state.every.delete(one.file);
            host.say(w().moved);
            handOn(one, place, "move");
          });
        } }, waits(one, "move") ? ring() : h("span", { class: "tk-org", "aria-hidden": "true" }, h("span", {}, org.letter)));
      const keys = !host.keyed() || !one.agrees ? (made ? [made] : []) : [made, move,
        runs ? h("button", { type: "button", class: "hc-mark", "data-act": a("run"), "aria-label": w().named(w().run, one.name), title: w().run,
          onclick: () => { void send(one, "run"); host.focusOn(one, `[data-act="${a("switch")}"]`); host.say(busy === true ? w().did.queued : w().step.now); } }, icon("M8 5.5v13l10.5-6.5z")) : h("span", { class: "tk-slot", "aria-hidden": "true" }),
        h("button", { type: "button", class: "tk-switch", role: "switch", "data-act": a("switch"), "aria-checked": String(one.enabled), "aria-label": one.name,
          onclick: (event) => turn(one, event),
          onkeydown: (event) => { if (event.key === " ") { event.preventDefault(); if (!event.repeat) turn(one); } },
          onkeyup: (event) => { if (event.key === " ") event.preventDefault(); } }, h("i", { "aria-hidden": "true" })),
        // Delete: the question first, across the row.
        h("button", { type: "button", class: "hc-mark", "data-act": a("delete"), "aria-label": w().named(w().del, one.name), title: w().del, "aria-disabled": waits(one, "delete") && "true",
          onclick: () => { if (waits(one, "delete", "move") || state.settling?.has(one.file) === true) return; state.asking.add(one.file); host.draw(); host.focusOn(one, `[data-act="${a("keep")}"]`); } }, waits(one, "delete") ? ring() : icon("M6.5 6.5l11 11", "M17.5 6.5l-11 11")),
      ];
      const keep = () => { state.asking.delete(one.file); host.draw(); host.focusOn(one, `[data-act="${a("delete")}"]`); };
      const ask = host.keyed() && one.agrees && state.asking.has(one.file) && h("div", { class: "hc-ask", role: "group", "aria-label": w().delAsk(one.name),
        onkeydown: (event) => { if (event.key === "Escape") { event.preventDefault(); keep(); } } },
        h("p", { dir: "auto" }, w().delAsk(one.name)), h("div", {},
          h("button", { type: "button", "data-act": a("keep"), onclick: keep }, w().cancel),
          h("button", { type: "button", "data-act": a("delete-yes"), onclick: () => {
            // The row stays, its × under the keyboard, while pi has the call. Answered, the row leaves and the keyboard is handed on.
            // Refused, the row stays and the page says so.
            const place = placeOf(one);
            state.asking.delete(one.file);
            host.draw();
            host.focusOn(one, `[data-act="${a("delete")}"]`);
            send(one, "delete").then((done) => {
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
        ? h("li", attrs, h("div", { class: "bp-words" }, name), facts(one), h("div", { class: "tk-keys" }, keys), ask, shows && runsOf(one))
        : h("li", attrs, h("div", { class: "bp-words" }, name, facts(one)), h("div", { class: "tk-keys" }, keys), ask, shows && runsOf(one));
      // Held at the press, the row and its facts both: on a narrow page the keys stand beside or under the facts, so the switch stays put too.
      const held = tall.get(one.file);
      if (held !== undefined) {
        Object.assign(drawn.style, { boxSizing: "border-box", minHeight: `${String(held.row)}px` });
        const facts = drawn.querySelector(".tk-facts");
        if (facts !== null && held.facts !== undefined) Object.assign(facts.style, { boxSizing: "border-box", minHeight: `${String(held.facts)}px` });
      }
      return drawn;
    }

    // A helper's face's two colours, for the 帮手 card's own faces: the one table both pages draw from.
    return { pair, token, words: w, readTask, factsOf, pressedAs, standing, sorted: placed, span, rowTime, everyWords, ring, stepMark, fact, age, tick, waits, busyWith, handOn, shown, row };
  };
})();
