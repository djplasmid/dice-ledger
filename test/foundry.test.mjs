import test from "node:test";
import assert from "node:assert/strict";

test("Foundry hooks persist public roll messages once and remove them if made private", async () => {
  const handlers = new Map();
  const settings = new Map();
  const messages = new Map();
  const module = {};
  const activeGM = { id: "gm", isGM: true };
  const ready = [];
  globalThis.Hooks = {
    once(name, fn) { this.on(name, fn); },
    on(name, fn) { handlers.set(name, fn); }
  };
  const windowCalls = [];
  class ApplicationV2 {
    async render(options) { windowCalls.push(["render", options]); }
    bringToFront() { windowCalls.push(["bringToFront"]); }
  }
  globalThis.foundry = { applications: { api: { ApplicationV2 } } };
  globalThis.ui = {};
  globalThis.HTMLElement = class {};
  globalThis.game = {
    ready: true, user: activeGM, users: { activeGM }, modules: new Map([["dice-ledger", module]]),
    messages: { [Symbol.iterator]: () => messages.values() },
    keybindings: { register() {} },
    settings: {
      register(id, key, definition) { settings.set(key, { definition, value: definition.default }); },
      get(id, key) { return settings.get(key).value; },
      async set(id, key, value) {
        const setting = settings.get(key);
        setting.value = structuredClone(value);
        setting.definition.onChange?.(setting.value);
        ready.shift()?.();
      }
    }
  };

  const saved = () => new Promise(resolve => ready.push(resolve));
  function fire(name, ...args) { handlers.get(name)(...args); }
  await import("../scripts/main.mjs");
  fire("init");
  assert.equal(typeof module.api.open, "function");
  const createdButtons = [];
  const chatDocument = new EventTarget();
  chatDocument.createElement = () => {
    const button = { matches: selector => selector === "button.dice-ledger-launch" };
    createdButtons.push(button);
    return button;
  };
  class ChatPanel extends HTMLElement {
    ownerDocument = chatDocument;

    prepend(button) {
      if (button.parentElement) button.parentElement.firstElementChild = null;
      this.firstElementChild = button;
      button.parentElement = this;
    }
  }
  const panel = new ChatPanel();
  const replacement = new ChatPanel();
  fire("renderChatLog", {}, panel);
  fire("renderChatLog", {}, panel);
  fire("renderChatLog", {}, replacement);
  assert.deepEqual(createdButtons.map(button => button.textContent), ["Dice Ledger"]);
  assert.equal(panel.firstElementChild, null);
  assert.equal(replacement.firstElementChild, createdButtons[0]);
  assert.equal(handlers.has("renderChatInput"), false);
  const click = new Event("click");
  const rerenderedButton = { ...replacement.firstElementChild };
  click.composedPath = () => [rerenderedButton, replacement, chatDocument];
  chatDocument.dispatchEvent(click);
  await Promise.resolve();
  assert.deepEqual(windowCalls, [["render", { force: true }], ["bringToFront"]]);
  const initialized = saved();
  fire("ready");
  await initialized;

  const message = {
    id: "roll", author: { id: "p", name: "Player" }, timestamp: Date.now(),
    rolls: [{ formula: "d20", total: 20, dice: [{ faces: 20, results: [{ result: 20 }] }] }]
  };
  messages.set(message.id, message);
  const created = saved();
  fire("createChatMessage", message);
  fire("createChatMessage", message);
  await created;
  const history = () => game.settings.get("dice-ledger", "history").messages;
  assert.equal(history().roll.length, 1);
  assert.equal(history().roll[0].sessionId, null);

  const removed = saved();
  message.whisper = [{ id: "gm" }];
  fire("updateChatMessage", message, { whisper: message.whisper });
  await removed;
  assert.deepEqual(history(), {});

  const setting = settings.get("includeGm");
  assert.equal(setting.value, false);
  const gmRoll = { ...message, id: "gmRoll", author: { ...activeGM, name: "GM" }, whisper: [] };
  const privateGmRoll = { ...gmRoll, id: "privateGmRoll", whisper: [activeGM] };
  messages.set(gmRoll.id, gmRoll);
  messages.set(privateGmRoll.id, privateGmRoll);
  fire("createChatMessage", gmRoll);
  assert.deepEqual(history(), {});

  const recovered = saved();
  setting.value = true;
  setting.definition.onChange(true);
  await recovered;
  assert.deepEqual(Object.keys(history()), ["gmRoll"]);
  assert.equal(history().gmRoll[0].isGM, true);

  const captured = saved();
  const nextGmRoll = { ...gmRoll, id: "nextGmRoll" };
  messages.set(nextGmRoll.id, nextGmRoll);
  fire("createChatMessage", nextGmRoll);
  await captured;
  assert.deepEqual(Object.keys(history()), ["gmRoll", "nextGmRoll"]);

  game.system = { id: "dnd5e" };
  const kobold = { documentName: "Token", actorId: "koboldActor", actor: {} };
  const tokens = new Map([
    ["kobold", kobold], ["hidden", { ...kobold, hidden: true }], ["pc", { ...kobold, actor: { hasPlayerOwner: true } }]
  ]);
  globalThis.fromUuidSync = uuid => tokens.get(uuid);
  const renamed = saved();
  nextGmRoll.type = "attack";
  nextGmRoll.system = { evaluatedTargets: [
    { token: "kobold", name: "Kobold Warrior", ac: 12 },
    { token: "hidden", name: "Hidden Archer" },
    { token: "pc", name: "Player Character" },
    { token: "missing", name: "Missing Token" }
  ] };
  fire("updateChatMessage", nextGmRoll, { system: nextGmRoll.system });
  await renamed;
  assert.deepEqual(history().nextGmRoll[0].targets, [{ id: "koboldActor", name: "Kobold Warrior" }]);
});
