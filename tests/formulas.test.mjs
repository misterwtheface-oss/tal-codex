// node tests/formulas.test.mjs — acceptance checks for DAT-2, DECK-1, DECK-2 against the built data.
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
import { buildDecks, deckSize, battleOdds, deckMetrics, cardClass, fighter, kingMetrics, tradeCost, tradeGain,
  DRAGON_DECKS } from "../app/js/formulas.js";
import { barMax, fields } from "../app/js/deckextra.js";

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

// ---- F1 refinement queue (2026-12-29) ----
const C = data.cards;
const char = (id) => data.characters.find((c) => c.id === id);

// SET-2: Warrior S4 C2 L5 F1, Neutral, Tavern, two battle dice keep-highest (Strength battles only).
const w = char("warrior");
assert.deepEqual([w.s, w.c, w.l, w.f, w.align, w.start, w.twoStrDice], [4, 2, 5, 1, "Neutral", "Tavern", true]);

// SET-1 / DAT-2: turning an expansion on changes the counts; off again restores the base game.
const hl = buildDecks(data, only("base", "highland"));
assert.equal(deckSize(hl.ADVENTURE), 106 + 12);
assert.ok(deckSize(hl.HIGHLAND) > 0);
assert.equal(deckSize(buildDecks(data, { expansions: { base: true, highland: false }, challenge: {} }).ADVENTURE), 106);
assert.equal(buildDecks(data, only("base")).HIGHLAND, undefined);

// SET-3: challenge decks swap files (Frostmarch Adventure 84 -> 87); Blood Moon short deck drops 6 cards
// (4 Adventure + 2 Spells, 10_decks_and_draws.md § 1 Short deck); trophy trade 7 by default, 4..12 by house rule.
const fm = (ch) => deckSize(buildDecks(data, { expansions: { base: true, frostmarch: true }, challenge: { frostmarch: ch } }).ADVENTURE);
assert.equal(fm(false), 106 + 84);
assert.equal(fm(true), 106 + 87);
const bmFull = buildDecks(data, only("base", "bloodmoon"));
const drop = (deckSize(bmFull.ADVENTURE) + deckSize(bmFull.SPELLS)) - (deckSize(bm.ADVENTURE) + deckSize(bm.SPELLS));
assert.equal(drop, 6);
assert.equal(tradeCost({}), 7);
assert.equal(tradeCost({ trade: { s: 5 } }), 5);
assert.equal(tradeCost({ trade: { s: 13, c: 4 } }, "s"), 7);
assert.equal(tradeCost({ trade: { s: 13, c: 4 } }, "c"), 4);
assert.equal(tradeGain(15, 7), 2);

// (1) One Dragon King deck per game: random = each of the three decks equally likely; a chosen king = his deck.
const dr = buildDecks(data, only("base", "dragon"));
DRAGON_DECKS.forEach((s) => assert.ok(deckSize(dr[s]) > 0, s));
const kr = kingMetrics(dr, C, w, "random");
const each = DRAGON_DECKS.map((s) => deckMetrics(dr[s], C, w));
near(kr.p.enemy, each.reduce((a, m) => a + m.p.enemy, 0) / 3);
near(kr.p.loseFight, each.reduce((a, m) => a + m.p.loseFight, 0) / 3);
near(kingMetrics(dr, C, w, "VARTHRAX").p.enemy, each[2].p.enemy);
assert.equal(kingMetrics(base, C, w), null);
assert.ok(data.triggers.CADORUS.other.some((o) => /random/.test(o.text) && /PopulateDragonLords/.test(o.ev)));

// (2) Armour / Weapon cards are items you pick up, with their bonuses (objects.json), not "Effect unknown".
for (const id of ["ARMOUR", "HELMET", "SHIELD", "AXE", "SWORD"]) assert.equal(cardClass(C[id]), "gain", id);
assert.deepEqual([C.ARMOUR.item.save, C.SHIELD.item.save, C.HELMET.item.save, C.SWORD.item.s], [4, 5, 6, 1]);
const baseNoChar = deckMetrics(base.ADVENTURE, C, null);
assert.equal(baseNoChar.unknown, 0); // the 6 Armour / Weapon cards were the base deck's only unknowns

