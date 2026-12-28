# Dice Ledger

Dice Ledger is a Foundry Virtual Tabletop v13 and v14 module for public dice results. It gives each player a personal ledger and the table a shared campaign history, recap ceremony, and Dice Lab.

## Install and play

1. In Foundry Setup, open **Add-on Modules → Install Module**, paste `https://github.com/djplasmid/dice-ledger/releases/latest/download/module.json` into **Manifest URL**, and click **Install**.
2. Open the world and enable **Dice Ledger** in **Manage Modules**.
3. Open **Dice Ledger** at the top of the Chat panel or press **Alt+L**. You can also open it from a script macro with `game.modules.get("dice-ledger").api.open()`.
4. The active GM can name and start a session. Players can use the **Live** scope or keep the default **Full campaign** scope. Use **Archive session** to close the session and open its recap on the GM client. Players can revisit the archived recap anytime.
5. Use Foundry’s target control on visible NPC tokens before posting a public roll to populate the rivalry section. Dice Ledger uses the names on public D&D5e attack cards for non-hidden NPC tokens. For other rolls, NPC names configured to display to everyone appear in the recap, and other targets appear as **Unnamed NPC**.

For manual installation, extract the release ZIP under `Data/modules` in your Foundry User Data directory. The resulting manifest path should be `Data/modules/dice-ledger/module.json`. To install from source, create the `dice-ledger` folder there and copy `module.json`, `scripts`, and `styles` into it.

## What the ledger measures

- The campaign includes public player rolls recorded from the first time the active GM loads the enabled module. Rolls between sessions appear in the campaign and in the **Between sessions** view. Hidden, blind, self, and whispered messages are excluded from the shared ledger. If a GM is offline, public rolls still in chat can be recovered when a GM reconnects.
- The GM can enable **Include Public GM Rolls** under **Configure Settings → Dice Ledger**. Public GM rolls then appear in the GM’s personal ledger and contribute to table stats, awards, and campaign records. Enabling the setting also picks up public GM rolls still in chat from after tracking began. Turning it off hides recorded GM rolls and removes them from the calculated stats while the setting is off.
- A roll is one evaluated Foundry Roll object. **Dice thrown** includes discarded and rerolled results. Averages use kept face values. **Luck** scales each kept result from 0 for the lowest face to 100 for the highest and averages those values. A fair die averages 50.
- Crits and fumbles are kept natural 20s and 1s on d20s. Crit and fumble streaks are consecutive eligible d20 results for a player. Hot and cold streaks require three or more consecutive kept dice scoring at least 75 or at most 25, respectively. The ledger uses the dice recorded in chat and does not adjudicate attacks, saves, or damage.
- Rivalry awards reflect luck while targeting an NPC. The **Same Face Again** award recognizes the most repeated kept face on the same die size. Sessions need at least ten kept dice per player to qualify for hottest or coldest campaign records. A record-breaking slide compares the new result to the previous archived record, and a tie leaves the record in place.
- Dice Lab can filter the selected history by player, die size, and timeframe. Choose a player to see their momentum. The campaign record board always covers archived sessions.

## Verification

Run `node --test` from the source directory. In Foundry, use one GM and one player client to start a session, post public and private rolls from the player account, verify both open ledgers update, then archive the session and reopen it after reloading. On v14, check the Dice Ledger button after opening the chat popout or switching the sidebar tab. Repeat while targeting a visible NPC and across a second session to check rivalry awards and record ceremony slides.
