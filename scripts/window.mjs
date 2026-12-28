import { awards, byPlayer, campaignRecords, luck, moments, rivalries, streaks, summarize } from "./stats.mjs";

const escape = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[char]);
const num = (value, digits = 1) => Number.isFinite(value) ? value.toFixed(digits) : "—";
const date = at => new Date(at).toLocaleString();
const kind = die => !die.kept ? "discarded" : die.faces === 20 && die.value === 20 ? "crit"
  : die.faces === 20 && die.value === 1 ? "fumble" : luck(die) >= 75 ? "hot" : luck(die) <= 25 ? "cold" : "middle";
const selects = (values, current) => values.map(([value, label]) => (
  `<option value="${escape(value)}"${String(value) === String(current) ? " selected" : ""}>${escape(label)}</option>`
)).join("");

const metrics = [
  ["rolls", "Rolls"], ["dice", "Dice thrown"], ["crits", "Crits"],
  ["fumbles", "Fumbles"], ["average", "Average face"], ["luck", "Luck / 100"]
];
const metric = (stats, key) => num(stats[key], ["average", "luck"].includes(key) ? 1 : 0);

function comparison(rows, campaign) {
  const scope = summarize(rows);
  const all = summarize(campaign);
  const delta = scope.luck === null || all.luck === null ? "—" : `${scope.luck >= all.luck ? "+" : ""}${num(scope.luck - all.luck)}`;
  return `<div class="dl-metrics">${metrics.map(([key, label]) => `
    <div><span>${label}</span><strong>${metric(scope, key)}</strong><small>Campaign ${metric(all, key)}</small></div>`).join("")}
    <div><span>Luck difference</span><strong>${delta}</strong><small>vs. campaign</small></div>
  </div>`;
}

function diceChips(dice) {
  return dice.map(die => {
    const state = kind(die);
    const description = `d${die.faces} rolled ${die.value} · ${state}`;
    return `<span class="dl-die dl-${state}" title="${description}" aria-label="${description}">${die.value}<small>d${die.faces}</small></span>`;
  }).join("");
}

function history(rows, limit) {
  if (!rows.length) return '<p class="dl-empty">No rolls in this view yet.</p>';
  return `<ol class="dl-history">${rows.slice(-limit).reverse().map(row => `
    <li><div><strong>${escape(row.formula || "Roll")}</strong> <span>→ ${escape(row.total ?? "—")}</span>
      <small>${escape(row.name)} · ${escape(date(row.at))}</small>
      ${row.targets.length ? `<small>Targets · ${row.targets.map(target => escape(target.name)).join(", ")}</small>` : ""}
    </div><div class="dl-dice">${diceChips(row.dice)}</div></li>`).join("")}</ol>
    ${rows.length > limit ? '<button type="button" data-dl="more">Show older rolls</button>' : ""}`;
}