// (3) Bars: per field across decks; with one deck the rows share that deck's largest row (never all full).
const two = [deckMetrics(base.ADVENTURE, C, w), deckMetrics(hl.HIGHLAND, C, w)];
const f2 = fields(two, w), mx2 = barMax(two, f2);
f2.forEach((x) => near(mx2[x.k], Math.max(two[0].p[x.k], two[1].p[x.k])));
const f1 = fields([two[0]], w), mx1 = barMax([two[0]], f1);
const top = Math.max(...f1.map((x) => two[0].p[x.k]));
f1.forEach((x) => near(mx1[x.k], top));
assert.ok(f1.some((x) => two[0].p[x.k] < top));

// (4) Fight odds: one Fate reroll of the lowest die after a loss (30_battle.md § Fate rerolls).
near(battleOdds(4, 4, 1, true).lose, 55 / 216);   // = sum (e-1)^2 / 216
near(battleOdds(4, 4, 2, true).lose, 225 / 1296); // two dice keep higher + reroll: sum (e-1)^3 / 6^4
assert.ok(battleOdds(4, 6, 1, true).lose < battleOdds(4, 6, 1).lose);
// Starting items (starting_items.json + objects.json): Knight Sword (+1) and Armour (4+); Warrior none.
const kn = fighter(char("knight"), C);
assert.deepEqual([kn.sBonus, kn.s, kn.save], [1, char("knight").s + 1, 4]);
assert.deepEqual([fighter(w, C).sBonus, fighter(w, C).save], [0, 0]);
assert.equal(fighter(char("barbarian"), C).sBonus, 2); // Greatsword +2
const mw = deckMetrics(base.ADVENTURE, C, w);
assert.ok(mw.loseFightFate < mw.loseFight && mw.loseLife === mw.loseFightFate); // Warrior: Fate 1, no armour
const mk = deckMetrics(base.ADVENTURE, C, char("knight"));
near(mk.loseLife, mk.loseFightFate * 0.5); // Armour saves on 4+: half the losses
// Enemies with stats set in play are flagged and counted, never dropped (Doppelganger in the base deck).
assert.ok(C.DOPPELGANGER.enemy.inPlay && mw.inPlayEnemy >= 1);
near(mw.p.enemy, enemies / 106);
assert.ok(C.GANYMAI.enemy.noFight && C.KALLIND.enemy.vary && C.DEMIOS.enemy.s === 9);

// (5) Decks tied to what draws them (deck_triggers.json).
assert.ok(data.triggers.NETHER.other.length >= 1);
assert.ok(data.triggers.WOODLAND.spaces.includes("Glade"));
assert.ok(data.triggers.SPIRIT.cards.includes("Medium"));
assert.ok(data.triggers.HARBINGER.cards.length > 0);

// IDX-2: every card is in the library; Ogre has its picture (row + card page) and Strength 5.
assert.equal(Object.keys(data.cards).length, 2052);
const ogre = data.cards.OGRE;
assert.equal(ogre.enemy.s, 5);
const artDir = new URL("../app/art/", import.meta.url);
assert.ok(ogre.a && existsSync(new URL(`r/${ogre.a}.webp`, artDir)), "Ogre row picture");
assert.ok(ogre.b && existsSync(new URL(`c/${ogre.b}.webp`, artDir)), "Ogre card-page picture");
// A card with no proven picture falls back to its deck back (IDX-2), which must exist.
assert.ok(!data.cards.ALIGNMENT_GOOD.a);
assert.ok(existsSync(new URL(`ui/${data.art.backs.ADVENTURE.s}.webp`, artDir)));
// IDX-3: Ogre's deck (Adventure) is drawn on board spaces.
assert.ok(data.spaces.decks.ADVENTURE.length > 0);
// Board space pictures from GameBoard::m_boardSquareDefs (D-031): the Chapel has one.
const bjson = JSON.parse(readFileSync(new URL("../data/board.json", import.meta.url), "utf8"));
assert.ok(existsSync(new URL(`sq/${bjson.spaces["OUTER/Chapel"].art[0]}.webp`, artDir)), "Chapel picture");
// IDX-5 (D-031): all art together under 55 MB.
let artBytes = 0;
for (const sub of ["r", "c", "ui", "sq"]) for (const f of readdirSync(new URL(sub + "/", artDir))) artBytes += statSync(new URL(`${sub}/${f}`, artDir)).size;
assert.ok(artBytes < 55 * 1024 * 1024, `art ${artBytes} bytes`);

