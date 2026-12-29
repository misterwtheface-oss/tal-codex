// main.js — screens: deck overview, deck detail, setup (DECK-1..3, SET-1..3 first pass). Maths: formulas.js only.
import { buildDecks, deckSize, deckMetrics, cardClass } from "./formulas.js?v=feeeddf6";
import { charRoute, initCharacters } from "./characters.js?v=da205421";

const KEY = "talcodex.setup.v1";
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const pct = (p) => (p >= 0.995 ? "100%" : p > 0 && p < 0.005 ? "<1%" : Math.round(p * 100) + "%");

const DECK_NAMES = { ADVENTURE: "Adventure", SPELLS: "Spell", PURCHASE: "Purchase", TALISMAN: "Talisman",
  WARLOCK: "Warlock quests", QUEST_REWARDS: "Quest rewards", DRACONIC_LORDS: "Draconic Lords",
  BEAST_REWARD: "Beast rewards", ARMAGEDDON_OMEN: "Armageddon omens", DEAD_OMEN: "Dead omens",
  SHATTERED_OMEN: "Shattered omens", STARS_OMEN: "Stars omens" };
const deckName = (sec) => DECK_NAMES[sec] || sec.charAt(0) + sec.slice(1).toLowerCase().replace(/_/g, " ");

let data, setup, decks;

function loadSetup() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.expansions) return s;
  } catch {}
  return { expansions: { base: true }, challenge: {}, bloodMoonShort: false, character: "warrior" };
}
const save = () => localStorage.setItem(KEY, JSON.stringify(setup));
const character = () => data.characters.find((c) => c.id === setup.character) || data.characters[0];

// Bars: each field scaled to its own largest value among the entries shown (A-magnitude-bars).
const bar = (v, max, cls = "") =>
  `<div class="bar ${cls}"><i style="width:${max > 0 ? (100 * v) / max : 0}%"></i></div>`;
const row = (label, v, max, text, cls) =>
  `<div class="lab">${esc(label)}</div>${bar(v, max, cls)}<div class="val">${text}</div>`;

const FIELDS = [
  ["Enemy", "enemy", ""],
  ["You lose the fight", "loseFight", "harm"],
  ["May cost life", "harm", "harm"],
  ["May gain", "gain", "gain"],
  ["No gain or harm", "other", ""],
  ["Effect unknown", "unknown", "unknown"],
];

function renderMain() {
  const main = $("main");
  const keep = window.scrollY;
  const ch = character();
  decks = buildDecks(data, setup);
  const on = data.expansions.filter((e) => setup.expansions[e.id]);
  const enc = data.encounter.filter((s) => decks[s] && deckSize(decks[s]));
  const ms = Object.fromEntries(enc.map((s) => [s, deckMetrics(decks[s], data.cards, ch)]));
  const max = Object.fromEntries(FIELDS.map(([, k]) => [k, Math.max(...enc.map((s) => ms[s].p[k]))]));
  const others = Object.keys(decks).filter((s) => !enc.includes(s) && deckSize(decks[s])).sort();

  main.innerHTML = `
    <div class="setup-line"><b>${esc(ch.name)}</b> · Strength ${ch.s} · Craft ${ch.c} · Life ${ch.l} · Fate ${ch.f}
      <br>${on.map((e) => esc(e.name)).join(", ")}</div>
    <p class="note">Odds are for one draw from a full, fresh deck at game start, with ${esc(ch.name)}'s starting
      Strength and Craft, no Fate rerolls and no items. Cards drawn during play change them.</p>
    <h2 class="sec-title">Decks met on spaces</h2>
    ${enc.map((s) => {
      const m = ms[s];
      return `<button class="deck" type="button" data-deck="${s}">
        <div class="deck-head"><h3>${esc(deckName(s))}</h3><span>${m.N} cards</span></div>
        <div class="rows">${FIELDS.map(([l, k, c]) => row(l, m.p[k], max[k], pct(m.p[k]), c)).join("")}</div>
      </button>`;
    }).join("")}
    <h2 class="sec-title">Other decks</h2>
    <div class="other">${others.map((s) =>
      `<button class="btn" type="button" data-deck="${s}">${esc(deckName(s))}<span>${deckSize(decks[s])}</span></button>`).join("")}</div>`;
  window.scrollTo(0, keep); // A-no-scroll-reset
}

