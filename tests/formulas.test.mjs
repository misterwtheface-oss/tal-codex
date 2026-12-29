// node tests/formulas.test.mjs — acceptance checks for DAT-2, DECK-1, DECK-2 against the built data.
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs";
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

// IDX-2: every card is in the library; Ogre has its picture (row + card page) and Strength 5.
assert.equal(Object.keys(data.cards).length, 2052);
const ogre = data.cards.OGRE;
assert.equal(ogre.enemy.s, 5);
const artDir = new URL("../app/art/", import.meta.url);
assert.ok(ogre.a && existsSync(new URL(`s/${ogre.a}.webp`, artDir)), "Ogre row picture");
assert.ok(ogre.b && existsSync(new URL(`c/${ogre.b}.webp`, artDir)), "Ogre card-page picture");
// A card with no proven picture falls back to its deck back (IDX-2), which must exist.
assert.ok(!data.cards.ALIGNMENT_GOOD.a);
assert.ok(existsSync(new URL(`ui/${data.art.backs.ADVENTURE.s}.webp`, artDir)));
// IDX-3: Ogre's deck (Adventure) is drawn on board spaces.
assert.ok(data.spaces.decks.ADVENTURE.length > 0);
// IDX-5: all art together under 12 MB.
let artBytes = 0;
for (const sub of ["s", "c", "ui"]) for (const f of readdirSync(new URL(sub + "/", artDir))) artBytes += statSync(new URL(`${sub}/${f}`, artDir)).size;
assert.ok(artBytes < 12 * 1024 * 1024, `art ${artBytes} bytes`);

console.log(`formulas: all checks pass (base Adventure ${enemies}/106 enemies)`);