// Light first load: card text and citations live in cardtext.json (fetched on demand), one entry per card.
const ctext = JSON.parse(readFileSync(new URL("../data/cardtext.json", import.meta.url), "utf8")).cards;
assert.equal(Object.keys(ctext).length, Object.keys(C).length);
assert.ok(!("text" in C.OGRE) && /Ogre has decided/.test(ctext.OGRE[0]));
assert.ok(statSync(new URL("../data/data.json", import.meta.url)).size < 700 * 1024, "data.json first load");

console.log(`formulas: all checks pass (base Adventure ${enemies}/106 enemies)`);

// ---- Board spaces (SPC-1..3, SPC-7): data/board.json from the extract's space_guide.json.
{
  const { diceDist, rollUnder, statRollRows, spaceFight } = await import("../app/js/formulas.js");
  const { regionsFor } = await import("../app/js/board.js");
  const board = JSON.parse(readFileSync(new URL("../data/board.json", import.meta.url), "utf8"));
  const S = board.spaces;
  assert.equal(diceDist(3).tot, 216);
  // SPC-1: City off -> no City region; Cataclysm on -> its Forest (Blightwood table) replaces the base board.
  const ids = (set) => regionsFor(board, { expansions: Object.fromEntries(set.map((i) => [i, true])) }).map((r) => r.id);
  assert.ok(!ids(["base"]).includes("CITY"));
  assert.ok(ids(["base", "city"]).includes("CITY"));
  const cata = ids(["base", "cataclysm"]);
  assert.ok(cata.includes("CATA_OUTER") && !cata.includes("OUTER"));
  assert.ok(S["CATA_OUTER/Forest"].table.some((r) => /Blightwood/.test(r.text)));
  assert.ok(!ids(["base", "deeprealms"]).includes("WRAITH_LORDS_DOMAIN")); // needs the Dungeon too
  assert.ok(ids(["base", "deeprealms", "dungeon"]).includes("WRAITH_LORDS_DOMAIN"));
  const tower = regionsFor(board, { expansions: { base: true, dragon: true }, innerBoard: "tower" }).map((r) => r.id);
  assert.ok(tower.includes("DRAGON_TOWER") && !tower.includes("INNER"));
  // SPC-2: Temple 72% good, 8% Talisman; Vampire's Tower loses 1, 1, 2, 2, 3, 3 lives.
  const t = S["MIDDLE/Temple"].table;
  const share = (rows) => rows.reduce((a, r) => a + r.p[0] / r.p[1], 0);
  near(share(t.filter((r) => r.tone === "good")), 26 / 36);
  near(share(t.filter((r) => /Talisman/.test(r.text))), 1 / 12);
  assert.deepEqual(S["INNER/Vampire's Tower"].table.map((r) => [r.roll, r.text, r.p[0] / r.p[1]]),
    [["1-2", "lose 1 life", 1 / 3], ["3-4", "lose 2 lives", 1 / 3], ["5-6", "lose 3 lives", 1 / 3]]);
  // SPC-3: Portal 2d6 <= 8 = 72%; the Dwarf opens it by Craft with 1 die; Crypt at Strength 8 (3 dice) keeps you 38%.
  near(rollUnder(8, 2), 26 / 36);
  const portal = S["MIDDLE/Portal of Power"].tests[0];
  assert.ok(portal.oneDie.c.includes("dwarf"));
  near(rollUnder(6, 1), 1);
  const crypt = statRollRows(S["INNER/Crypt"].table, 8, 3, 0);
  near(crypt[0] + crypt[1], 81 / 216);
  near(crypt.reduce((a, b) => a + b, 0), 1);
  assert.ok(S["INNER/Mines"].statRoll.twoDiceChars.includes("dwarf"));
  // Fights on spaces: Sentinel Strength 9; the Snowbeast copies your Strength (15/36 lose, one die, no Fate).
  const sentinel = S["OUTER/Sentinel"].tests.find((x) => x.kind === "fight");
  assert.equal(sentinel.value, 9);
  near(spaceFight({ s: 4, c: 2, f: 0 }, { stat: "s", value: "yours" }).lose, 15 / 36);
  const wolf = spaceFight({ s: 7, c: 2, f: 0 }, { stat: "s", value: "2d6" });
  near(wolf.win + wolf.lose + wolf.tie, 1);
  // SPC-4: Desert lists the Water Bottle from code and Genie (ability code: Desert::OnPlayerArrival).
  const desert = S["MIDDLE/Desert"].inter;
  assert.equal(desert.find((e) => e.n === "Water Bottle").src, "code");
  assert.ok(desert.find((e) => e.n === "Genie"));
  // SPC-5: drafted notes present; SPC-6: Pumpkin King modifier; SPC-7: Tavern 5-6 not decoded.
  assert.ok(S["OUTER/Chapel"].note && board.regions.find((r) => r.id === "OUTER").note);
  assert.equal(board.modifiers.find((m) => m.n === "Night of the Pumpkin King").effect, "Fields draw 3 (challenge: 4).");
  assert.ok(S["OUTER/Tavern"].table.filter((r) => /destination not decoded/.test(r.text)).length === 2);
}

