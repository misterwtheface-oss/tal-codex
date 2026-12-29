// formulas.js — the one home of the app's maths (P8). Every rule cites the extract doc that cites the code.
// Figures are for a full, fresh deck at game start (D-018); draws during play change them (no tracking, D-017).

// Deck build: one list per section across every enabled expansion's deck file (10_decks_and_draws.md § 1 Merging);
// challenge files swap in where chosen, Blood Moon short deck under house rule 0x20 (§ 1 Short deck).
export function deckFile(exp, setup) {
  const ch = !!(setup.challenge && setup.challenge[exp.id] && exp.challenge);
  if (exp.short && setup.bloodMoonShort) return ch ? exp.challengeShort : exp.short;
  return ch ? exp.challenge : exp.normal;
}

export function buildDecks(data, setup) {
  const decks = {};
  for (const exp of data.expansions) {
    if (!setup.expansions[exp.id]) continue;
    const file = data.files[deckFile(exp, setup)] || {};
    for (const [sec, ids] of Object.entries(file)) {
      const d = (decks[sec] ||= {});
      for (const [id, n] of Object.entries(ids)) d[id] = (d[id] || 0) + n;
    }
  }
  return decks;
}

export const deckSize = (deck) => Object.values(deck).reduce((a, b) => a + b, 0);

// Battle: attack score = stat + d6 each side, higher wins, equal = standoff (30_battle.md § Attack score, § Winner and
// standoff). `dice` = battle dice kept-highest for the player (Warrior: 2 in Strength battles, § Dice).
// `fate`: one Fate reroll of one chosen die after seeing the enemy roll (30_battle.md § Fate rerolls:
// UIBattle state 5 PlayerShouldReroll, allowance 1 per battle roll). It is used only on a loss (a reroll can never make
// a loss worse) and rerolls the lowest die, so with two dice the kept die never drops.
export function battleOdds(stat, enemy, dice = 1, fate = false) {
  let win = 0, lose = 0, tie = 0;
  const rolls = [[]];
  for (let k = 0; k < dice; k++) rolls.splice(0, rolls.length, ...rolls.flatMap((r) => [1, 2, 3, 4, 5, 6].map((v) => [...r, v])));
  const w0 = 1 / (rolls.length * 6);
  const add = (a, b, w) => { if (a > b) win += w; else if (a < b) lose += w; else tie += w; };
  for (const r of rolls) {
    const hi = Math.max(...r);
    const rest = r.length > 1 ? Math.max(...[...r].sort((x, y) => x - y).slice(1)) : 0; // all dice but the lowest
    for (let e = 1; e <= 6; e++) {
      const a = stat + hi, b = enemy + e;
      if (fate && a < b) for (let v = 1; v <= 6; v++) add(stat + Math.max(rest, v), b, w0 / 6);
      else add(a, b, w0);
    }
  }
  return { win, lose, tie };
}

// The character as they start, ready for a fight (SET-2): starting items from the extract (starting_items.json:
// Ability::CreateAbility @ 0x1db65e4 -> Ability_StartingItem::Process @ 0x1e33398) with their bonuses (objects.json).
// Weapons count only when chosen for the battle (Player::GetWeaponPower @ 0x1cf45a0): the best one, or the best two with
// Ability_TwoStrengthWeapons. Conditional bonuses are left out. One armour per loss (UIBattle::ProcessArmour
// @ 0x20e98e0): the lowest save number held, saved when the d6 >= it (Player::UsesArmour @ 0x1cd5dc8).
export function fighter(ch, cards) {
  const items = (ch.items || []).map((id) => cards[id]).filter(Boolean);
  const weapons = items.filter((c) => c.item && c.item.k === "weapon" && c.item.s > 0).map((c) => c.item.s)
    .sort((a, b) => b - a).slice(0, ch.twoWeapons ? 2 : 1);
  const saves = items.filter((c) => c.item && c.item.save).map((c) => c.item.save);
  const sBonus = weapons.reduce((a, b) => a + b, 0);
  return { ...ch, isFighter: true, s: ch.s + sBonus, baseS: ch.s, sBonus, itemNames: items.map((c) => c.name),
           save: saves.length ? Math.min(...saves) : 0 };
}
export const armourSave = (t) => (t > 0 ? (7 - t) / 6 : 0);

