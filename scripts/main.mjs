import { isPublicMessage, order, readMessage } from "./stats.mjs";
import { makeLedger } from "./window.mjs";

const ID = "dice-ledger";
const get = key => game.settings.get(ID, key);
const set = (key, value) => game.settings.set(ID, key, value);
const activeGM = () => game.users.activeGM?.id === game.user.id;
const pending = new Map();
let queue = Promise.resolve();
let timer;
let ledger;
let launcher;
const launcherDocuments = new WeakSet();
let refreshScheduled = false;

function refresh() {
  if (!ledger?.rendered || refreshScheduled) return;
  refreshScheduled = true;
  requestAnimationFrame(() => {
    refreshScheduled = false;
    if (ledger.rendered) ledger.render().catch(console.error);
  });
}

function sessionAt(sessions, at) {
  return sessions.findLast(session => at >= session.startedAt
    && (session.endedAt === null || at < session.endedAt))?.id ?? null;
}

function snapshot() {
  const state = get("history");
  const rows = new Map(Object.entries(state.messages));
  if (state.startedAt !== null) {
    for (const [id, entry] of pending) {
      rows.set(id, entry.rows.filter(row => row.at >= state.startedAt)
        .map(row => ({ ...row, sessionId: sessionAt(state.sessions, row.at) })));
    }
  }
  const includeGm = get("includeGm");
  return {
    sessions: state.sessions,
    rows: [...rows.values()].flat().filter(row => includeGm || !row.isGM).sort(order)
  };
}

function write({ recover = false, change } = {}) {
  const operation = queue.then(async () => {
    if (!activeGM()) {
      if (change) throw new Error("Only the active GM can manage sessions.");
      return;
    }
    const current = get("history");
    const startedAt = current.startedAt ?? Date.now();
    const sessions = current.sessions.map(session => ({ ...session }));
    change?.(sessions);
    const messages = { ...current.messages };
    const batch = [...pending];
    let dirty = startedAt !== current.startedAt || Boolean(change);
    function update(id, rows) {
      const next = rows.filter(row => row.at >= startedAt)
        .map(row => ({ ...row, sessionId: sessionAt(sessions, row.at) }));
      if (JSON.stringify(messages[id] ?? []) === JSON.stringify(next)) return;
      if (next.length) messages[id] = next;
      else delete messages[id];
      dirty = true;
    }
    if (recover) {
      for (const message of game.messages) {
        if (message.timestamp >= startedAt && !skipPublicGm(message)) {
          update(message.id, extract(message));
        }
      }
    }
    for (const [id, entry] of batch) update(id, entry.rows);
    if (dirty) await set("history", { startedAt, sessions, messages });
    for (const [id, entry] of batch) {
      if (pending.get(id) === entry) pending.delete(id);
    }
    refresh();
  });
  queue = operation.catch(() => {});
  return operation;
}

function report(error) {
  console.error(ID, error);
  ui.notifications.error(`Dice Ledger: ${error.message}`);
}

function extract(message) {
  try {
    const rows = readMessage(message, { includeGm: get("includeGm") });
    if (rows.length && game.system?.id === "dnd5e" && message.type === "attack") {
      const cardTargets = attackCardTargets(message);
      for (const row of rows) {
        const targets = new Map(row.targets.map(target => [target.id, target]));
        for (const target of cardTargets) targets.set(target.id, target);
        row.targets = [...targets.values()];
      }
    }
    return rows;
  } catch (error) {
    console.warn(ID, "Could not read roll", message.id, error);
    return [];
  }
}

function attackCardTargets(message) {
  // D&D5e renders evaluated target names on visible attack cards independently of AC/result visibility.
  return (message.system?.evaluatedTargets ?? []).flatMap(target => {
    if (typeof target.name !== "string" || !target.name.trim() || typeof target.token !== "string") return [];
    const token = fromUuidSync(target.token);
    if (token?.documentName !== "Token" || token.hidden || !token.actor || token.actor.hasPlayerOwner) return [];
    return [{ id: token.actorId ?? token.uuid, name: target.name }];
  });
}

function skipPublicGm(message) {
  return message.author?.isGM && !get("includeGm") && isPublicMessage(message);
}

function track(message) {
  if (skipPublicGm(message)) return;
  const rows = extract(message);
  if (!rows.length && !pending.has(message.id)
    && !Object.hasOwn(get("history").messages, message.id)) return;
  pending.set(message.id, { rows });
  refresh();
  if (!activeGM() || timer) return;
  timer = setTimeout(() => {
    timer = undefined;
    write().catch(report);
  }, 300);
}