// ---- Expansions (EXP-1..5): data/expansions.json from the extract (house_rules.py, expansion_guide.py).
{
  const f = await import("../app/js/formulas.js");
  const ex = JSON.parse(readFileSync(new URL("../data/expansions.json", import.meta.url), "utf8"));
  const bm = data.expansions.find((e) => e.id === "bloodmoon");
  // EXP-1: Blood Moon adds Adventure 111 (short deck 107), Spells 10 (8), the Werewolf, 3 characters.
  assert.equal(deckSize(f.expFile(data, bm, {}).ADVENTURE), 111);
  assert.equal(deckSize(f.expFile(data, bm, { bloodMoonShort: true }).ADVENTURE), 107);
  assert.equal(deckSize(f.expFile(data, bm, {}).SPELLS), 10);
  assert.equal(deckSize(f.expFile(data, bm, { bloodMoonShort: true }).SPELLS), 8);
  assert.ok(ex.exps.bloodmoon.npcs.includes("Werewolf"));
  assert.equal(data.characters.filter((c) => c.exp === bm.num).length, 3);
  // EXP-2: every Adventure-adding expansion on -> 703 cards, base 15%.
  const all = { expansions: Object.fromEntries(data.expansions.map((e) => [e.id, true])), challenge: {} };
  const im = f.sharedImpact(data, all, buildDecks(data, all));
  assert.equal(im.N, 703);
  assert.equal(Math.round(im.baseShare * 100), 15);
  // EXP-3: Reaper + Werewolf at 4 players -> 52% per round; EXP-4 One Talisman -> Talisman deck 1.
  assert.equal(Math.round(f.roll1Chance(4) * 100), 52);
  assert.equal(f.talismanSize(base, { oneTalisman: true }), 1);
  assert.equal(f.talismanSize(base, { bloodbath: true }), 1);
  assert.equal(f.talismanSize(base, {}), 4);
  // EXP-4: the Dragon group holds Tower 0x12 / Realm 0x13 / Random 0x14 (code ids from the rule factory).
  const R = Object.fromEntries(ex.rules.map((r) => [r.id, r]));
  assert.deepEqual([0x12, 0x13, 0x14].map((i) => [R[i].name, R[i].exp]),
    [["Dragon Tower", "dragon"], ["Dragon Realm", "dragon"], ["Random Inner Region", "dragon"]]);
  assert.equal(R[0x20].name, "No Werewolf"); // the short-deck rule is the No Werewolf option
  assert.ok(R[0x08].models && R[0x07].models);
  // EXP-5: Horrible Black Void present; The Eternal Conflict's expansion unknown.
  assert.ok(ex.endings.find((x) => x.name === "Horrible Black Void"));
  assert.equal(ex.endings.find((x) => x.name === "The Eternal Conflict").src, "unknown");
  // EXP-6: drafted notes present.
  assert.ok(ex.exps.reaper.note && ex.exps.dragon.note);
}