// The fight a character faces: Strength enemies in a Strength battle, Craft-only enemies (spirits) in psychic combat.
// null = no fixed numbers (stats set in play) or never fought: those are counted on their own, never guessed (P7).
export function enemyFight(enemy, ch, fate = false) {
  if (enemy.inPlay || enemy.noFight) return null;
  if (enemy.s > 0) return battleOdds(ch.s, enemy.s, ch.twoStrDice ? 2 : 1, fate);
  return battleOdds(ch.c, enemy.c, 1, fate);
}

// Card effects (DAT-4 tags, card_effects/*.json). A card "may cost life" if any outcome takes life from the drawer or
// starts a battle / death; it "may gain" if any outcome gives the drawer something. Unknown = not proven from code (P7).
// Armour and Weapon cards carry an object_gain record since their EncounterCard runs Object::EncounterCard @ 0x1c10098.
const GAIN = new Set(["life", "life_max", "gold", "fate", "fate_max", "strength", "craft", "spell", "trophy"]);
const GAIN_ANY = new Set(["object_gain", "follower_gain", "extra_turn"]);
const HARM = new Set(["battle", "psychic_battle", "death"]);
const hitsMe = (who) => who !== "others";

export function cardClass(card) {
  if (card.enemy) return "enemy";
  if (card.noNumbers || !card.fx || card.fx.unknown) return "unknown";
  let harm = false, gain = false;
  for (const [, effs] of card.fx.out) {
    for (const [e, amt, who] of effs) {
      if (!hitsMe(who)) continue;
      if (HARM.has(e) || (e === "life" && amt < 0)) harm = true;
      if ((GAIN.has(e) && amt > 0) || GAIN_ANY.has(e)) gain = true;
    }
  }
  return harm ? "harm" : gain ? "gain" : "other";
}

// Per-deck metrics at game start: each figure = share of one draw from the full deck (exact counting, D-011).
// loseFight = an enemy you lose to (starting stats + starting weapons); loseFightFate = same with one Fate reroll (only
// when the character has Fate); loseLife = a lost fight that costs a life after the best starting armour (Fate used).
// Enemies with stats set in play are their own share (inPlayEnemy), never left out of "Enemy" (P7).
export function deckMetrics(deck, cards, ch) {
  const f = ch && !ch.isFighter ? fighter(ch, cards) : ch;
  const N = deckSize(deck);
  const m = { N, kinds: {}, enemy: 0, strEnemy: 0, crEnemy: 0, loseFight: 0, loseFightFate: 0, loseLife: 0, harm: 0,
              gain: 0, other: 0, inPlayEnemy: 0, noFightEnemy: 0, varyEnemy: 0, unknown: 0, strSpread: {}, crSpread: {} };
  const fate = !!(f && f.f > 0);
  const keep = 1 - armourSave(f ? f.save : 0);
  for (const [id, n] of Object.entries(deck)) {
    const c = cards[id];
    m.kinds[c.kind] = (m.kinds[c.kind] || 0) + n;
    const cls = cardClass(c);
    if (cls === "enemy") {
      m.enemy += n;
      if (c.enemy.inPlay) { m.inPlayEnemy += n; continue; } // stats set in play (Doppelganger...): own share
      if (c.enemy.noFight) { m.noFightEnemy += n; continue; }
      if (c.enemy.vary) m.varyEnemy += n;
      if (c.enemy.s > 0) { m.strEnemy += n; m.strSpread[c.enemy.s] = (m.strSpread[c.enemy.s] || 0) + n; }
      else { m.crEnemy += n; m.crSpread[c.enemy.c] = (m.crSpread[c.enemy.c] || 0) + n; }
      if (f) {
        const lose = enemyFight(c.enemy, f).lose;
        const loseF = fate ? enemyFight(c.enemy, f, true).lose : lose;
        m.loseFight += n * lose;
        m.loseFightFate += n * loseF;
        m.loseLife += n * loseF * keep;
      }
    } else m[cls] += n;
  }
  const p = (k) => (N ? m[k] / N : 0);
  m.p = Object.fromEntries(["enemy", "strEnemy", "crEnemy", "loseFight", "loseFightFate", "loseLife", "harm", "gain",
    "other", "unknown", "inPlayEnemy", "noFightEnemy", "varyEnemy"].map((k) => [k, p(k)]));
  m.fate = fate;
  return m;
}