async function open() {
  await ledger.render({ force: true });
  if (ledger.minimized) await ledger.maximize();
  ledger.bringToFront();
  return ledger;
}

Hooks.once("init", () => {
  const Ledger = makeLedger(foundry.applications.api.ApplicationV2, {
    snapshot, activeGM, getTheme: () => get("theme"), setTheme: theme => set("theme", theme),
    randomId: () => foundry.utils.randomID(),
    change: change => write({ recover: true, change }), report
  });
  ledger = new Ledger();
  game.settings.register(ID, "history", {
    scope: "world", config: false, type: Object,
    default: { startedAt: null, sessions: [], messages: {} },
    onChange: state => {
      for (const [id, entry] of pending) {
        const saved = state.messages[id] ?? [];
        if (saved.length === entry.rows.length && saved.every((row, index) => {
          const { sessionId, ...roll } = row;
          return JSON.stringify(roll) === JSON.stringify(entry.rows[index]);
        })) pending.delete(id);
      }
      refresh();
    }
  });
  game.settings.register(ID, "theme", {
    scope: "client", config: false, type: String, default: "ink", onChange: refresh
  });
  game.settings.register(ID, "includeGm", {
    name: "Include Public GM Rolls",
    hint: "Include public GM rolls in ledgers, stats, and awards. Private rolls are always excluded.",
    scope: "world", config: true, restricted: true, type: Boolean, default: false,
    onChange: enabled => {
      if (game.ready && enabled && activeGM()) write({ recover: true }).catch(report);
      refresh();
    }
  });
  game.keybindings.register(ID, "open", {
    name: "Open Dice Ledger", editable: [{ key: "KeyL", modifiers: ["Alt"] }],
    onDown: () => { if (game.ready) open().catch(report); return true; }
  });
  game.modules.get(ID).api = { open };
});

Hooks.once("ready", () => {
  attachLauncher(ui.chat?.element);
  if (activeGM()) write({ recover: true }).catch(report);
  else {
    const state = get("history");
    for (const message of game.messages) {
      if (message.timestamp >= (state.startedAt ?? Infinity) && !Object.hasOwn(state.messages, message.id)) {
        track(message);
      }
    }
  }
});

Hooks.on("preCreateChatMessage", (message, data, options, userId) => {
  if (game.user.id !== userId || game.user.isGM || !message.rolls?.length
    || !isPublicMessage(message)) return;
  const targets = new Map();
  for (const token of game.user.targets) {
    if (!token.isVisible || token.document.hidden || !token.actor || token.actor.hasPlayerOwner) continue;
    const id = token.document.actorId ?? token.document.uuid;
    // A token name can be concealed by the system or by the GM's nameplate settings.
    const name = token.document.displayName === CONST.TOKEN_DISPLAY_MODES.ALWAYS ? token.name : "Unnamed NPC";
    targets.set(id, { id, name });
  }
  if (targets.size) message.updateSource({ flags: { [ID]: { targets: [...targets.values()] } } });
});

Hooks.on("createChatMessage", track);
Hooks.on("updateChatMessage", (message, changes) => {
  if (["rolls", "whisper", "blind", "author", "flags", "system"].some(key => Object.hasOwn(changes, key))) track(message);
});
Hooks.on("userConnected", user => {
  if (user.isGM && activeGM()) write({ recover: true }).catch(report);
  refresh();
});

function attachLauncher(html) {
  const panel = html instanceof HTMLElement ? html : html?.[0];
  if (!panel) return;
  const owner = panel.ownerDocument;
  if (!launcherDocuments.has(owner)) {
    // Foundry can replace the Chat panel while retaining its markup.
    owner.addEventListener("click", event => {
      if (!game.ready || !event.composedPath().some(element => element.matches?.("button.dice-ledger-launch"))) return;
      open().catch(report);
    }, { capture: true });
    launcherDocuments.add(owner);
  }
  if (!launcher) {
    launcher = owner.createElement("button");
    launcher.type = "button";
    launcher.className = "dice-ledger-launch";
    launcher.textContent = "Dice Ledger";
  }
  if (panel.firstElementChild !== launcher) panel.prepend(launcher);
}

Hooks.on("renderChatLog", (app, html) => {
  attachLauncher(html);
});