function table(rows) {
  const players = byPlayer(rows);
  if (!players.length) return '<p class="dl-empty">No player rolls in this view yet.</p>';
  return `<div class="dl-table"><table><thead><tr><th>Player</th>${metrics.map(([, label]) => `<th>${label}</th>`).join("")}</tr></thead>
    <tbody>${players.map(player => `<tr><th scope="row">${escape(player.name)}</th>
    ${metrics.map(([key]) => `<td>${metric(player, key)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

function notable(rows) {
  const runs = moments(rows).reverse();
  return runs.length ? runs.map(run => `<details class="dl-moment"><summary>${escape(run.name)} · ${streaks[run.kind].label} · ${run.dice.length} dice</summary>
    <ol>${run.dice.map(die => `<li>${escape(date(die.row.at))} · ${escape(die.row.formula)} · ${die.value} on d${die.faces}</li>`).join("")}</ol></details>`).join("")
    : '<p class="dl-empty">No streaks to show yet.</p>';
}

function observations(dice) {
  const notes = [];
  if (dice.length >= 8) {
    const middle = Math.floor(dice.length / 2);
    const average = items => items.reduce((sum, die) => sum + luck(die), 0) / items.length;
    const diff = average(dice.slice(middle)) - average(dice.slice(0, middle));
    if (Math.abs(diff) >= 8) notes.push(`Luck ${diff < 0 ? "cooled off" : "heated up"} in the second half (${num(Math.abs(diff))} points).`);
  }
  let longest = 0;
  let dry = 0;
  for (const die of dice) {
    dry = kind(die) === "crit" ? 0 : dry + 1;
    longest = Math.max(longest, dry);
  }
  if (longest >= 8 && dice.some(die => die.faces === 20)) notes.push(`${longest} kept dice in a row without a natural 20.`);
  if (!notes.length) notes.push("No marked change in luck or long crit drought in this view.");
  return `<ul>${notes.map(note => `<li>${note}</li>`).join("")}</ul>`;
}

function graph(canvas, dice) {
  const context = canvas.getContext("2d");
  if (!context) return;
  const width = canvas.width;
  const height = canvas.height;
  const points = dice.map((_, index) => {
    const window = dice.slice(Math.max(0, index - 9), index + 1);
    return window.reduce((sum, die) => sum + luck(die), 0) / window.length;
  });
  const x = index => 38 + index / Math.max(1, points.length - 1) * (width - 50);
  const y = score => 12 + (100 - score) * (height - 24) / 100;
  context.font = "14px sans-serif";
  for (const score of [0, 50, 100]) {
    context.strokeStyle = "#64748b";
    context.fillStyle = "#cbd5e1";
    context.fillText(score, 3, y(score) + 4);
    context.beginPath();
    context.moveTo(35, y(score));
    context.lineTo(width - 8, y(score));
    context.stroke();
  }
  context.strokeStyle = "#f0b66c";
  context.lineWidth = 2;
  context.beginPath();
  points.forEach((point, index) => {
    if (index === 0) context.moveTo(x(index), y(point));
    else context.lineTo(x(index), y(point));
  });
  context.stroke();
  dice.forEach((die, index) => {
    const state = kind(die);
    if (state !== "crit" && state !== "fumble" && points.length > 1) return;
    context.fillStyle = state === "crit" ? "#6ee7b7" : state === "fumble" ? "#fda4af" : "#f0b66c";
    context.beginPath();
    context.arc(x(index), y(points[index]), 4, 0, 2 * Math.PI);
    context.fill();
  });
}

export function makeLedger(ApplicationV2, api) {
  return class DiceLedger extends ApplicationV2 {
    static DEFAULT_OPTIONS = {
      id: "dice-ledger-window", classes: ["dice-ledger-window"],
      position: { width: 850, height: 720 }, window: { title: "Dice Ledger", resizable: true }
    };

    tab = "ledger";
    scope = "all";
    player = "all";
    die = "all";
    timeframe = "all";
    slide = 0;
    limit = 30;
    graphDice = [];

    async _renderHTML() {
      const { sessions, rows } = api.snapshot();
      const live = sessions.find(session => session.endedAt === null);
      const selected = this.scope === "live" ? live : sessions.find(session => session.id === this.scope);
      const slice = this.scope === "all" ? rows : this.scope === "outside" ? rows.filter(row => row.sessionId === null)
        : selected ? rows.filter(row => row.sessionId === selected.id) : [];
      const wrapper = document.createElement("div");
      wrapper.className = `dl-shell dl-theme-${api.getTheme() === "paper" ? "paper" : "ink"}`;
      const tabs = [["ledger", "My Ledger"], ["table", "Table Stats"], ["recap", "Recap"], ["lab", "Dice Lab"]];
      const scopes = [["live", live ? `Live · ${live.name}` : "Live · No session"], ["all", "Full campaign"],
        ["outside", "Between sessions"], ...sessions.filter(session => session.endedAt !== null).reverse()
          .map(session => [session.id, `Archive · ${session.name}`])];
      const controls = api.activeGM() ? live
        ? '<button type="button" data-dl="end">Archive session</button>'
        : `<form data-dl="start"><input aria-label="Session name" name="name" maxlength="80" placeholder="Session ${sessions.length + 1}">
          <button type="submit">Start session</button></form>` : "";

      let body;
      if (this.tab === "ledger") {
        const mine = slice.filter(row => row.player === game.user.id);
        body = `<h2>${escape(game.user.name)}’s Dice Ledger</h2>${comparison(mine, rows.filter(row => row.player === game.user.id))}
          <h3>Roll history</h3>${history(mine, this.limit)}`;
      } else if (this.tab === "table") {
        body = `<h2>Table Stats</h2>${comparison(slice, rows)}${table(slice)}<h3>Roll history</h3>${history(slice, this.limit)}`;
      } else if (this.tab === "recap") {
        body = this.recap(selected, slice, sessions, rows);
      } else {
        body = this.lab(slice, sessions, rows);
      }

      wrapper.innerHTML = `<header class="dl-toolbar"><label>History <select data-dl="scope">${selects(scopes, this.scope)}</select></label>
        <label>Theme <select data-dl="theme">${selects([["ink", "Midnight"], ["paper", "Parchment"]], api.getTheme())}</select></label>
        ${controls}</header>
        <nav class="dl-tabs" aria-label="Dice Ledger views">${tabs.map(([key, label]) =>
          `<button type="button" data-dl="tab" data-value="${key}" aria-pressed="${key === this.tab}">${label}</button>`).join("")}</nav>
        <main class="dl-body">${body}</main>`;
      wrapper.addEventListener("click", event => this.click(event).catch(api.report));
      wrapper.addEventListener("change", event => this.change(event).catch(api.report));
      wrapper.addEventListener("submit", event => {
        if (!event.target.matches('[data-dl="start"]')) return;
        event.preventDefault();
        const name = new FormData(event.target).get("name").trim();
        api.change(list => {
          if (list.some(session => session.endedAt === null)) throw new Error("A session is already running.");
          list.push({ id: api.randomId(), name: name || `Session ${list.length + 1}`, startedAt: Date.now(), endedAt: null });
        }).then(() => {
          this.scope = "live";
          this.slide = 0;
          return this.render();
        }).catch(api.report);
      });
      return wrapper;
    }

    _replaceHTML(result, content) {
      const previous = content.querySelector(".dl-body");
      const scroll = previous?.scrollTop ?? 0;
      const focused = content.contains(document.activeElement) ? document.activeElement : null;
      const oldInput = content.querySelector('input[name="name"]');
      const newInput = result.querySelector('input[name="name"]');
      if (oldInput && newInput) newInput.value = oldInput.value;
      const openMoments = new Set([...content.querySelectorAll(".dl-moment[open] > summary")].map(item => item.textContent));
      content.replaceChildren(result);
      if (focused === oldInput && focused && newInput) {
        newInput.focus();
        newInput.setSelectionRange(focused.selectionStart, focused.selectionEnd);
      } else if (focused?.dataset.dl) {
        const replacement = [...result.querySelectorAll("[data-dl]")].find(item =>
          item.dataset.dl === focused.dataset.dl && item.dataset.value === focused.dataset.value);
        replacement?.focus({ preventScroll: true });
      }
      result.querySelector(".dl-body").scrollTop = scroll;
      for (const item of result.querySelectorAll(".dl-moment")) {
        if (openMoments.has(item.querySelector("summary").textContent)) item.open = true;
      }
      const canvas = result.querySelector("canvas");
      if (canvas) graph(canvas, this.graphDice);
    }

    async click(event) {
      const button = event.target.closest("button[data-dl]");
      if (!button || button.disabled) return;
      const action = button.dataset.dl;
      if (action === "end") {
        button.disabled = true;
        try {
          await api.change(sessions => {
            const session = sessions.find(entry => entry.endedAt === null);
            if (!session) throw new Error("There is no live session to archive.");
            session.endedAt = Date.now();
            this.scope = session.id;
          });
          this.tab = "recap";
          this.slide = 0;
        } finally {
          button.disabled = false;
        }
      }
      if (action === "tab") {
        this.tab = button.dataset.value;
        this.limit = 30;
        button.closest(".dl-shell").querySelector(".dl-body").scrollTop = 0;
      }
      if (action === "previous") this.slide--;
      if (action === "next") this.slide++;
      if (action === "more") this.limit += 30;
      await this.render();
    }

    async change(event) {
      const { dl } = event.target.dataset;
      if (!dl) return;
      if (dl === "theme") {
        await api.setTheme(event.target.value);
        return;
      }
      if (!["scope", "player", "die", "timeframe"].includes(dl)) return;
      this[dl] = event.target.value;
      if (dl === "scope") {
        this.slide = 0;
        this.limit = 30;
      }
      await this.render();
    }

    recap(session, rows, sessions, campaign) {
      if (!session) return '<h2>Session Recap</h2><p class="dl-empty">Choose a live or archived session.</p>';
      const { broken } = campaignRecords(sessions, campaign);
      const records = (broken.get(session.id) ?? []).map(({ candidate, previous }) => ({
        record: true, title: candidate.type, name: candidate.name,
        detail: `${num(candidate.value, candidate.type.endsWith("est session") ? 1 : 0)} · Previously ${previous.name}
          with ${num(previous.value, previous.type.endsWith("est session") ? 1 : 0)} in ${previous.session}`
      }));
      const slides = [...awards(rows), ...records];
      this.slide = Math.min(Math.max(this.slide, 0), Math.max(0, slides.length - 1));
      const slide = slides[this.slide];
      const ceremony = slide ? `<section class="dl-ceremony${slide.record ? " dl-record" : ""}" aria-live="polite">
        ${slide.record ? '<strong class="dl-record-flag">RECORD BROKEN</strong>' : ""}
        <h3>${escape(slide.title)}</h3><strong>${escape(slide.name)}</strong><p>${escape(slide.detail)}</p>
        <div class="dl-pager"><button type="button" data-dl="previous"${this.slide === 0 ? " disabled" : ""}>Previous</button>
        <span>${this.slide + 1} / ${slides.length}</span>
        <button type="button" data-dl="next"${this.slide >= slides.length - 1 ? " disabled" : ""}>Next</button></div>
      </section>` : '<p class="dl-empty">Awards appear when players roll.</p>';
      const rivals = rivalries(rows);
      return `<h2>${escape(session.name)} · ${session.endedAt === null ? "Live Recap" : "Session Recap"}</h2>
        ${ceremony}<h3>Notable moments</h3>${notable(rows)}
        <h3>NPC rivalries</h3>${rivals.length ? rivals.map(({ target, rows }) => `
          <details class="dl-moment"><summary>${escape(target.name)}</summary>${table(rows)}</details>`).join("")
          : '<p class="dl-empty">No rolls with selected NPC targets.</p>'}`;
    }

    lab(scope, sessions, campaign) {
      const players = byPlayer(scope);
      const sizes = [...new Set(scope.flatMap(row => row.dice.map(die => die.faces)))].sort((a, b) => a - b);
      const player = players.some(entry => entry.player === this.player) ? this.player : "all";
      const die = sizes.includes(Number(this.die)) ? Number(this.die) : "all";
      const cutoff = Number(this.timeframe);
      const timeFiltered = cutoff ? scope.filter(row => row.at >= Date.now() - cutoff * 86400000) : scope;
      const filtered = timeFiltered.filter(row => player === "all" || row.player === player)
        .flatMap(row => row.dice).filter(result => die === "all" || result.faces === die);
      const kept = filtered.filter(result => result.kept);
      this.graphDice = kept.slice(-200);
      const records = campaignRecords(sessions, campaign).records;
      return `<h2>Dice Lab</h2><div class="dl-filters">
        <label>Player <select data-dl="player">${selects([["all", "All players"], ...players.map(p => [p.player, p.name])], player)}</select></label>
        <label>Die <select data-dl="die">${selects([["all", "All dice"], ...sizes.map(size => [size, `d${size}`])], die)}</select></label>
        <label>Timeframe <select data-dl="timeframe">${selects([["all", "Entire selection"], [1, "Last 24 hours"], [7, "Last 7 days"], [30, "Last 30 days"]], this.timeframe)}</select></label>
        </div><h3>Momentum</h3>${kept.length ? `
          <canvas width="760" height="190" role="img" aria-label="Luck over the latest ${this.graphDice.length} kept dice, averaged over up to ten dice per point."></canvas>
          <p class="dl-legend">Last ${this.graphDice.length} kept dice · 10-die rolling average · <span>● Crit</span> · <span>● Fumble</span></p>
          ${observations(kept)}` : '<p class="dl-empty">No kept dice match these filters.</p>'}
        <h3>Recent dice</h3><div class="dl-dice">${diceChips(filtered.slice(-72).reverse()) || "No dice match these filters."}</div>
        <h3>Campaign records</h3>${records.length ? `<ul class="dl-record-list">${records.map(record => `
          <li><strong>${escape(record.type)}</strong><span>${escape(record.name)} · ${num(record.value, record.type.endsWith("est session") ? 1 : 0)}
          · ${escape(record.session)}</span></li>`).join("")}</ul>`
          : '<p class="dl-empty">Campaign records start with the first archived session.</p>'}`;
    }
  };
}