// Dragon King (SET-1, The Dragon): only one of the three dragon decks is drawn, the deck of the Draconic Lord holding
// the DRAGON_KING token (GameState::GetDragonKingDeckID @ 0x1da637c). At setup one lord is crowned at random, each
// equally likely (GameState::PopulateDragonLords @ 0x1da1ce4: rand mod count); the crown can move in play.
// king = a deck section (that king's figures) or "random" (each figure averaged over the kings, 1 in n each).
export const DRAGON_DECKS = ["CADORUS", "GRILIPUS", "VARTHRAX"];
export function kingMetrics(decks, cards, ch, king = "random") {
  const present = DRAGON_DECKS.filter((s) => decks[s] && deckSize(decks[s]));
  if (!present.length) return null;
  if (king !== "random" && present.includes(king)) return { ...deckMetrics(decks[king], cards, ch), king };
  const ms = present.map((s) => deckMetrics(decks[s], cards, ch));
  const p = {};
  for (const k of Object.keys(ms[0].p)) p[k] = ms.reduce((a, m) => a + m.p[k], 0) / ms.length;
  const avg = (k) => ms.reduce((a, m) => a + m[k], 0) / ms.length;
  return { N: avg("N"), p, inPlayEnemy: avg("inPlayEnemy"), fate: ms[0].fate, king: "random", kings: present };
}

// Trophy trade (SET-3): Strength (Craft) trophy points needed for +1 = GameState+0x1704 (+0x1708), default 7
// (GameState ctor @ 0x1d412b0), set 4..12 by the "Strength / Craft Base Value" house rules
// (Player::GetStrengthTradeInValue @ 0x1cbf220, 30_battle.md § Trophies and trading). The remainder is lost.
export const TRADE_DEFAULT = 7, TRADE_MIN = 4, TRADE_MAX = 12;
export function tradeCost(setup, stat = "s") {
  const v = Number((setup.trade || {})[stat]);
  return Number.isInteger(v) && v >= TRADE_MIN && v <= TRADE_MAX ? v : TRADE_DEFAULT;
}
export const tradeGain = (points, cost) => Math.floor(points / cost); // Player::TradeStrengthTrophies @ 0x1ce269c

// Dice on board spaces (SPC-3, SPEC § 5 rule 12). Tables, test kinds and which characters roll fewer dice come from
// the extract (space_guide.json, tools/space_guide.py); only the counting lives here.
// diceDist(n): ways to roll each total with n d6 (index = total), and the number of outcomes.
export function diceDist(n) {
  let d = [1];
  for (let k = 0; k < n; k++) {
    const nx = new Array(d.length + 6).fill(0);
    d.forEach((w, s) => { if (w) for (let f = 1; f <= 6; f++) nx[s + f] += w; });
    d = nx;
  }
  return { d, tot: 6 ** n };
}

// Roll under a stat: Portal of Power 2d6 <= Strength or Craft (PortalOfPower::PassThePortalOfPower @ 0x1cbe9c4,
// Board::CanMoveToPlainOfPeril @ 0x1baa7d0; 1 die with a 1-die ability); Glacier / Crossroads 2d6 below S + C.
export function rollUnder(stat, dice = 2, lte = true) {
  const { d, tot } = diceDist(dice);
  return d.reduce((a, w, s) => a + ((lte ? s <= stat : s < stat) ? w : 0), 0) / tot;
}

