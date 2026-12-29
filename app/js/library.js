// library.js — card library (IDX-2), card page (IDX-3), the one card row (IDX-4), lazy pictures (IDX-5).
// Card pieces (frames, backs, emblems, stat badges) and their code sources: DESIGN.md § Card pieces.
import { cardClass } from "./formulas.js?v=cde3f068";

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const $ = (id) => document.getElementById(id);
const ART = "app/art/";

const DECK_NAMES = { ADVENTURE: "Adventure", SPELLS: "Spell", PURCHASE: "Purchase", TALISMAN: "Talisman",
  WARLOCK: "Warlock quests", QUEST_REWARDS: "Quest rewards", DRACONIC_LORDS: "Draconic Lords",
  BEAST_REWARD: "Beast rewards", ARMAGEDDON_OMEN: "Armageddon omens", DEAD_OMEN: "Dead omens",
  SHATTERED_OMEN: "Shattered omens", STARS_OMEN: "Stars omens" };
export const deckName = (sec) => DECK_NAMES[sec] || sec.charAt(0) + sec.slice(1).toLowerCase().replace(/_/g, " ");

let data;
let text; // id -> [text, ev, fxEv[], itemEv] from data/cardtext.json (loaded on demand, kept light out of data.json)
let textLoading;
export function loadText() {
  textLoading ||= fetch("data/cardtext.json").then((r) => r.json()).then((d) => (text = d.cards))
    .catch(() => { textLoading = null; });
  return textLoading;
}
let index; // id -> [{file, exp, challenge, short, sec, n}]
const filt = { q: "", exp: "", deck: "", kind: "" };

function buildIndex() {
  index = {};
  const fileExp = {};
  for (const e of data.expansions) {
    for (const k of ["normal", "challenge", "short", "challengeShort"]) {
      if (e[k]) fileExp[e[k]] = { exp: e, challenge: k.startsWith("challenge"), short: /short/i.test(k) };
    }
  }
  for (const [file, secs] of Object.entries(data.files)) {
    const fe = fileExp[file];
    for (const [sec, ids] of Object.entries(secs)) {
      for (const [id, n] of Object.entries(ids)) (index[id] ||= []).push({ file, ...fe, sec, n });
    }
  }
}

// ---- effect tags (moved here from main.js so rows on every screen share them, G-consolidate)
export function fxTags(card) {
  if (card.enemy) {
    const e = card.enemy;
    if (e.inPlay) return [["Stats set in play", "unknown"]];
    return [[e.type, ""]];
  }
  if (cardClass(card) === "unknown") return [["Effect unknown", "unknown"]];
  const seen = new Map();
  const it = card.item; // objects.json bonuses (Armour::GetArmourThreshold etc., cited in cardtext.json)
  if (it) {
    if (it.save) seen.set(`saves on ${it.save}+`, "gain");
    if (it.s) seen.set(`Strength +${it.s}`, "gain");
    if (it.c) seen.set(`Craft +${it.c}`, "gain");
  }
  for (const [, effs] of card.fx.out) {
    for (const [e, amt, who] of effs) {
      if (e === "nothing" || (it && e === "object_gain")) continue;
      const sign = amt == null ? "" : amt > 0 ? ` +${amt}` : ` ${String(amt).replace("-", "−")}`;
      const label = e.replace(/_/g, " ") + sign + (who === "all" ? " (all)" : who === "others" ? " (others)" : "");
      const harm = who !== "others" && (["battle", "psychic_battle", "death"].includes(e) || (e === "life" && amt < 0));
      const gain = who !== "others" && amt > 0;
      seen.set(label, harm ? "harm" : gain ? "gain" : "");
    }
  }
  const tags = [...seen].slice(0, 5);
  if (card.fx.out.length > 1) tags.push(["roll decides", ""]);
  return tags;
}
const tagsHtml = (card, max = 99) =>
  fxTags(card).slice(0, max).map(([t, cl]) => `<span class="tag ${cl}">${esc(t)}</span>`).join("");

// ---- card pieces
const frameOf = (card, size) => {
  const f = data.art.frames[data.art.frameOf[card.home]] || data.art.frames.adventure;
  return f[size] || data.art.frames.adventure[size];
};
const backOf = (card) => data.art.backs[card.home] || data.art.backs.ADVENTURE;
const winStyle = (w) => `left:${w[0]}%;top:${w[1]}%;width:${w[2]}%;height:${w[3]}%`;

function keyNumbers(card) {
  const e = card.enemy;
  if (!e || e.inPlay) return [];
  const out = [];
  if (e.s > 0) out.push(["strength", "Strength", e.s]);
  if (e.c > 0) out.push(["craft", "Craft", e.c]);
  return out;
}
const badge = (stat, v, big) =>
  `<span class="badge${big ? " big" : ""}" style="background-image:url(${ART}ui/${data.art.stats[stat]}.webp)">${v}</span>`;

