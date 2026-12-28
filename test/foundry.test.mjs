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
  globalThis.foundry = { applications: { api: { ApplicationV2: class {} } } };
  globalThis.ui = {};
  globalThis.HTMLElement = class {};
  globalThis.game = {
    user: activeGM, users: { activeGM }, modules: new Map([["dice-ledger", module]]),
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
  globalThis.document = { createElement: () => ({ addEventListener() {} }) };
  const buttons = [];
  const chatInput = {
    matches: selector => selector.includes("#chat-message"),
    before(button) {
      this.previousElementSibling = { matches: selector => selector === ".dice-ledger-launch" };
      buttons.push(button);
    }
  };
  fire("renderChatInput", {}, { "#chat-message": chatInput });
  fire("renderChatInput", {}, { "#chat-message": chatInput });
  assert.deepEqual(buttons.map(button => button.textContent), ["Dice Ledger"]);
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
});
