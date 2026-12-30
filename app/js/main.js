// main.js — screens: deck overview, deck detail, setup (DECK-1..3, SET-1..3 first pass). Maths: formulas.js only.
// Board section: board.js (SPC-1..7).
// Card library, card page and the shared card row: library.js (IDX-2..5).
import { buildDecks, deckSize, deckMetrics, fighter, kingMetrics, talismanSize, DRAGON_DECKS } from "./formulas.js?v=98dcedb9";
import { fields, barMax, rows, fightNote, armourNote, kingLabel, kingPage, drawnBy, kingRow, innerRow, houseRows,
  onSetupRow, row, tradeNote } from "./deckextra.js?v=85de8058";
import { initLibrary, libraryRoute, cardRow, lazy, deckName, loadText } from "./library.js?v=0a83c608";
import { charRoute, initCharacters } from "./characters.js?v=12027fee";
import { expsRoute, summaryCard, loadExps } from "./exps.js?v=8f4c6b73";
import { boardRoute, initBoard, loadBoard } from "./board.js?v=eff0327f";

const KEY = "talcodex.setup.v1";
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);


let data, setup, decks;
let expsReady = false;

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

  $("setup-who").textContent = ch.name;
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
      `<button class="orow" type="button" data-deck="${s}"><span>${esc(deckName(s))}</span><span class="copies">${s === "TALISMAN" ? talismanSize(decks, setup)
        : deckSize(decks[s])} cards</span><i class="chev" aria-hidden="true"></i></button>`).join("")}</div>`;
  window.scrollTo(0, keep); // A-no-scroll-reset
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
    ${sec === "TALISMAN" && talismanSize(decks, setup) < m.N ? `<p class="note">One Talisman is on: the deck holds 1 of
      these cards (from the option's text; which one is not traced).</p>` : ""}
    ${drawnBy(data.triggers[sec])}
    <h3 class="sec-title">Kinds</h3>
    <div class="rows">${kinds.map(([k, n]) => row(k, n, kmax, n)).join("")}</div>
    <h3 class="sec-title">Cards</h3>
    ${kinds.map(([k]) => `<details><summary>${esc(k)} (${m.kinds[k]})</summary><ul class="crows">${byKind[k]
      .sort((a, b) => data.cards[a[0]].name.localeCompare(data.cards[b[0]].name))
      .map(([id, n]) => cardRow(id, n)).join("")}</ul></details>`).join("")}`;
  lazy($("layer-body"));
}

function renderSetup() {
  // the summary's roaming threats come from expansions.json: draw again once it has loaded (only the first time)
  if (!expsReady) loadExps().then(() => { if (!expsReady) { expsReady = true; if (location.hash === "#/setup") keepScroll(renderSetup); } });
  const ch = character();
  $("layer-title").textContent = "Change setup";
  $("layer-body").innerHTML = `
    <label class="field"><span>Character</span>
      <select id="pick-char">${data.characters.map((c) =>
        `<option value="${c.id}"${c.id === ch.id ? " selected" : ""}>${esc(c.name)}</option>`).join("")}</select>
      <div class="stats">Strength ${ch.s} · Craft ${ch.c} · Life ${ch.l} · Fate ${ch.f} · ${esc(ch.align)} · starts at ${esc(ch.start)}${ch.items.length ? ` with ${ch.items.map((i) => esc(data.cards[i].name)).join(", ")}` : ""}${ch.twoStrDice ? " · two battle dice, keeps the higher" : ""}</div>
    </label>
    ${summaryCard(data, setup)}
    <p><a class="btn" href="#/exps">Browse expansions</a></p>
    <h3 class="sec-title">Manage expansions</h3>
    ${data.expansions.map((e) => {
      const isOn = !!setup.expansions[e.id];
      const lock = e.id === "base";
      let html = `<div class="exp"><label for="x-${e.id}">${esc(e.name)}</label><a class="exp-about" href="#/exp/${e.id}">View</a>
        <input class="switch" type="checkbox" id="x-${e.id}" data-exp="${e.id}"${isOn ? " checked" : ""}${lock ? " disabled" : ""}></div>`;
      if (isOn && e.challenge) html += `<div class="exp sub"><label for="c-${e.id}">Challenge deck</label>
        <input class="switch" type="checkbox" id="c-${e.id}" data-ch="${e.id}"${setup.challenge[e.id] ? " checked" : ""}></div>`;
      if (isOn && e.id === "dragon") html += kingRow(setup) + innerRow(setup);
      if (isOn && e.short) html += `<div class="exp sub"><label for="bm-short">No Werewolf (short deck)</label>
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
  else if (t.id === "pick-players") setup.players = Number(t.value);
  else if (!onSetupRow(t, setup)) return;
  save();
  // the players picker also sits on the Expansions page: redraw whichever screen holds it
  keepScroll(location.hash === "#/setup" ? renderSetup : () => expsRoute(location.hash, $("layer-title"), $("layer-body"), expCtx));
  renderMain();
}

// Characters screens (characters.js): the setup character is read and set through these hooks.
const charHooks = {
  current: () => setup.character,
  pick: (id) => { setup.character = id; save(); renderMain(); },
};

// Re-render a layer without moving its scroll (A-no-scroll-reset).
function keepScroll(fn) {
  const keep = $("layer-body").scrollTop;
  fn();
  $("layer-body").scrollTop = keep;
}

// Expansions screens (exps.js): the deck data and the setup.
const expCtx = { data: () => data, setup: () => setup };

// Board screens (board.js): the setup and its character with starting items.
const boardCtx = { setup: () => setup, fighter: () => fighter(character(), data.cards) };

// Layers follow the hash so the phone's Back button closes them (cache-and-pwa.md § Back button).
// Each layer remembers its scroll, so Back from a card page returns to the list where it was (IDX-3).
const scrollMem = {};
let lastHash = location.hash;
function route() {
  const h = location.hash;
  const layer = $("layer");
  if (!layer.hidden) scrollMem[lastHash] = $("layer-body").scrollTop;
  lastHash = h;
  if (charRoute(h, $("layer-title"), $("layer-body"), charHooks)) layer.hidden = false;
  else if (boardRoute(h, $("layer-title"), $("layer-body"), boardCtx)) layer.hidden = false;
  else if (expsRoute(h, $("layer-title"), $("layer-body"), expCtx)) layer.hidden = false;
  else if (h === "#/setup") { renderSetup(); layer.hidden = false; }
  else if (h.startsWith("#/deck/")) { renderDeck(decodeURIComponent(h.slice(7))); layer.hidden = false; }
  else if (libraryRoute(h)) layer.hidden = false;
  else { layer.hidden = true; setTabs(""); renderMain(); return; }
  setTabs(h);
  $("layer-body").scrollTop = scrollMem[h] || 0;
}

// Bottom tabs (DESIGN.md § Structure): a tab's own screen keeps the header and tab bar; a page opened from it (card,
// character, space, deck, setup) covers both and shows Back.
const TABS = ["", "#/library", "#/board", "#/chars"];
function setTabs(h) {
  const root = TABS.includes(h);
  document.body.classList.toggle("sub", !root);
  document.body.classList.toggle("tab", root && !!h);
  for (const a of document.querySelectorAll("#tabs a")) a.classList.toggle("on", a.dataset.tab === h);
}

async function start() {
  data = await (await fetch("data/data.json")).json();
  setup = loadSetup();
  if (!setup.challenge) setup.challenge = {};
  setup.expansions.base = true;
  decks = buildDecks(data, setup); // a #/deck/<X> link opened directly needs the decks before route()
  initLibrary(data);
  document.addEventListener("click", (ev) => {
    const d = ev.target.closest("[data-deck]");
    if (d) location.hash = "#/deck/" + encodeURIComponent(d.dataset.deck);
  });
  $("open-setup").onclick = () => { if (location.hash !== "#/setup") location.hash = "#/setup"; };
  $("back").onclick = () => (history.length > 1 ? history.back() : (location.hash = ""));
  $("layer-body").addEventListener("change", onSetupChange);
  initCharacters($("layer-body"), charHooks);
  initBoard($("layer-body"), boardCtx);
  // Switching tabs replaces the history entry: Back from a tab leaves the app instead of walking through the tabs.
  $("tabs").addEventListener("click", (ev) => {
    const a = ev.target.closest("a[data-tab]");
    if (!a) return;
    ev.preventDefault();
    if (a.dataset.tab !== location.hash) location.replace(a.dataset.tab || "#");
  });
  window.addEventListener("hashchange", route);
  route();
  // Card text is not in the first load (data.json); fetch it once the screen is up so it is cached for offline use.
  setTimeout(() => { loadText(); loadBoard(); loadExps(); }, 2500);
}
start();