// Picture in the game's small card frame (rows), or the deck back with a marker when no picture is proven.
function miniCard(card) {
  if (!card.a) {
    return `<span class="mini back"><img alt="" data-src="${ART}ui/${backOf(card).s}.webp"><i class="nopic">No art</i></span>`;
  }
  const f = frameOf(card, "s");
  return `<span class="mini${f.top ? " top" : ""}"><img class="pic" alt="" style="${winStyle(f.win)}" data-src="${ART}s/${card.a}.webp"><img class="frm" alt="" data-src="${ART}ui/${f.k}.webp"></span>`;
}

// The one card row (IDX-4): library list and deck screen.
export function cardRow(id, n) {
  const c = data.cards[id];
  const nums = keyNumbers(c).map(([s, l, v]) => `${badge(s, v)}<span>${l} ${v}</span>`).join("");
  return `<li><a class="crow" href="#/card/${encodeURIComponent(id)}">${miniCard(c)}
    <span class="crow-main"><span class="crow-top"><b>${esc(c.name)}</b>${n ? `<span class="copies">×${n}</span>` : ""}</span>
    <span class="crow-sub">${nums ? `<span class="nums">${nums}</span>` : ""}<span>${esc(c.kind)}${c.home ? ` · ${esc(deckName(c.home))}` : ""}</span></span>
    <span class="tags">${tagsHtml(c, 3)}</span></span></a></li>`;
}

// ---- lazy pictures (IDX-5): load when a row nears the visible part of the layer
let io;
export function lazy(root) {
  if (!("IntersectionObserver" in window)) {
    root.querySelectorAll("img[data-src]").forEach((im) => (im.src = im.dataset.src));
    return;
  }
  io ||= new IntersectionObserver((ents) => {
    for (const en of ents) {
      if (!en.isIntersecting) continue;
      const im = en.target;
      im.src = im.dataset.src;
      im.removeAttribute("data-src");
      io.unobserve(im);
    }
  }, { root: $("layer-body"), rootMargin: "300px 0px" });
  root.querySelectorAll("img[data-src]").forEach((im) => { io.unobserve(im); io.observe(im); });
}

// ---- library list (IDX-2)
const expOf = (id) => [...new Set((index[id] || []).map((r) => r.exp.id))];
const decksOf = (id) => [...new Set((index[id] || []).map((r) => r.sec))];

function matches(id) {
  const c = data.cards[id];
  if (filt.q && !c.name.toLowerCase().includes(filt.q)) return false;
  if (filt.kind && c.kind !== filt.kind) return false;
  if (filt.exp === "_none") { if (index[id]) return false; }
  else if (filt.exp && !expOf(id).includes(filt.exp)) return false;
  if (filt.deck && !decksOf(id).includes(filt.deck)) return false;
  return true;
}

function renderList() {
  const ids = Object.keys(data.cards).filter(matches)
    .sort((a, b) => data.cards[a].name.localeCompare(data.cards[b].name) || a.localeCompare(b));
  const ul = $("lib-list");
  ul.innerHTML = ids.length ? ids.map((id) => cardRow(id)).join("") : `<li class="empty">No cards match.</li>`;
  lazy(ul);
}