function fxTags(card) {
  const cls = cardClass(card);
  if (card.enemy) {
    const e = card.enemy;
    if (e.inPlay) return [["Stats set in play", "unknown"]];
    return [[e.s > 0 ? `Strength ${e.s}` : `Craft ${e.c}`, "harm"], [e.type, ""]];
  }
  if (cls === "unknown") return [["Effect unknown", "unknown"]];
  const seen = new Map();
  const rolled = card.fx.out.length > 1;
  for (const [, effs] of card.fx.out) {
    for (const [e, amt, who] of effs) {
      if (e === "nothing") continue;
      const sign = amt == null ? "" : amt > 0 ? ` +${amt}` : ` ${String(amt).replace("-", "−")}`;
      const label = e.replace(/_/g, " ") + sign + (who === "all" ? " (all)" : who === "others" ? " (others)" : "");
      const harm = who !== "others" && (["battle", "psychic_battle", "death"].includes(e) || (e === "life" && amt < 0));
      const gain = who !== "others" && amt > 0;
      seen.set(label, harm ? "harm" : gain ? "gain" : "");
    }
  }
  const tags = [...seen].slice(0, 5);
  if (rolled) tags.push(["roll decides", ""]);
  return tags;
}

function renderDeck(sec) {
  const deck = decks[sec];
  if (!deck) return renderMain();
  const ch = character();
  const m = deckMetrics(deck, data.cards, ch);
  const enc = data.encounter.includes(sec);
  const kinds = Object.entries(m.kinds).sort((a, b) => b[1] - a[1]);
  const kmax = kinds[0] ? kinds[0][1] : 0;
  const spread = (obj, cls) => {
    const ent = Object.entries(obj).sort((a, b) => a[0] - b[0]);
    const mx = Math.max(0, ...ent.map(([, n]) => n));
    return ent.map(([v, n]) => row(`${v}`, n, mx, n, cls)).join("");
  };
  const byKind = {};
  for (const [id, n] of Object.entries(deck)) (byKind[data.cards[id].kind] ||= []).push([id, n]);

  $("layer-title").textContent = `${deckName(sec)} deck · ${m.N} cards`;
  $("layer-body").innerHTML = `
    ${enc ? `<p class="note">One draw from the full deck at game start, ${esc(ch.name)} as they start.</p>
    <div class="rows">${FIELDS.map(([l, k, c]) => row(l, m.p[k], 1, pct(m.p[k]), c)).join("")}</div>
    ${m.inPlayEnemy ? `<p class="stats">${m.inPlayEnemy} enemy card(s) set their stats in play; their fights are not in “You lose the fight”.</p>` : ""}
    ${m.strEnemy ? `<h3 class="sec-title">Strength enemies (${m.strEnemy} cards)</h3><div class="rows">${spread(m.strSpread, "harm")}</div>` : ""}
    ${m.crEnemy ? `<h3 class="sec-title">Craft enemies (${m.crEnemy} cards)</h3><div class="rows">${spread(m.crSpread, "craft")}</div>` : ""}` : ""}
    <h3 class="sec-title">Kinds</h3>
    <div class="rows">${kinds.map(([k, n]) => row(k, n, kmax, n)).join("")}</div>
    <h3 class="sec-title">Cards</h3>
    ${kinds.map(([k]) => `<details><summary>${esc(k)} (${m.kinds[k]})</summary><ul class="cards">${byKind[k]
      .sort((a, b) => data.cards[a[0]].name.localeCompare(data.cards[b[0]].name))
      .map(([id, n]) => {
        const c = data.cards[id];
        return `<li><div class="card-top"><b>${esc(c.name)}</b><span>×${n}</span></div>
          <div class="tags">${fxTags(c).map(([t, cl]) => `<span class="tag ${cl}">${esc(t)}</span>`).join("")}</div>
          ${c.text ? `<div class="card-text">${esc(c.text)}</div>` : ""}</li>`;
      }).join("")}</ul></details>`).join("")}`;
}

