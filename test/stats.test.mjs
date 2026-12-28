import test from "node:test";
import assert from "node:assert/strict";
import { awards, campaignRecords, moments, readMessage, summarize } from "../scripts/stats.mjs";

const die = (value, faces = 20, kept = true) => ({ value, faces, kept });
const row = (at, dice, sessionId = "a", name = "Ada", targets = []) => ({
  at, id: String(at), dice, sessionId, name, player: name, targets
});

test("counts actual dice thrown while computing luck and d20 extrema from kept dice", () => {
  const stats = summarize([row(1, [die(20, 20, false), die(1), die(6, 6), die(20)])]);
  assert.deepEqual(stats, { rolls: 1, dice: 4, kept: 3, crits: 1, fumbles: 1, average: 9, luck: 200 / 3 });
  assert.equal(summarize([]).luck, null);
});

test("reads multi-roll chat with discarded dice and excludes private or GM chat", () => {
  const roll = {
    formula: "2d20kh", total: 20,
    dice: [{ faces: 20, results: [{ result: 1, active: false }, { result: 20, active: true }] }]
  };
  const message = { id: "m", author: { id: "a", name: "Ada" }, timestamp: 100, rolls: [roll, roll] };
  assert.deepEqual(readMessage(message).map(row => row.id), ["m:0", "m:1"]);
  assert.deepEqual(readMessage(message)[0].dice, [die(1, 20, false), die(20)]);
  assert.deepEqual(readMessage({ ...message, blind: true }), []);
  assert.deepEqual(readMessage({ ...message, whisper: [{}] }), []);
  assert.deepEqual(readMessage({ ...message, isContentVisible: false }), []);
  const gmMessage = { ...message, author: { id: "gm", name: "GM", isGM: true } };
  assert.deepEqual(readMessage(gmMessage), []);
  assert.equal(readMessage(gmMessage, { includeGm: true })[0].isGM, true);
  assert.deepEqual(readMessage({ ...gmMessage, whisper: [{}] }, { includeGm: true }), []);
  assert.deepEqual(readMessage({ ...gmMessage, blind: true }, { includeGm: true }), []);
});

test("detects per-player streaks and ties despite interleaving and discarded dice", () => {
  const rows = [row(1, [die(20)]), row(2, [die(20), die(20)], "a", "Bryn"),
    row(3, [die(1, 20, false), die(20)]), row(4, [die(6, 6)])];
  const runs = moments(rows);
  assert.deepEqual(runs.filter(run => run.kind === "crit").map(run => run.dice.length), [2, 2]);
  assert.equal(runs.find(run => run.kind === "hot").dice.length, 3);
  assert.equal(awards(rows).find(award => award.title === "The Critical Machine").name, "Ada, Bryn");
});

test("NPC awards use only the rolls associated with each target", () => {
  const target = { id: "npc", name: "Dragon" };
  const results = awards([row(1, [die(20)], "a", "Ada", [target]), row(2, [die(1)], "a", "Bryn", [target]),
    row(3, [die(1), die(1), die(1)])]);
  assert.equal(results.find(award => award.title === "Nemesis of Dragon").name, "Ada");
  assert.equal(results.find(award => award.title === "Dragon’s Favorite Victim").name, "Bryn");
});

test("archived records distinguish first holders, ties and strict replacements", () => {
  const sessions = [
    { id: "a", name: "One", endedAt: 10 }, { id: "b", name: "Two", endedAt: 20 },
    { id: "c", name: "Three", endedAt: 30 }, { id: "d", name: "Live", endedAt: null }
  ];
  const rows = [row(1, [die(20), die(20)]), row(11, [die(20), die(20)], "b", "Bryn"),
    row(21, [die(20), die(20), die(20)], "c", "Cato"), row(31, Array(20).fill(die(20)), "d", "Dara")];
  const { records, broken } = campaignRecords(sessions, rows);
  assert.deepEqual([...broken.keys()], ["c"]);
  assert.equal(records.find(record => record.type === "Longest crit streak").name, "Cato");
  assert.equal(broken.get("c").find(record => record.candidate.type === "Longest crit streak").previous.name, "Ada");
});

test("coldest and hottest records require ten kept dice and use normalized values", () => {
  const sessions = [{ id: "a", name: "One", endedAt: 10 }, { id: "b", name: "Two", endedAt: 20 }];
  const rows = [row(1, Array(10).fill(die(2, 4))), row(11, Array(10).fill(die(3, 4)), "b", "Bryn"),
    row(12, Array(9).fill(die(1, 4)), "b", "Cato")];
  const { records, broken } = campaignRecords(sessions, rows);
  assert.equal(records.find(record => record.type === "Coldest session").name, "Ada");
  assert.equal(broken.get("b").find(record => record.candidate.type === "Hottest session").previous.name, "Ada");
});
