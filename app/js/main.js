// main.js — screens: deck overview, deck detail, setup (DECK-1..3, SET-1..3 first pass). Maths: formulas.js only.
import { buildDecks, deckSize, deckMetrics, cardClass, fighter, kingMetrics, DRAGON_DECKS } from "./formulas.js?v=f38c8532";
import { fields, barMax, rows, fightNote, armourNote, kingLabel, kingPage, drawnBy, kingRow, houseRows, onSetupRow, row,
  tradeNote } from "./deckextra.js?v=746057de";

const KEY = "talcodex.setup.v1";
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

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

// Bars (A-magnitude-bars): row() and barMax() in deckextra.js.

function renderMain() {
  const main = $("main");
  const keep = window.scrollY;
  const ch = fighter(character(), data.cards);
  decks = buildDecks(data, setup);
  const on = data.expansions.filter((e) => setup.expansions[e.id]);
  const enc = data.encounter.filter((s) => decks[s] && deckSize(decks[s]) && !DRAGON_DECKS.includes(s));
  const ms = Object.fromEntries(enc.map((s) => [s, deckMetrics(decks[s], data.cards, ch)]));
  const king = kingMetrics(decks, data.cards, ch, setup.dragonKing || "random"); // one Dragon King deck per game
  const shown = enc.map((s) => [s, deckName(s), ms[s]]);
  if (king) shown.push(["DRAGON", kingLabel(king), king]);
  const flds = fields(shown.map((e) => e[2]), ch);
  const max = barMax(shown.map((e) => e[2]), flds);
  const others = Object.keys(decks).filter((s) => !enc.includes(s) && !DRAGON_DECKS.includes(s) && deckSize(decks[s])).sort();

  main.innerHTML = `
    <div class="setup-line"><b>${esc(ch.name)}</b> · Strength ${ch.baseS} · Craft ${ch.c} · Life ${ch.l} · Fate ${ch.f}
      <br>${on.map((e) => esc(e.name)).join(", ")}</div>
    <p class="note">Odds are for one draw from a full, fresh deck at game start, with ${fightNote(ch)}.
      Cards drawn during play change them.</p>
    <h2 class="sec-title">Decks met on spaces</h2>
    ${shown.map(([s, name, m]) => `<button class="deck" type="button" data-deck="${s}">
        <div class="deck-head"><h3>${esc(name)}</h3><span>${Math.round(m.N)} cards</span></div>
        ${rows(m, flds, max)}
      </button>`).join("")}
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
  const ch = fighter(character(), data.cards);
  if (sec === "DRAGON") {
    const km = kingMetrics(decks, data.cards, ch, setup.dragonKing || "random");
    if (!km) return renderMain();
    if (km.king !== "random") return renderDeck(km.king);
    $("layer-title").textContent = "Dragon King deck";
    $("layer-body").innerHTML = kingPage(km, fields([km], ch), decks, deckSize) + drawnBy(data.triggers.CADORUS);
    return;
  }
  const deck = decks[sec];
  if (!deck) return renderMain();
  const m = deckMetrics(deck, data.cards, ch);
  const enc = data.encounter.includes(sec);
  const flds = fields([m], ch);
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
    ${enc ? `<p class="note">One draw from the full deck at game start, with ${fightNote(ch)}.</p>
    ${rows(m, flds, barMax([m], flds))}${armourNote(m, ch)}
    ${m.inPlayEnemy ? `<p class="stats">${m.inPlayEnemy} enemy card(s) set their stats in play; their fights are not in “You lose the fight”.</p>` : ""}
    ${m.varyEnemy ? `<p class="stats">${m.varyEnemy} enemy card(s) change their printed number in play; the odds use the printed number.</p>` : ""}
    ${m.strEnemy ? `<h3 class="sec-title">Strength enemies (${m.strEnemy} cards)</h3><div class="rows">${spread(m.strSpread, "harm")}</div>` : ""}
    ${m.crEnemy ? `<h3 class="sec-title">Craft enemies (${m.crEnemy} cards)</h3><div class="rows">${spread(m.crSpread, "craft")}</div>` : ""}
    ${tradeNote(setup, m)}` : ""}
    ${drawnBy(data.triggers[sec])}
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
      <div class="stats">Strength ${ch.s} · Craft ${ch.c} · Life ${ch.l} · Fate ${ch.f} · ${esc(ch.align)} · starts at ${esc(ch.start)}${ch.items.length ? ` with ${ch.items.map((i) => esc(data.cards[i].name)).join(", ")}` : ""}${ch.twoStrDice ? " · two battle dice, keeps the higher" : ""}</div>
    </label>
    <h3 class="sec-title">Manage expansions</h3>
    ${data.expansions.map((e) => {
      const isOn = !!setup.expansions[e.id];
      const lock = e.id === "base";
      let html = `<div class="exp"><label for="x-${e.id}">${esc(e.name)}</label>
        <input class="switch" type="checkbox" id="x-${e.id}" data-exp="${e.id}"${isOn ? " checked" : ""}${lock ? " disabled" : ""}></div>`;
      if (isOn && e.challenge) html += `<div class="exp sub"><label for="c-${e.id}">Challenge deck</label>
        <input class="switch" type="checkbox" id="c-${e.id}" data-ch="${e.id}"${setup.challenge[e.id] ? " checked" : ""}></div>`;
      if (isOn && e.id === "dragon") html += kingRow(setup);
      if (isOn && e.short) html += `<div class="exp sub"><label for="bm-short">Short deck (house rule)</label>
        <input class="switch" type="checkbox" id="bm-short"${setup.bloodMoonShort ? " checked" : ""}></div>`;
      return html;
    }).join("")}
    ${houseRows(setup)}`;
}

function onSetupChange(ev) {
  const t = ev.target;
  if (t.id === "pick-char") setup.character = t.value;
  else if (t.dataset.exp) setup.expansions[t.dataset.exp] = t.checked;
  else if (t.dataset.ch) setup.challenge[t.dataset.ch] = t.checked;
  else if (t.id === "bm-short") setup.bloodMoonShort = t.checked;
  else if (!onSetupRow(t, setup)) return;
  save();
  const keep = $("layer-body").scrollTop;
  renderSetup();
  $("layer-body").scrollTop = keep; // A-no-scroll-reset
  renderMain();
}

// Layers follow the hash so the phone's Back button closes them (cache-and-pwa.md § Back button).
function route() {
  const h = location.hash;
  const layer = $("layer");
  if (h === "#/setup") { renderSetup(); layer.hidden = false; }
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
  window.addEventListener("hashchange", route);
  route();
}
start();