const opt = (v, label, cur) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(label)}</option>`;

export function renderLibrary() {
  const kinds = [...new Set(Object.values(data.cards).map((c) => c.kind))].sort();
  const secs = [...new Set(Object.values(data.files).flatMap((s) => Object.keys(s)))].sort((a, b) => deckName(a).localeCompare(deckName(b)));
  $("layer-title").textContent = "Card library";
  $("layer-body").innerHTML = `
    <div class="lib-tools">
      <input id="lib-q" class="search" type="search" placeholder="Search cards" value="${esc(filt.q)}" aria-label="Search cards">
      <div class="lib-selects">
        <select id="lib-exp" aria-label="Expansion">${opt("", "All expansions", filt.exp)}${data.expansions.map((e) => opt(e.id, e.name, filt.exp)).join("")}${opt("_none", "Not in a deck", filt.exp)}</select>
        <select id="lib-deck" aria-label="Deck">${opt("", "All decks", filt.deck)}${secs.map((s) => opt(s, deckName(s), filt.deck)).join("")}</select>
        <select id="lib-kind" aria-label="Kind">${opt("", "All kinds", filt.kind)}${kinds.map((k) => opt(k, k, filt.kind)).join("")}</select>
      </div>
    </div>
    <ul id="lib-list" class="crows"></ul>`;
  renderList();
}

function onFilter(ev) {
  const t = ev.target;
  if (t.id === "lib-q") filt.q = t.value.trim().toLowerCase();
  else if (t.id === "lib-exp") filt.exp = t.value;
  else if (t.id === "lib-deck") filt.deck = t.value;
  else if (t.id === "lib-kind") filt.kind = t.value;
  else return;
  renderList(); // the list only: the search box keeps focus, the layer keeps its scroll (A-no-scroll-reset)
}

// ---- card page (IDX-3)
function bigCard(c) {
  if (!c.b) {
    return `<div class="bigcard back"><img alt="" src="${ART}ui/${backOf(c).l}.webp"><i class="nopic">No picture in the game files</i></div>`;
  }
  const f = frameOf(c, "l");
  return `<div class="bigcard${f.top ? " top" : ""}"><img class="pic" alt="" style="${winStyle(f.win)}" src="${ART}c/${c.b}.webp">
    <img class="frm" alt="" src="${ART}ui/${f.k}.webp"><span class="ttl">${esc(c.name)}</span></div>`;
}

const emblem = (e) => (data.art.emblems[e.num] ? `<img class="emb" alt="" src="${ART}ui/${data.art.emblems[e.num]}.webp">` : "");

export function renderCard(id) {
  const c = data.cards[id];
  if (!c) return false;
  const rows = index[id] || [];
  const nums = keyNumbers(c);
  const exps = [...new Map(rows.map((r) => [r.exp.id, r.exp])).values()];
  const secs = [...new Set(rows.map((r) => r.sec))];
  const spaces = secs.filter((s) => data.spaces.decks[s]);
  const t = text && text[id];
  if (!text) loadText().then(() => { if (location.hash === "#/card/" + encodeURIComponent(id)) {
    const keep = $("layer-body").scrollTop;
    renderCard(id);
    $("layer-body").scrollTop = keep; // A-no-scroll-reset
  } });
  const cites = t ? [t[1], ...(t[2] || []), t[3]].filter(Boolean) : [];
  $("layer-title").textContent = c.name;
  $("layer-body").innerHTML = `
    <div class="cardpage">
      ${bigCard(c)}
      <div class="cardinfo">
        <div class="kindline">${esc(c.kind)}${c.enemy && c.enemy.type ? ` · ${esc(c.enemy.type)}` : ""}</div>
        ${nums.length ? `<div class="bignums">${nums.map(([s, l, v]) => `<span class="bn">${badge(s, v, true)}<span>${l} ${v}</span></span>`).join("")}</div>` : ""}
        ${c.enemy && c.enemy.inPlay ? `<p class="stats">Strength and Craft are set in play.</p>` : ""}
        ${!text ? `<div class="cardtext stats">Loading the card text…</div>` : t && t[0] ? `<div class="cardtext">${esc(t[0])}</div>` : ""}
        ${!c.enemy && fxTags(c).length ? `<div class="tags">${tagsHtml(c)}</div>` : ""}
      </div>
    </div>
    <h3 class="sec-title">Where it fits</h3>
    ${rows.length ? `
      <div class="fit"><div class="fit-lab">Expansion</div><div>${exps.map((e) => `<span class="expn">${emblem(e)}${esc(e.name)}</span>`).join("")}</div></div>
      <div class="fit"><div class="fit-lab">Decks</div><div>${rows.map((r) =>
        `<div class="fit-row"><span>${esc(r.exp.name)}${r.challenge ? " (challenge)" : ""}${r.short ? " (short)" : ""} · ${esc(deckName(r.sec))}</span><span class="copies">×${r.n}</span></div>`).join("")}</div></div>
      ${spaces.map((s) => `<div class="fit"><div class="fit-lab">Spaces that draw ${esc(deckName(s))}</div><div>${data.spaces.decks[s].map(([reg, names]) =>
        `<div class="fit-row"><span><b>${esc(reg)}</b>: ${names.map(esc).join(", ")}</span></div>`).join("")}</div></div>`).join("")}
      ${secs.some((s) => !data.spaces.decks[s]) ? `<p class="stats">No board space draws straight from: ${secs.filter((s) => !data.spaces.decks[s]).map(deckName).map(esc).join(", ")}.</p>` : ""}`
    : `<div class="fit"><div class="fit-lab">How it enters play</div><div>Not in any deck; how it enters play is not yet known.</div></div>`}
    ${cites.length ? `<details class="cites"><summary>Show the code behind this card</summary><ul>${cites.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></details>` : ""}`;
  return true;
}

// ---- wiring
export function initLibrary(d) {
  data = d;
  buildIndex();
  $("layer-body").addEventListener("input", onFilter); // selects fire "input" too
  // Rows inside a closed <details> (deck screen) get no intersection report when it opens: observe them afresh.
  $("layer-body").addEventListener("toggle", (ev) => { if (ev.target.open) lazy(ev.target); }, true);
  const open = $("open-library");
  if (open) open.onclick = () => { if (location.hash !== "#/library") location.hash = "#/library"; };
}

// Routes owned here; returns true when the hash was handled.
export function libraryRoute(h) {
  if (h === "#/library") { renderLibrary(); return true; }
  if (h.startsWith("#/card/")) return renderCard(decodeURIComponent(h.slice(7)));
  return false;
}
