// deckextra.js — deck screen refinements (F1 refinement queue): which fields show, how bars scale, the Dragon King deck,
// what draws each deck, and the setup rows for the Dragon King and trophy trade. Maths stays in formulas.js (P8).
import { DRAGON_DECKS, TRADE_DEFAULT, TRADE_MIN, TRADE_MAX, tradeCost, armourSave } from "./formulas.js?v=98dcedb9";

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
export const pct = (p) => (p >= 0.995 ? "100%" : p > 0 && p < 0.005 ? "<1%" : Math.round(p * 100) + "%");
const KING_NAMES = { CADORUS: "Cadorus", GRILIPUS: "Grilipus", VARTHRAX: "Varthrax" };

// Fields of one draw. "draw" rows split the deck (they add up to 100% with the enemy row); fight rows are a part of
// the enemy row. Optional rows show only where they say something: the Fate row when the character has Fate, the
// stats-set-in-play row when a shown deck holds such an enemy.
const ALL_FIELDS = [
  { l: "Enemy", k: "enemy", c: "" },
  { l: "Enemy, stats set in play", k: "inPlayEnemy", c: "unknown", opt: (ms) => ms.some((m) => m.p.inPlayEnemy > 0) },
  { l: "You lose the fight", k: "loseFight", c: "harm" },
  { l: "…even after a Fate reroll", k: "loseFightFate", c: "harm", opt: (ms, f) => !!(f && f.f > 0) },
  { l: "May cost life", k: "harm", c: "harm" },
  { l: "May gain", k: "gain", c: "gain" },
  { l: "No gain or harm", k: "other", c: "" },
  { l: "Effect unknown", k: "unknown", c: "unknown" },
];
export function fields(ms, f) {
  return ALL_FIELDS.filter((x) => !x.opt || x.opt(ms, f));
}

// Bars (A-magnitude-bars): each field is scaled to its own largest value among the decks shown. With only one deck
// shown there is nothing to compare across, and that rule would fill every bar; then the bars compare the deck's rows
// with each other instead (all rows are shares of the same single draw), so the longest bar is the likeliest outcome.
export function barMax(ms, flds) {
  if (ms.length > 1) return Object.fromEntries(flds.map((x) => [x.k, Math.max(...ms.map((m) => m.p[x.k]))]));
  const top = Math.max(0, ...flds.map((x) => ms[0].p[x.k]));
  return Object.fromEntries(flds.map((x) => [x.k, top]));
}

const bar = (v, max, cls = "") => `<div class="bar ${cls}"><i style="width:${max > 0 ? (100 * v) / max : 0}%"></i></div>`;
export const row = (label, v, max, text, cls) =>
  `<div class="lab">${esc(label)}</div>${bar(v, max, cls)}<div class="val">${text}</div>`;
export const rows = (m, flds, max) =>
  `<div class="rows">${flds.map((x) => row(x.l, m.p[x.k], max[x.k], pct(m.p[x.k]), x.c)).join("")}</div>`;

// What the fight odds include, in one line (DECK-3 note).
export function fightNote(f) {
  const parts = [`${esc(f.name)}'s starting Strength ${f.baseS ?? f.s} and Craft ${f.c}`];
  if (f.itemNames && f.itemNames.length)
    parts.push(`starting ${f.itemNames.map(esc).join(", ")}${f.sBonus ? ` (Strength ${f.s} in battle)` : ""}`);
  parts.push(f.f > 0 ? `one Fate reroll shown on its own row` : `no Fate to reroll`);
  return parts.join(", ");
}
export function armourNote(m, f) {
  if (!f || !f.save || !m.loseFight) return "";
  return `<p class="stats">With a save on ${f.save}+ from starting armour (${Math.round(armourSave(f.save) * 100)}%
    of losses saved), a fight costs a life on ${pct(m.p.loseLife)} of draws.</p>`;
}

// Trophy trade line under the enemy spreads (SET-3): printed Strength / Craft = trophy value
// (Enemy::GetTrophyValue @ 0x1e6f1bc); every `cost` points trade for +1, the rest is lost.
export function tradeNote(setup, m) {
  const out = [];
  if (m.strEnemy) out.push(`Strength trophies: every ${tradeCost(setup, "s")} points of printed Strength trade for +1 Strength`);
  if (m.crEnemy) out.push(`Craft trophies: every ${tradeCost(setup, "c")} points of printed Craft trade for +1 Craft`);
  return out.length ? `<p class="stats">${out.join(". ")}; the rest is lost.</p>` : "";
}

