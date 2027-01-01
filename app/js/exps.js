// exps.js — Expansions section (EXP-1..6): "Your setup changes" summary, expansion pages (what it adds, what it does to
// the shared decks, its house rules, drafted risks / metagame), roaming threats, endings and the house-rules reference.
// Data: data/expansions.json (tools/build_data.py <- _tal_extract tools/house_rules.py, expansion_guide.py), loaded on
// first visit; deck figures from data.json through formulas.js (P8). Routes: #/exps, #/exp/<id>, #/rules.
import { buildDecks, deckSize, expFile, enemyProfile, sharedImpact, talismanSize, roll1Chance }
  from "./formulas.js?v=98dcedb9";
import { pct } from "./deckextra.js?v=85de8058";
import { renderDossier } from "./characters.js?v=d03699e4";
import { deckName } from "./library.js?v=8d3ba23c";

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const num1 = (v) => (v == null ? "—" : v.toFixed(1));
const PLAYERS = [2, 3, 4, 5, 6];

let ex = null;
let loading = null;
export function loadExps() {
  loading ||= fetch("data/expansions.json").then((r) => r.json()).then((d) => (ex = d));
  return loading;
}

const srcTag = (src) => `<span class="tag ${src === "code" ? "gain" : "unknown"}">${src === "code" ? "Code"
  : src === "by theme" ? "By theme" : src === "unknown" ? "Unknown" : "Card text"}</span>`;
const strategy = (blocks) => `<details class="strat"><summary>Risks and metagame (drafted)</summary>
  <div class="chr-dossier">${renderDossier(blocks)}</div></details>`;
const expName = (data, id) => (data.expansions.find((e) => e.id === id) || { name: id }).name;

