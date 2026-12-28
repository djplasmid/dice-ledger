// Foundry v13 roll modes and v14 message modes both resolve to these document fields.
export function isPublicMessage(message) {
  return !message.blind && !message.whisper?.length && message.isContentVisible !== false;
}

export function readMessage(message, { includeGm = false } = {}) {
  const author = message.author;
  if (!author || (author.isGM && !includeGm) || !isPublicMessage(message)) return [];
  const rawTargets = message.flags?.["dice-ledger"]?.targets;
  const targets = Array.isArray(rawTargets)
    ? [...new Map(rawTargets.filter(target => typeof target?.id === "string" && typeof target.name === "string")
      .map(({ id, name }) => [id, { id, name }])).values()] : [];
  return (message.rolls ?? []).flatMap((entry, index) => {
    const roll = typeof entry === "string" ? foundry.dice.Roll.fromJSON(entry) : entry;
    const dice = (roll.dice ?? []).flatMap(term => {
      if (!Number.isInteger(term.faces) || term.faces < 2) return [];
      return term.results.filter(result => Number.isInteger(result.result)
        && result.result >= 1 && result.result <= term.faces).map(result => ({
        faces: term.faces,
        value: result.result,
        kept: result.active !== false && !result.discarded && !result.rerolled
      }));
    });
    if (!dice.length) return [];
    return [{
      id: `${message.id}:${index}`, messageId: message.id,
      at: message.timestamp, player: author.id, name: author.name,
      ...(author.isGM ? { isGM: true } : {}),
      formula: roll.formula ?? "", total: roll.total, dice, targets
    }];
  });
}

export const order = (a, b) => a.at - b.at || a.id.localeCompare(b.id, undefined, { numeric: true });
export const luck = die => 100 * (die.value - 1) / (die.faces - 1);

export function extreme(entries, better) {
  return entries.reduce((best, entry) => best === undefined || better(entry, best) ? entry : best, undefined);
}

export function summarize(rows, faces = 0) {
  const dice = rows.flatMap(row => row.dice).filter(die => !faces || die.faces === faces);
  const kept = dice.filter(die => die.kept);
  const d20 = kept.filter(die => die.faces === 20);
  const average = (items, measure) => items.length
    ? items.reduce((sum, item) => sum + measure(item), 0) / items.length : null;
  return {
    rolls: rows.length, dice: dice.length, kept: kept.length,
    crits: d20.filter(die => die.value === 20).length,
    fumbles: d20.filter(die => die.value === 1).length,
    average: average(kept, die => die.value), luck: average(kept, luck)
  };
}

export function byPlayer(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.player)) groups.set(row.player, []);
    groups.get(row.player).push(row);
  }
  return [...groups.values()].map(group => ({
    player: group[0].player, name: group.at(-1).name, rows: group, ...summarize(group)
  }));
}

export const streaks = {
  crit: { label: "Crit streak", minimum: 2, eligible: die => die.faces === 20, match: die => die.value === 20 },
  fumble: { label: "Fumble streak", minimum: 2, eligible: die => die.faces === 20, match: die => die.value === 1 },
  hot: { label: "Hot streak", minimum: 3, eligible: () => true, match: die => luck(die) >= 75 },
  cold: { label: "Cold streak", minimum: 3, eligible: () => true, match: die => luck(die) <= 25 }
};

export function moments(rows) {
  const found = [];
  for (const player of byPlayer([...rows].sort(order))) {
    for (const [kind, rule] of Object.entries(streaks)) {
      let run = [];
      function finish() {
        if (run.length >= rule.minimum) found.push({ kind, name: player.name, dice: run });
        run = [];
      }
      for (const row of player.rows) {
        for (const die of row.dice) {
          if (!die.kept || !rule.eligible(die)) continue;
          if (rule.match(die)) run.push({ ...die, row });
          else finish();
        }
      }
      finish();
    }
  }
  return found.sort((a, b) => order(a.dice[0].row, b.dice[0].row));
}

