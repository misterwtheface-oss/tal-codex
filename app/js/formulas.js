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
// standoff). `dice` = battle dice kept-highest for the player (Warrior: 2 in Strength battles, § Dice). No Fate
// reroll, no objects: the character as they start.
export function battleOdds(stat, enemy, dice = 1) {
  let win = 0, lose = 0, tie = 0;
  const pDie = (v) => Math.pow(v / 6, dice) - Math.pow((v - 1) / 6, dice); // P(highest of `dice` d6 = v)
  for (let p = 1; p <= 6; p++) {
    const pp = pDie(p);
    for (let e = 1; e <= 6; e++) {
      const a = stat + p, b = enemy + e;
      const w = pp / 6;
      if (a > b) win += w; else if (a < b) lose += w; else tie += w;
    }
  }
  return { win, lose, tie };
}

// The fight a character faces: Strength enemies in a Strength battle, Craft-only enemies (spirits) in psychic combat.
export function enemyFight(enemy, ch) {
  if (enemy.inPlay) return null;
  if (enemy.s > 0) return battleOdds(ch.s, enemy.s, ch.twoStrDice ? 2 : 1);
  return battleOdds(ch.c, enemy.c, 1);
}

// Card effects (DAT-4 tags, card_effects/*.json). A card "may cost life" if any outcome takes life from the drawer or
// starts a battle / death; it "may gain" if any outcome gives the drawer something. Unknown = not proven from code (P7).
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
// loseFight leaves out enemies whose stats are set in play (shown as their own count, P7).
export function deckMetrics(deck, cards, ch) {
  const N = deckSize(deck);
  const m = { N, kinds: {}, enemy: 0, strEnemy: 0, crEnemy: 0, loseFight: 0, harm: 0, gain: 0, other: 0,
              inPlayEnemy: 0, unknown: 0, strSpread: {}, crSpread: {} };
  for (const [id, n] of Object.entries(deck)) {
    const c = cards[id];
    m.kinds[c.kind] = (m.kinds[c.kind] || 0) + n;
    const cls = cardClass(c);
    if (cls === "enemy") {
      m.enemy += n;
      if (c.enemy.inPlay) { m.inPlayEnemy += n; continue; } // stats set in play (Doppelganger...): fight not counted
      if (c.enemy.s > 0) { m.strEnemy += n; m.strSpread[c.enemy.s] = (m.strSpread[c.enemy.s] || 0) + n; }
      else { m.crEnemy += n; m.crSpread[c.enemy.c] = (m.crSpread[c.enemy.c] || 0) + n; }
      if (ch) m.loseFight += n * enemyFight(c.enemy, ch).lose;
    } else m[cls] += n;
  }
  const p = (k) => (N ? m[k] / N : 0);
  m.p = { enemy: p("enemy"), strEnemy: p("strEnemy"), crEnemy: p("crEnemy"), loseFight: p("loseFight"),
          harm: p("harm"), gain: p("gain"), other: p("other"), unknown: p("unknown") };
  return m;
}