function renderSetup() {
  const ch = character();
  $("layer-title").textContent = "Change setup";
  $("layer-body").innerHTML = `
    <label class="field"><span>Character</span>
      <select id="pick-char">${data.characters.map((c) =>
        `<option value="${c.id}"${c.id === ch.id ? " selected" : ""}>${esc(c.name)}</option>`).join("")}</select>
      <div class="stats">Strength ${ch.s} · Craft ${ch.c} · Life ${ch.l} · Fate ${ch.f} · ${esc(ch.align)} · starts at ${esc(ch.start)}${ch.twoStrDice ? " · two battle dice, keeps the higher" : ""}</div>
    </label>
    <h3 class="sec-title">Manage expansions</h3>
    ${data.expansions.map((e) => {
      const isOn = !!setup.expansions[e.id];
      const lock = e.id === "base";
      let html = `<div class="exp"><label for="x-${e.id}">${esc(e.name)}</label>
        <input class="switch" type="checkbox" id="x-${e.id}" data-exp="${e.id}"${isOn ? " checked" : ""}${lock ? " disabled" : ""}></div>`;
      if (isOn && e.challenge) html += `<div class="exp sub"><label for="c-${e.id}">Challenge deck</label>
        <input class="switch" type="checkbox" id="c-${e.id}" data-ch="${e.id}"${setup.challenge[e.id] ? " checked" : ""}></div>`;
      if (isOn && e.short) html += `<div class="exp sub"><label for="bm-short">Short deck (house rule)</label>
        <input class="switch" type="checkbox" id="bm-short"${setup.bloodMoonShort ? " checked" : ""}></div>`;
      return html;
    }).join("")}`;
}

function onSetupChange(ev) {
  const t = ev.target;
  if (t.id === "pick-char") setup.character = t.value;
  else if (t.dataset.exp) setup.expansions[t.dataset.exp] = t.checked;
  else if (t.dataset.ch) setup.challenge[t.dataset.ch] = t.checked;
  else if (t.id === "bm-short") setup.bloodMoonShort = t.checked;
  else return;
  save();
  const keep = $("layer-body").scrollTop;
  renderSetup();
  $("layer-body").scrollTop = keep; // A-no-scroll-reset
  renderMain();
}

// Characters screens (characters.js): the setup character is read and set through these hooks.
const charHooks = {
  current: () => setup.character,
  pick: (id) => { setup.character = id; save(); renderMain(); },
};

// Layers follow the hash so the phone's Back button closes them (cache-and-pwa.md § Back button).
function route() {
  const h = location.hash;
  const layer = $("layer");
  if (charRoute(h, $("layer-title"), $("layer-body"), charHooks)) layer.hidden = false;
  else if (h === "#/setup") { renderSetup(); layer.hidden = false; }
  else if (h.startsWith("#/deck/")) { renderDeck(decodeURIComponent(h.slice(7))); layer.hidden = false; $("layer-body").scrollTop = 0; }
  else { layer.hidden = true; renderMain(); }
}

async function start() {
  data = await (await fetch("data/data.json")).json();
  setup = loadSetup();
  if (!setup.challenge) setup.challenge = {};
  setup.expansions.base = true;
  document.addEventListener("click", (ev) => {
    const d = ev.target.closest("[data-deck]");
    if (d) location.hash = "#/deck/" + encodeURIComponent(d.dataset.deck);
  });
  $("open-setup").onclick = () => { if (location.hash !== "#/setup") location.hash = "#/setup"; };
  $("back").onclick = () => (history.length > 1 ? history.back() : (location.hash = ""));
  $("layer-body").addEventListener("change", onSetupChange);
  initCharacters($("layer-body"), charHooks);
  $("open-chars").onclick = () => { if (location.hash !== "#/chars") location.hash = "#/chars"; };
  window.addEventListener("hashchange", route);
  route();
}
start();