export function awards(rows) {
  const players = byPlayer(rows);
  const awards = [];
  function pick(title, candidates, measure, format, direction = 1) {
    candidates = candidates.filter(entry => Number.isFinite(measure(entry)));
    const best = extreme(candidates, (a, b) => direction * (measure(a) - measure(b)) > 0);
    if (!best) return;
    const winners = candidates.filter(entry => Math.abs(measure(entry) - measure(best)) < 1e-9);
    awards.push({ title, name: [...new Set(winners.map(entry => entry.name))].join(", "), detail: format(best) });
  }
  const luckText = entry => `${entry.luck.toFixed(1)} luck · ${entry.kept} kept dice`;
  pick("Lady Luck’s Favorite", players, p => p.luck, luckText);
  pick("Cursed by the Dice Gods", players, p => p.luck, luckText, -1);
  pick("The Critical Machine", players.filter(p => p.crits), p => p.crits, p => `${p.crits} natural 20s`);
  pick("Fumble Royalty", players.filter(p => p.fumbles), p => p.fumbles, p => `${p.fumbles} natural 1s`);
  pick("The Dice Hog", players, p => p.dice, p => `${p.dice} dice thrown`);
  const faces = players.flatMap(player => {
    const counts = new Map();
    for (const die of player.rows.flatMap(row => row.dice).filter(die => die.kept)) {
      const key = `${die.value} on d${die.faces}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts].filter(([, count]) => count >= 2).map(([face, count]) => ({ name: player.name, face, count }));
  });
  const frequent = extreme(faces, (a, b) => a.count > b.count);
  if (frequent) awards.push({
    title: "Lucky Number",
    name: [...new Set(faces.filter(face => face.count === frequent.count).map(face => `${face.name} · ${face.face}`))].join(", "),
    detail: `${frequent.count} appearances each`
  });
  const runs = moments(rows);
  for (const [kind, title] of [["hot", "On a Hot Streak"], ["cold", "In the Deep Freeze"]]) {
    pick(title, runs.filter(run => run.kind === kind), run => run.dice.length, run => `${run.dice.length} consecutive dice`);
  }
  for (const { target, rows: group } of rivalries(rows)) {
    const contenders = byPlayer(group);
    pick(`Nemesis of ${target.name}`, contenders.filter(p => p.luck > 50), p => p.luck, luckText);
    pick(`${target.name}’s Favorite Victim`, contenders.filter(p => p.luck < 50), p => p.luck, luckText, -1);
  }
  return awards;
}

export function rivalries(rows) {
  const targets = new Map();
  for (const row of rows) {
    for (const target of row.targets) {
      if (!targets.has(target.id)) targets.set(target.id, { target, rows: [] });
      const rivalry = targets.get(target.id);
      if (rivalry.target.name === "Unnamed NPC" && target.name !== "Unnamed NPC") rivalry.target = target;
      rivalry.rows.push(row);
    }
  }
  return [...targets.values()];
}

export function recordCandidates(session, rows) {
  const candidates = [];
  for (const player of byPlayer(rows)) {
    candidates.push({ type: "Most dice in one session", value: player.dice, name: player.name });
    if (player.kept >= 10) {
      candidates.push({ type: "Hottest session", value: player.luck, name: player.name });
      candidates.push({ type: "Coldest session", value: player.luck, name: player.name, lower: true });
    }
    if (player.crits) candidates.push({ type: "Most crits in one session", value: player.crits, name: player.name });
    if (player.fumbles) candidates.push({ type: "Most fumbles in one session", value: player.fumbles, name: player.name });
  }
  for (const run of moments(rows)) {
    candidates.push({ type: `Longest ${run.kind} streak`, value: run.dice.length, name: run.name });
  }
  return candidates.map(candidate => ({ ...candidate, session: session.name, sessionId: session.id }));
}

export function campaignRecords(sessions, rows) {
  const records = new Map();
  const broken = new Map();
  const sessionRows = Map.groupBy(rows, row => row.sessionId);
  for (const session of sessions.filter(session => session.endedAt !== null)) {
    const best = new Map();
    for (const candidate of recordCandidates(session, sessionRows.get(session.id) ?? [])) {
      const previous = best.get(candidate.type);
      if (!previous || beats(candidate, previous)) best.set(candidate.type, candidate);
    }
    for (const [type, candidate] of best) {
      const previous = records.get(type);
      if (previous && !beats(candidate, previous)) continue;
      records.set(type, candidate);
      if (!previous) continue;
      if (!broken.has(session.id)) broken.set(session.id, []);
      broken.get(session.id).push({ candidate, previous });
    }
  }
  return { records: [...records.values()], broken };
}

function beats(candidate, previous) {
  const difference = candidate.value - previous.value;
  return (candidate.lower ? -difference : difference) > 1e-9;
}