// EXP-3: the summary card, shown on the setup screen and the Expansions page.
export function summaryCard(data, setup) {
  const decks = buildDecks(data, setup);
  const im = sharedImpact(data, setup, decks);
  const players = setup.players || 4;
  const roll1 = ex ? ex.threats.filter((t) => t.trigger === "roll1" && setup.expansions[t.exp]
    && !(t.name === "Werewolf" && setup.bloodMoonShort)) : [];
  const others = ex ? ex.threats.filter((t) => t.trigger !== "roll1" && setup.expansions[t.exp]) : [];
  const tal = talismanSize(decks, setup);
  return `<div class="panel sum">
    <h3>Your setup changes</h3>
    <div class="fit-row"><span>Adventure deck</span><b>${im.N} cards</b></div>
    <div class="fit-row"><span>Base game share</span><b>${pct(im.baseShare)}</b></div>
    <div class="fit-row"><span>Enemies per draw</span><b>${pct(im.enemyShare)}</b></div>
    <div class="fit-row"><span>A named card per draw</span><b>1 in ${im.N}</b></div>
    <div class="fit-row"><span>Talisman deck</span><b>${tal} card${tal === 1 ? "" : "s"}</b></div>
    ${setup.oneTalisman || setup.bloodbath ? `<p class="stats">One card from the option's text; the code that trims the deck was not traced.</p>` : ""}
    ${ex ? (roll1.length ? `<div class="fit-row"><span>${roll1.map((t) => esc(t.name)).join(" or ")} moves each round</span>
      <b>${pct(roll1Chance(players))}</b></div>
      <label class="exp sub"><span>Players at the table</span><select id="pick-players" class="inline">${PLAYERS.map((n) =>
        `<option value="${n}"${n === players ? " selected" : ""}>${n}</option>`).join("")}</select></label>
      <p class="stats">Moved whenever any player rolls a 1 to move (card text).</p>` : "")
      + (others.length ? `<p class="stats">Also roaming: ${others.map((t) => esc(t.name)).join(", ")}.</p>` : "") : ""}
  </div>`;
}

function renderOverview(title, body, ctx) {
  const { data, setup } = ctx;
  title.textContent = "Expansions";
  body.innerHTML = `${summaryCard(data(), setup())}
    <h3 class="sec-title">Expansions</h3>
    <ul class="crows">${data().expansions.map((e) => {
      const a = deckSize(expFile(data(), e, setup()).ADVENTURE || {});
      return `<li><a class="crow" href="#/exp/${e.id}"><div class="crow-main"><div class="crow-top"><b>${esc(e.name)}</b>
        <span class="copies">${setup().expansions[e.id] ? "On" : "Off"}</span></div>
        <div class="crow-sub"><span>${a ? `${a} Adventure cards` : "No Adventure cards"}</span></div></div></a></li>`;
    }).join("")}</ul>
    <h3 class="sec-title">Roaming threats</h3>
    <ul class="crows">${ex.threats.map((t) => `<li><a class="crow" href="#/exp/${t.exp}"><div class="crow-main">
      <div class="crow-top"><b>${esc(t.name)}</b>${srcTag(t.src)}</div>
      <div class="crow-sub"><span>${esc(expName(data(), t.exp))} · ${esc(t.why)}</span></div></div></a></li>`).join("")}</ul>
    <h3 class="sec-title">Endings</h3>
    <ul class="crows">${ex.endings.map((x) => `<li>${x.exp ? `<a class="crow" href="#/exp/${x.exp}">` : `<div class="crow">`}
      <div class="crow-main"><div class="crow-top"><b>${esc(x.name)}</b>${srcTag(x.src)}</div>
      <div class="crow-sub"><span>${x.exp ? esc(expName(data(), x.exp)) : "Expansion unknown"}</span></div></div>
      ${x.exp ? "</a>" : "</div>"}</li>`).join("")}</ul>
    <p><a class="btn" href="#/rules">Browse all house rules</a></p>`;
}

function renderExp(id, title, body, ctx) {
  const data = ctx.data(), setup = ctx.setup();
  const e = data.expansions.find((x) => x.id === id);
  if (!e) { title.textContent = "Expansions"; body.innerHTML = `<p class="note">No expansion called “${esc(id)}”.</p>`; return; }
  const x = ex.exps[id] || { npcs: [], rules: [], endings: [], threats: [], regions: [] };
  const normal = data.files[e.normal] || {};
  const alt = (f) => (f ? data.files[f] || {} : null);
  const ch = alt(e.challenge), sh = alt(e.short);
  const secs = Object.keys(normal).sort((a, b) => deckSize(normal[b]) - deckSize(normal[a]));
  const variant = (f, s) => (f && deckSize(f[s] || {}) !== deckSize(normal[s]) ? deckSize(f[s] || {}) : null);
  const chars = data.characters.filter((c) => c.exp === e.num);
  const decks = buildDecks(data, setup);
  const im = sharedImpact(data, setup, decks);
  const own = enemyProfile(expFile(data, e, setup).ADVENTURE || {}, data.cards);
  const base = enemyProfile(normalBase(data).ADVENTURE || {}, data.cards);
  const on = !!setup.expansions[id];
  const rules = ex.rules.filter((r) => x.rules.includes(r.id));
  title.textContent = e.name;
  body.innerHTML = `
    <p class="stats">${on ? "On in your setup" : "Off in your setup"}</p>
    <h3 class="sec-title">Adds</h3>
    <div class="fit"><div class="fit-lab">Decks</div>${secs.map((s) => {
      const c = variant(ch, s), v = variant(sh, s);
      return `<div class="fit-row"><span>${esc(deckName(s))}</span><span>${deckSize(normal[s])}${c != null ? ` · challenge ${c}`
        : ""}${v != null ? ` · short deck ${v}` : ""}</span></div>`;
    }).join("") || `<div class="fit-row"><span>No cards of its own</span></div>`}</div>
    ${x.regions.length ? `<div class="fit"><div class="fit-lab">Board</div>${x.regions.map((r) =>
      `<div class="fit-row"><span>${esc(r)}</span></div>`).join("")}</div>` : ""}
    ${chars.length ? `<div class="fit"><div class="fit-lab">Characters</div>${chars.map((c) =>
      `<div class="fit-row"><a href="#/char/${c.id}">${esc(c.name)}</a><span>${esc(c.align)}</span></div>`).join("")}</div>` : ""}
    ${x.npcs.length ? `<div class="fit"><div class="fit-lab">Roaming characters</div>${x.npcs.map((n) =>
      `<div class="fit-row"><span>${esc(n)}</span></div>`).join("")}</div>` : ""}
    ${x.endings.length ? `<div class="fit"><div class="fit-lab">Endings</div>${ex.endings.filter((n) =>
      x.endings.includes(n.key)).map((n) => `<div class="fit-row"><span>${esc(n.name)}</span>${srcTag(n.src)}</div>`).join("")}</div>` : ""}
    ${own.N ? `<h3 class="sec-title">Changes to the shared decks</h3>
      <div class="fit-row"><span>Its Adventure cards</span><b>${own.N}</b></div>
      ${on ? `<div class="fit-row"><span>Share of your Adventure deck</span><b>${pct(own.N / im.N)}</b></div>` : ""}
      <div class="fit-row"><span>Enemies in its cards</span><b>${pct(own.enemyShare)} <span class="stats">(base ${pct(base.enemyShare)})</span></b></div>
      <div class="fit-row"><span>Average enemy Strength</span><b>${num1(own.avgS)} <span class="stats">(base ${num1(base.avgS)})</span></b></div>
      <div class="fit-row"><span>Average enemy Craft</span><b>${num1(own.avgC)} <span class="stats">(base ${num1(base.avgC)})</span></b></div>
      <p class="stats">Your Adventure deck: ${im.N} cards, base game ${pct(im.baseShare)}; one named card is 1 in ${im.N} per draw.</p>` : ""}
    ${rules.length ? `<h3 class="sec-title">Its house rules</h3>${ruleRows(rules.filter((r) => r.group !== 0 || !rules.some((k) => k.group === r.id)),
      new Set(rules.filter((r) => rules.some((k) => k.group === r.id)).map((r) => r.id)))}` : ""}
    ${x.note ? strategy(x.note) : ""}`;
}
const normalBase = (data) => data.files[data.expansions.find((e) => e.id === "base").normal] || {};

// groups = ids of rules that hold other rules: a pure group (no control of its own) is drawn as a small heading;
// an option that also turns others on (Talisman Bloodbath) stays a row.
function ruleRows(rules, groups = new Set()) {
  return `<ul class="crows">${rules.map((r) => groups.has(r.id) && !r.control ? `<li class="rule-grp">${esc(r.name)}</li>`
    : `<li><div class="crow"><div class="crow-main">
    <div class="crow-top"><b>${esc(r.name)}</b><span class="copies">${r.hex}</span></div>
    ${r.desc && r.desc !== r.name ? `<div class="crow-sub rule-desc">${esc(r.desc)}</div>` : ""}
    ${r.models ? `<div class="tags"><span class="tag gain">Used in the odds</span></div>` : ""}</div></div></li>`).join("")}</ul>`;
}

// EXP-4: every option, grouped as the game groups them (group tree from the rule constructors).
function renderRules(title, body, ctx) {
  const data = ctx.data();
  title.textContent = "House rules";
  const kids = {};
  for (const r of ex.rules) (kids[r.group ?? "none"] ||= []).push(r);
  const flat = (id) => (kids[id] || []).flatMap((r) => [r, ...flat(r.id)]);
  const roots = (kids[0] || []).concat(kids.none || []);
  body.innerHTML = `<p class="note">Every option the game offers. “Used in the odds” marks the ones the app's figures follow.</p>
    ${roots.map((g) => `<h3 class="sec-title">${esc(g.name)}${g.exp ? ` · ${esc(expName(data, g.exp))}` : ""}</h3>
      ${ruleRows([g, ...flat(g.id)].filter((r, i) => i > 0 || !(kids[g.id] || []).length),
        new Set(Object.keys(kids).map(Number)))}`).join("")}`;
}

export function expsRoute(h, title, body, ctx) {
  const isOver = h === "#/exps", isExp = h.startsWith("#/exp/"), isRules = h === "#/rules";
  if (!isOver && !isExp && !isRules) return false;
  if (!ex) {
    title.textContent = "Expansions";
    body.innerHTML = `<p class="stats">Loading…</p>`;
    loadExps().then(() => { if (location.hash === h) expsRoute(h, title, body, ctx); });
    return true;
  }
  if (isOver) renderOverview(title, body, ctx);
  else if (isRules) renderRules(title, body, ctx);
  else renderExp(decodeURIComponent(h.slice(6)), title, body, ctx);
  return true;
}