// Stat-roll tables (Mines, Crypt and copies): result = max(floor, dice total - stat); rows carry [lo, hi] (hi null =
// open). Returns one chance per row (Mines::Encounter @ 0x1e90350, Crypt::Encounter @ 0x1e8a24c, 20_board.md).
export function statRollRows(rows, stat, dice = 3, floor = 0) {
  const { d, tot } = diceDist(dice);
  const p = rows.map(() => 0);
  d.forEach((w, s) => {
    if (!w) return;
    const v = Math.max(floor, s - stat);
    const i = rows.findIndex((r) => r.v && v >= r.v[0] && (r.v[1] === null || v <= r.v[1]));
    if (i >= 0) p[i] += w / tot;
  });
  return p;
}

// A fixed fight on a space (Sentinel, Guard, Werewolf...): value = a number, "2d6" / "3d6" (enemy Strength rolled once,
// each total weighted), or "yours" (the Snowbeast copies your Strength). stat "s|c" = the better of the two battles.
// Uses battleOdds with the fighter's starting weapons, battle dice and one Fate reroll when the character has Fate.
export function spaceFight(f, test) {
  const fate = f.f > 0;
  const one = (st, ev) => (st === "s" ? battleOdds(f.s, ev, f.twoStrDice ? 2 : 1, fate) : battleOdds(f.c, ev, 1, fate));
  const at = (st) => {
    const v = test.value;
    if (v === "yours") return one(st, st === "s" ? f.s : f.c);
    const m = /^(\d)d6$/.exec(String(v));
    if (!m) return one(st, Number(v));
    const { d, tot } = diceDist(Number(m[1]));
    const r = { win: 0, lose: 0, tie: 0 };
    d.forEach((w, s) => { if (w) { const o = one(st, s); for (const k in r) r[k] += (o[k] * w) / tot; } });
    return r;
  };
  if (test.stat === "s|c") { const a = at("s"), b = at("c"); return a.win >= b.win ? a : b; }
  return at(test.stat);
}

// Expansions (EXP-1..3, SPEC § 5 rule 13). An expansion's own cards = its deck file under the setup (deckFile:
// challenge / short-deck choice); the shared decks merge every enabled file (buildDecks). All figures are counts.
export const expFile = (data, exp, setup) => data.files[deckFile(exp, setup)] || {};

// Enemy profile of a list of cards {id: copies}: share of enemies, average printed Strength (Strength enemies) and
// Craft (Craft-only enemies). Enemies with stats set in play or never fought are counted as enemies, not averaged.
export function enemyProfile(deck, cards) {
  const N = deckSize(deck);
  let en = 0, sN = 0, sSum = 0, cN = 0, cSum = 0;
  for (const [id, n] of Object.entries(deck)) {
    const e = cards[id] && cards[id].enemy;
    if (!e) continue;
    en += n;
    if (e.inPlay || e.noFight) continue;
    if (e.s > 0) { sN += n; sSum += n * e.s; } else { cN += n; cSum += n * e.c; }
  }
  return { N, enemy: en, enemyShare: N ? en / N : 0, avgS: sN ? sSum / sN : null, avgC: cN ? cSum / cN : null };
}

// Shared-deck impact for the current setup: Adventure size, the base game's share of it, and the chance that one
// draw is a given single-copy card (1 in N).
export function sharedImpact(data, setup, decks) {
  const adv = decks.ADVENTURE || {};
  const N = deckSize(adv);
  const base = deckSize((expFile(data, data.expansions.find((e) => e.id === "base"), setup)).ADVENTURE || {});
  return { N, base, baseShare: N ? base / N : 0, ...enemyProfile(adv, data.cards) };
}

// Talisman deck size: One Talisman (house rule 0x08) and Talisman Bloodbath (0x07, whose constructor builds the One
// Talisman rule) leave 1 card. From the option text; the code that trims the deck was not traced (P1: labelled).
export const talismanSize = (decks, setup) => {
  const n = deckSize(decks.TALISMAN || {});
  return setup.oneTalisman || setup.bloodbath ? Math.min(1, n) : n;
};

// Grim Reaper / Werewolf move when any player rolls a 1 to move (card text): per round, the chance at least one
// player rolls a 1 = 1 - (5/6)^players (one movement die each).
export const roll1Chance = (players) => 1 - (5 / 6) ** players;
