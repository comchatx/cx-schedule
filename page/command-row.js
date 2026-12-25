/*
 * The background commands' rows, as the 后台任务 page draws them, from the cards `@comchatx/cx-background` writes in the tab: the command as
 * cx wrote it, its start with its mark, how long, and ■ that stops a running one after a question or × that removes an ended one. This file
 * is the one copy, read after `page/task-row.js`, whose host and marks it draws with. It defines the part `cx-schedule-commands`, which the
 * package's own page places too (the page takes this file in whole at the region marked `command-row.js`), and `window.cxCommandRows(host)`,
 * the cards' reading, their order and their presses, for a host of `window.cxTaskRows`.
 */
(() => {
  "use strict";
  const TAB = "background-tasks";
  const WORDS = {
    zh: { stop: "停止", remove: "移除", stopAsk: (name) => `停止“${name}”？停止后无法继续。` },
    en: { stop: "Stop", remove: "Remove", stopAsk: (name) => `Stop “${name}”? It can't be resumed afterwards.` },
  };
  const time = (value) => { const at = Date.parse(value); return Number.isFinite(at) ? at : undefined; };
  /** How cx-background says a command stands, ended or not. */
  const COMMAND_STATUS = new Set(["running", "exited", "killed", "failed", "cut"]);
  /**
   * How long a command's card is waited on: an allowance, not a bound. cx-background reads pi-background's end at its next look (each 1 s)
   * and rewrites the card, and the board then tells the page its files changed: a few seconds. pi holds an end's report back while a turn
   * streams, so an ordinary stop can land after the retry line; a later read then draws the card's end and ×, with nothing said again.
   */
  const SETTLE_MS = 10_000;

  /** The rows' host of the `task-row.js` this file came with: a page's own older copy may set another by the time a part is placed. */
  const taskRows = window.cxTaskRows;
  /** `of()`: the host the rows are read, drawn and pressed through, asked for at each use, since the host is made with this reader. */
  window.cxCommandRows = (of) => {
    const w = () => ({ ...of().rows.words(), ...(of().zh() ? WORDS.zh : WORDS.en) });
    const ours = (file) => file.startsWith("command-");
    /**
     * A row of cx-background's: the command as cx wrote it, its start, how it stands, and once ended its exit code and end. Its file's name
     * is its key, the job's process, id and start, which its × hands back; its job's id is what ■ stops. A helper's command names the
     * helper as a task's card does (`runner`, `who`), and its file ends in `-helper`: its job is one of the helper's own pi, whose ids are not cx's.
     */
    function read(file, facts) {
      const key = /^command-(\d+-(bg\d+)-\d+(-helper)?)\.md$/.exec(file);
      const start = typeof facts?.start === "string" ? time(facts.start) : undefined;
      if (key === null || facts?.kind !== "command" || typeof facts.command !== "string" || start === undefined || !COMMAND_STATUS.has(facts.status)) return undefined;
      const helped = key[3] !== undefined;
      return { file, type: "command", key: key[1], job: key[2], name: facts.command, start, status: facts.status, helped,
        runner: helped && typeof facts.runner === "string" && facts.runner !== "" ? facts.runner : undefined, who: helped ? of().rows.whoOf(facts.who) : undefined,
        exit: Number.isInteger(facts.exit) ? facts.exit : undefined, end: typeof facts.end === "string" ? time(facts.end) : undefined };
    }
    /** At work; stopped before its end (by the seller, by a stopped answer, at its limit, or with the pi that ran it); ended well (exit code 0); else failed. */
    function standing(one) {
      if (one.status === "running") return "running";
      if (one.status === "killed" || one.status === "cut") return "stopped";
      return one.status === "exited" && one.exit === 0 ? "done" : "failed";
    }
    /** The ones at work first, the rest by their start, newest first. */
    const sorted = (all) => [...all].sort((a, b) => (standing(a) === "running" ? 0 : 1) - (standing(b) === "running" ? 0 : 1) || b.start - a.start || (a.file < b.file ? -1 : 1));

    /**
     * A press, on the seller's own pi, one at a time: ■ is pi-background's own `/bg kill <bgN>`, or for a helper's command cx-background's
     * `/cx-background stop <key>`, which reaches the helper's pi; × is `/cx-background remove <key>`. pi's answer says the command was
     * handled, not that the job stopped or the row went (pi-background answers a kill for a job it no longer has with a warning): answered,
     * the row waits on its card (`settling`), and the answer is true once a read finds the card ended (■) or gone (×), false where SETTLE_MS
     * passes first, when the row is drawn as its card stands and the page says it was not done. Refused, it is said.
     */
    async function press(one, act) {
      const { board, calling, settling, draw, say } = of();
      if (settling.has(one.file) || !of().keyed() || calling.has(one.file)) return false;
      calling.set(one.file, [{ press: act, done: false }]);
      draw();
      let granted = true;
      try {
        await board.command(...(act === "remove" ? ["cx-background", `remove ${one.key}`] : one.helped ? ["cx-background", `stop ${one.key}`] : ["bg", `kill ${one.job}`]));
      } catch (error) { granted = false; of().refused(error); say(w().notDone); }
      calling.delete(one.file);
      if (!granted) { draw(); return false; }
      const settled = new Promise((done) => settling.set(one.file, { press: act, done, timer: setTimeout(() => {
        settling.delete(one.file);
        draw();
        say(w().notDone);
        done(false);
      }, SETTLE_MS) }));
      await of().read();
      return settled;
    }
    /** After each read: a waited-on card that ended, or went, is the row as the card now says, which is said. */
    function heard() {
      const { cards, settling, say } = of();
      for (const [file, wait] of [...settling]) {
        const card = cards.get(file);
        if (wait.press === "stop" ? card?.status === "running" : card !== undefined) continue;
        clearTimeout(wait.timer);
        settling.delete(file);
        if (card !== undefined) say(w().step[standing(card)]);
        wait.done(true);
      }
    }

    /** A command's facts: its mark and start, then how long at the line's end; a cut command has no end, so no span is drawn. */
    function facts(one) {
      const { rows, h } = of();
      const state = standing(one);
      const step = { running: "now", done: "done", failed: "failed", stopped: "stopped" }[state];
      return h("p", { class: "bp-line tk-facts" }, rows.fact(step, one.start),
        state === "running" ? rows.age(one.start, undefined, true) : one.end !== undefined && rows.age(one.start, one.end, true));
    }
    /** A command's row. `faced`: whether a helper's face stands before its command, as before a task's name on the page; a helper's card is the helper, so its rows draw none. */
    function row(one, faced) {
      const { rows, h, icon, where, asking, focusOn, draw } = of();
      const state = standing(one);
      const keyed = of().keyed();
      // While ■'s stop is out the row stays as its card says, running, with the ring in ■'s place and no ×; × waits on its own the same way.
      const out = (act) => rows.waits(one, act);
      const key = (act, words, paths, onclick) => h("button", { type: "button", class: "hc-mark", "data-act": act, "aria-label": w().named(words, one.name), title: words, "aria-disabled": out(act) && "true", onclick }, out(act) ? rows.ring() : icon(...paths));
      const keys = !keyed ? [] : state === "running"
        ? [key("stop", w().stop, ["M6.5 6.5h11v11h-11z"], () => { if (rows.busyWith(one)) return; asking.add(one.file); draw(); focusOn(one, '[data-act="keep"]'); })]
        : [key("remove", w().remove, ["M6.5 6.5l11 11", "M17.5 6.5l-11 11"], () => {
          if (rows.busyWith(one)) return;
          // Answered, the row leaves and the keyboard goes on as main's board hands it on when a card leaves: the row after it as they stood,
          // else the one before; there its ×, else its first key; with none left, the empty line. Refused, the row stays and the page says so.
          const place = [...where.querySelectorAll(".tk-row")].findIndex((each) => each.id === one.file);
          press(one, "remove").then((done) => { if (done) rows.handOn(one, place, "remove"); });
        })];
      // ■ asks first, the signed helper card's question across the row; Escape and 取消 keep the command running.
      const keep = () => { asking.delete(one.file); draw(); focusOn(one, '[data-act="stop"]'); };
      const ask = keyed && state === "running" && asking.has(one.file) && h("div", { class: "hc-ask", role: "group", "aria-label": w().stopAsk(one.name),
        onkeydown: (event) => { if (event.key === "Escape") { event.preventDefault(); keep(); } } },
        h("p", { dir: "auto" }, w().stopAsk(one.name)), h("div", {},
          h("button", { type: "button", "data-act": "keep", onclick: keep }, w().cancel),
          h("button", { type: "button", "data-act": "stop-yes", onclick: () => {
            asking.delete(one.file);
            press(one, "stop").then((done) => focusOn(one, done ? '[data-act="remove"]' : '[data-act="stop"]'));
            focusOn(one, '[data-act="stop"]');
          } }, w().stop)));
      const name = h("code", { class: "tk-command", id: `${one.file}-name`, dir: "ltr", title: one.name }, one.name);
      const face = faced ? rows.whoMark(one.who) : undefined;
      return h("li", { class: "bp-row tk-row", id: one.file, "data-kind": "command", "data-state": state, "aria-labelledby": `${one.file}-name` },
        h("div", { class: "bp-words" }, face === undefined ? name : h("div", { class: "tk-by" }, face, name), facts(one)), h("div", { class: "tk-keys" }, keys), ask);
    }
    return { ours, read, standing, sorted, heard, row };
  };

  const CSS = `
  /* A command as cx wrote it: one line, in the build's face for code; the whole of it on hover and in its name. */
  cx-schedule-commands .tk-command { display: block; min-width: 0; padding-top: var(--space-2); color: var(--ink); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  cx-schedule-commands .tk-by { display: flex; min-width: 0; }
  cx-schedule-commands .tk-by > .tk-who { margin-top: var(--space-2); }
  `;
  /**
   * The rows as a part a page places (`comchatx.parts`): `<cx-schedule-commands runner="<helper>">` draws that helper's commands, read from
   * this package's tab, and every command where it names none; `fit="card"`, on the helper's own card, leaves its face off and draws what still runs.
   * Its keys go through its page's board and call the commands that page's package declares. A page that reads the tab itself hands the part
   * its own rows, `part.from(commands, all)`, at each draw, and the part then reads nothing. Drawn once, however often it is put back.
   */
  if (window.customElements !== undefined && window.customElements.get("cx-schedule-commands") === undefined) {
    window.customElements.define("cx-schedule-commands", class extends window.HTMLElement {
      #list;
      #styled() {
        if (this.#list !== undefined) return;
        window.cxPartStyle("cx-schedule-commands", CSS);
        this.#list = document.createElement("ul");
        this.#list.className = "bp-rows";
        this.append(this.#list);
      }
      /** Every row of `all` that is this part's, drawn through a host given. */
      from(commands, all) {
        this.dataset.drawn = "";
        this.#styled();
        const runner = this.getAttribute("runner") ?? undefined, faced = this.getAttribute("fit") !== "card";
        this.#list.replaceChildren(...commands.sorted(all.filter((one) => one.type === "command" && (runner === undefined || one.runner === runner) && (faced || one.status === "running"))).map((one) => commands.row(one, faced)));
      }
      connectedCallback() {
        if (this.dataset.drawn !== undefined) return;
        this.dataset.drawn = "";
        this.#styled();
        const said = document.createElement("span");
        said.className = "unseen";
        said.setAttribute("role", "status");
        this.append(said);
        let saying;
        const say = (words) => { clearTimeout(saying); said.textContent = ""; if (words !== "") saying = setTimeout(() => { said.textContent = words; }, 50); };
        const commands = window.cxCommandRows(() => host);
        const host = taskRows({ where: this.#list, tab: this.getAttribute("tab") ?? TAB, say, files: commands.ours,
          card: (file, _raw, facts) => commands.read(file, facts), draw: (all, known) => { if (known) this.from(commands, all); }, heard: commands.heard, none: () => this.none?.() });
        host.start();
      }
    });
  }
})();
