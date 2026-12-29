// node tests/formulas.test.mjs — acceptance checks for DAT-2, DECK-1, DECK-2 against the built data.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { buildDecks, deckSize, battleOdds, deckMetrics } from "../app/js/formulas.js";

const data = JSON.parse(readFileSync(new URL("../data/data.json", import.meta.url), "utf8"));
const only = (...ids) => ({ expansions: Object.fromEntries(ids.map((i) => [i, true])), challenge: {} });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} != ${b}`);

// DAT-2 / DECK-1: base game alone.
const base = buildDecks(data, only("base"));
assert.equal(deckSize(base.ADVENTURE), 106);
assert.equal(deckSize(base.SPELLS), 24);
assert.equal(deckSize(base.PURCHASE), 28);
assert.equal(deckSize(base.TALISMAN), 4);

// Merging: Dungeon adds its 10 Adventure cards to the one Adventure deck.
assert.equal(deckSize(buildDecks(data, only("base", "dungeon")).ADVENTURE), 116);

// Blood Moon short deck (house rule 0x20): Adventure 111 -> 107, Spells 10 -> 8.
const bm = buildDecks(data, { ...only("base", "bloodmoon"), bloodMoonShort: true });
assert.equal(deckSize(bm.ADVENTURE), 106 + 107);
assert.equal(deckSize(bm.SPELLS), 24 + 8);

// Battle: equal Strength, one die each: P(lose) = 15/36 (PLN-3); Warrior two dice keep higher: 55/216 (DECK-2).
near(battleOdds(4, 4, 1).lose, 15 / 36);
near(battleOdds(4, 4, 2).lose, 55 / 216);

// DECK-2: P(enemy) on a fresh base Adventure deck = enemy cards / 106.
const enemies = Object.entries(base.ADVENTURE).filter(([id]) => data.cards[id].enemy).reduce((a, [, n]) => a + n, 0);
const m = deckMetrics(base.ADVENTURE, data.cards, null);
near(m.p.enemy, enemies / 106);
near(m.p.enemy + m.p.harm + m.p.gain + m.p.other + m.p.unknown, 1);

console.log(`formulas: all checks pass (base Adventure ${enemies}/106 enemies)`);