// Dragon King deck (one per game, GameState::GetDragonKingDeckID): label and detail page.
export const kingLabel = (km) => (km.king === "random" ? "Dragon King deck" : `Dragon King deck · ${KING_NAMES[km.king]}`);
export function kingNote(km) {
  return km.king === "random"
    ? `Only one of the three dragon decks is drawn: the Dragon King's. The game crowns one lord at random at setup (1 in
       ${km.kings.length} each), so these figures average the ${km.kings.length} decks. The crown can pass to another lord
       in play. Pick a king in Change setup to see his deck alone.`
    : `Only the Dragon King's deck is drawn. Shown: ${KING_NAMES[km.king]} as king (the game picks one at random at
       setup; the crown can pass to another lord in play).`;
}
export function kingPage(km, flds, decks, deckSize) {
  const max = barMax([km], flds);
  return `<p class="note">${kingNote(km)}</p>${rows(km, flds, max)}
    <h3 class="sec-title">Dragon decks</h3>
    <div class="other">${DRAGON_DECKS.filter((s) => decks[s]).map((s) =>
      `<button class="btn" type="button" data-deck="${s}">${KING_NAMES[s]}<span>${deckSize(decks[s])}</span></button>`).join("")}</div>`;
}

// What draws a deck: spaces (board.json), cards that draw from it (card_effects), other code-read triggers.
export function drawnBy(t) {
  if (!t) return "";
  const out = [];
  if (t.spaces.length) out.push(`<div class="stats"><b>Spaces:</b> ${t.spaces.map(esc).join(", ")}</div>`);
  for (const o of t.other) out.push(`<div class="stats">${esc(o.text)}.</div>`);
  if (t.cards.length) out.push(`<div class="stats"><b>Cards that draw from it:</b> ${t.cards.map(esc).join(", ")}</div>`);
  return out.length ? `<h3 class="sec-title">Drawn by</h3>${out.join("")}` : "";
}

// Setup rows (SET-1, SET-3): Dragon King choice under The Dragon's row, trophy trade values (house rules).
export function kingRow(setup) {
  const k = setup.dragonKing || "random";
  return `<div class="exp sub"><label for="pick-king">Dragon King</label><select id="pick-king" class="inline">
    <option value="random"${k === "random" ? " selected" : ""}>At random (1 in 3)</option>
    ${DRAGON_DECKS.map((s) => `<option value="${s}"${k === s ? " selected" : ""}>${KING_NAMES[s]}</option>`).join("")}
    </select></div>`;
}
// Inner Region board under The Dragon's row (SPC-1): base Inner Region, Dragon Tower (house rule 0x12) or Dragon Realm
// (0x13). Read only by the Board section (board.js).
export function innerRow(setup) {
  const v = setup.innerBoard || "crown";
  const o = [["crown", "Inner Region (Crown of Command)"], ["tower", "Dragon Tower"], ["realm", "Dragon Realm"]];
  return `<div class="exp sub"><label for="pick-inner">Inner board</label><select id="pick-inner" class="inline">
    ${o.map(([k, l]) => `<option value="${k}"${v === k ? " selected" : ""}>${l}</option>`).join("")}</select></div>`;
}
export function houseRows(setup) {
  const opts = (v) => Array.from({ length: TRADE_MAX - TRADE_MIN + 1 }, (_, i) => i + TRADE_MIN)
    .map((n) => `<option value="${n}"${n === v ? " selected" : ""}>${n}${n === TRADE_DEFAULT ? " (standard)" : ""}</option>`).join("");
  return `<h3 class="sec-title">House rules</h3>
    <label class="field"><span>Strength trophies for +1 Strength</span><select id="trade-s">${opts(tradeCost(setup, "s"))}</select></label>
    <label class="field"><span>Craft trophies for +1 Craft</span><select id="trade-c">${opts(tradeCost(setup, "c"))}</select></label>
    <div class="exp"><label for="hr-onetal">One Talisman</label><input class="switch" type="checkbox" id="hr-onetal"${setup.oneTalisman ? " checked" : ""}></div>
    <div class="exp"><label for="hr-bloodbath">Talisman Bloodbath</label><input class="switch" type="checkbox" id="hr-bloodbath"${setup.bloodbath ? " checked" : ""}></div>
    <p><a class="btn" href="#/rules">Browse all house rules</a></p>`;
}
export function onSetupRow(t, setup) {
  if (t.id === "pick-king") setup.dragonKing = t.value;
  else if (t.id === "pick-inner") setup.innerBoard = t.value;
  else if (t.id === "hr-onetal") setup.oneTalisman = t.checked;
  else if (t.id === "hr-bloodbath") setup.bloodbath = t.checked;
  else if (t.id === "trade-s" || t.id === "trade-c") (setup.trade ||= {})[t.id.slice(-1)] = Number(t.value);
  else return false;
  return true;
}
