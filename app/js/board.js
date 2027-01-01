// board.js — Board section (SPC-1..7): region list that follows setup, space pages (what landing does with its chances,
// stat tests at the character's starting stats, "interacts with", variants, unknowns, drafted strategy) and the
// board-wide modifiers. Data: data/board.json (tools/build_data.py <- _tal_extract tools/space_guide.py), loaded on
// first visit. Routes: #/board, #/space/<key>. Maths: formulas.js only (P8); no game rule lives here (D-006).
import { rollUnder, statRollRows, spaceFight } from "./formulas.js?v=98dcedb9";
import { pct, row } from "./deckextra.js?v=85de8058";
import { renderDossier } from "./characters.js?v=d03699e4";

const KEY = "talcodex.board.v1";
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const STAT = { s: "Strength", c: "Craft" };
const MAIN = ["OUTER", "MIDDLE", "INNER"];

let board = null;
let loading = null;
let pick = null; // region picked on the Board screen (kept on the phone)

export function loadBoard() {
  loading ||= fetch("data/board.json").then((r) => r.json()).then((d) => (board = d));
  return loading;
}

// Inner Region board for The Dragon (house rules 0x12 Tower / 0x13 Realm, 0x14 random: 20_board.md); "crown" = the
// base Inner Region. Only the Board section reads it; decks are unchanged.
const innerBoard = (setup) => (setup.expansions.dragon ? setup.innerBoard || "crown" : "crown");

// SPC-1: regions in play for the setup. Cataclysm replaces the main board; a Dragon inner board replaces the Inner
// ring; Deep Realms lairs need the expansion they hang off; terrain cards show when their expansion is on.
export function regionsFor(b, setup) {
  const on = (e) => !!(e && setup.expansions[e]);
  const cata = on("cataclysm");
  const inner = innerBoard(setup);
  return b.regions.filter((r) => {
    if (r.id === "TERRAIN") return r.spaces.some((k) => on(b.spaces[k].exp));
    if (!on(r.exp) || !r.needs.every(on)) return false;
    if (cata && MAIN.includes(r.id)) return false;
    if (r.id === "DRAGON_TOWER") return inner === "tower";
    if (r.id === "DRAGON_REALM") return inner === "realm";
    if (inner !== "crown" && (r.id === "INNER" || r.id === "CATA_INNER")) return false;
    return true;
  });
}
const spacesOf = (r, setup) => r.spaces.filter((k) => r.id !== "TERRAIN" || setup.expansions[board.spaces[k].exp]);

const draws = (s) => s.type === "draw" ? `Draw ${s.draws} · ${esc(String(s.deck || "").replace(/ \(.*$/, ""))}`
  : s.type === "shop" ? "Shop" : s.type === "fixed" ? "Fixed" : "Not decoded";
const twoDice = (s, ch) => s.statRoll && (s.statRoll.twoDiceChars || []).includes(ch.id);
const portalDice = (t, ch, st) => ((t.oneDie[st] || []).includes(ch.id) || (t.oneDie.any || []).includes(ch.id) ? 1 : 2);
const statVal = (f, st) => (st === "s" ? f.baseS : st === "c" ? f.c : f.baseS + f.c);

// One short reading per space for the region list (SPC-2, SPC-3): chances first, the code's own line otherwise.
function brief(s, f) {
  const al = (f.align || "").toLowerCase();
  if (s.cond && s.cond[al]) return `${f.align}: ${esc(s.cond[al])}`; // alignment spaces (Chapel, Graveyard)
  const p = s.table.filter((r) => r.p);
  if (p.length) {
    const sum = (t) => p.filter((r) => r.tone === t).reduce((a, r) => a + r.p[0] / r.p[1], 0);
    return `Good ${pct(sum("good"))} · bad ${pct(sum("bad"))}`;
  }
  if (s.statRoll) {
    const dice = twoDice(s, f) ? 2 : s.statRoll.dice;
    const ps = statRollRows(s.table, statVal(f, s.statRoll.stat), dice, s.statRoll.floor);
    return `Stays in the region ${pct(ps[0] + ps[1])} at your ${STAT[s.statRoll.stat]}`;
  }
  for (const t of s.tests) {
    if (t.kind === "rollUnder" && t.stats.length === 2)
      return `Opens ${pct(rollUnder(f.baseS, portalDice(t, f, "s")))} by Strength, ${pct(rollUnder(f.c, portalDice(t, f, "c")))} by Craft`;
    if (t.kind === "fight") return `Fight ${esc(t.enemy.replace(/ \(.*$/, ""))}: you win ${pct(spaceFight(f, t).win)}`;
  }
  return esc(s.line);
}

function renderRegion(title, body, ctx) {
  const setup = ctx.setup();
  const f = ctx.fighter();
  pick ??= localStorage.getItem(KEY) || "OUTER";
  const regs = regionsFor(board, setup);
  const r = regs.find((x) => x.id === pick) || regs[0];
  title.textContent = "Board";
  body.innerHTML = `
    <label class="field"><span>Region</span><select id="pick-region">${regs.map((x) =>
      `<option value="${x.id}"${x.id === r.id ? " selected" : ""}>${esc(x.label)}</option>`).join("")}</select></label>
    <p class="note">Odds for ${esc(f.name)} at starting Strength ${f.baseS}, Craft ${f.c}${f.f > 0 ? ", with one Fate reroll in fights" : ""}.</p>
    <ul class="crows">${spacesOf(r, setup).map((k) => {
      const s = board.spaces[k];
      return `<li><a class="crow" href="#/space/${encodeURIComponent(k)}">${s.art.length ? `<img class="sq-thumb" alt="" loading="lazy" src="app/art/sq/${s.art[0]}.webp">` : ""}<div class="crow-main">
        <div class="crow-top"><b>${esc(s.name)}</b><span class="copies">${s.n > 1 ? `×${s.n} · ` : ""}${draws(s)}</span></div>
        <div class="crow-sub"><span>${brief(s, f)}</span></div>
        ${s.src !== "code" ? `<div class="tags"><span class="tag unknown">Partly from text</span></div>` : ""}
      </div></a></li>`;
    }).join("")}</ul>
    ${r.note ? strategy(r.note) : ""}
    <h3 class="sec-title">Board-wide modifiers</h3>
    <ul class="crows">${board.modifiers.map((m) => `<li>${link(m.to, `<div class="crow-main">
      <div class="crow-top"><b>${esc(m.n)}</b>${srcTag(m.src)}</div>
      <div class="crow-sub"><span>${esc(m.effect)}</span></div></div>`)}</li>`).join("")}</ul>`;
}

const link = (to, inner) => (to ? `<a class="crow" href="${to}">${inner}</a>` : `<div class="crow">${inner}</div>`);
const srcTag = (src) => `<span class="tag ${src === "code" ? "gain" : "unknown"}">${src === "code" ? "Code" : "Card text"}</span>`;
const strategy = (blocks) => `<details class="strat"><summary>Strategy (drafted)</summary>
  <div class="chr-dossier">${renderDossier(blocks)}</div></details>`;

function tableRows(rows, ps) {
  const max = Math.max(0, ...ps.filter((p) => p != null));
  return `<div class="rows tbl">${rows.map((r, i) => row(`${r.roll} · ${r.text}`, ps[i] || 0, max,
    ps[i] == null ? "—" : pct(ps[i]), r.tone === "bad" ? "harm" : r.tone === "good" ? "gain" : "")).join("")}</div>`;
}

function testsBlock(s, f) {
  const out = [];
  for (const t of s.tests) {
    if (t.kind === "rollUnder" && t.stats.length === 2) {
      const ds = (st) => portalDice(t, f, st);
      out.push(`<h3 class="sec-title">Opening the Portal</h3><div class="rows">
        ${row(`By Strength ${f.baseS} (${ds("s")} ${ds("s") > 1 ? "dice" : "die"})`, rollUnder(f.baseS, ds("s")), 1, pct(rollUnder(f.baseS, ds("s"))), "gain")}
        ${row(`By Craft ${f.c} (${ds("c")} ${ds("c") > 1 ? "dice" : "die"})`, rollUnder(f.c, ds("c")), 1, pct(rollUnder(f.c, ds("c"))), "gain")}
        </div><p class="stats">Pass when the dice total is at most the stat; ${esc(t.note)}.</p>`);
    } else if (t.kind === "rollUnder") {
      const v = statVal(f, "s+c");
      out.push(`<h3 class="sec-title">Stat test</h3><div class="rows">${row(`2 dice below ${v} (Strength + Craft)`,
        rollUnder(v, 2, false), 1, pct(rollUnder(v, 2, false)), "gain")}</div>`);
    } else if (t.kind === "duel") {
      out.push(`<h3 class="sec-title">Each turn here</h3>${tableRows(t.rows.map((x, i) =>
        ({ roll: ["Higher", "Tie", "Lower"][i], text: x.replace(/^\w+: /, ""), tone: ["good", "other", "bad"][i] })),
        t.p.map(([a, b]) => a / b))}`);
    } else if (t.kind === "fight") {
      const o = spaceFight(f, t);
      const val = t.value === "yours" ? "your own Strength" : /d6$/.test(t.value) ? `${t.value} (rolled)` : t.value;
      const st = t.stat === "s|c" ? "Strength or Craft" : STAT[t.stat];
      out.push(`<h3 class="sec-title">Fight: ${esc(t.enemy)}</h3>
        <p class="stats">${st} ${esc(String(val))}${t.unverified ? " · number from card text" : ""}</p>
        <div class="rows">${row("You win", o.win, 1, pct(o.win), "gain")}${row("Standoff", o.tie, 1, pct(o.tie))}
        ${row("You lose", o.lose, 1, pct(o.lose), "harm")}</div>`);
    }
  }
  return out.join("");
}

function renderSpace(key, title, body, ctx) {
  const s = board.spaces[key];
  if (!s) { title.textContent = "Board"; body.innerHTML = `<p class="note">No space called “${esc(key)}”.</p>`; return; }
  const setup = ctx.setup();
  const f = ctx.fighter();
  const reg = board.regions.find((r) => r.id === s.region);
  const shown = new Set(regionsFor(board, setup).map((r) => r.id));
  const variants = Object.entries(board.spaces).filter(([k, v]) => v.name === s.name && k !== key && shown.has(v.region)
    && (MAIN.includes(v.region) || v.region.startsWith("CATA_")) && (MAIN.includes(s.region) || s.region.startsWith("CATA_")));
  let table = "";
  if (s.statRoll) {
    const dice = twoDice(s, f) ? 2 : s.statRoll.dice;
    const stat = statVal(f, s.statRoll.stat);
    const ps = statRollRows(s.table, stat, dice, s.statRoll.floor);
    table = `<p class="stats">Roll ${dice} dice minus your ${STAT[s.statRoll.stat]} (${stat}); below 0 counts as 0.
      ${s.statRoll.mods ? esc(s.statRoll.mods) + "." : ""}</p>${tableRows(s.table, ps)}
      <p class="stats">Stays in the region (0 or 1): <b>${pct(ps[0] + ps[1])}</b></p>`;
  } else if (s.table.length) {
    const ps = s.table.map((r) => (r.p ? r.p[0] / r.p[1] : null));
    const known = ps.some((p) => p != null);
    table = `${s.dice ? `<p class="stats">Roll: ${esc(s.dice)}</p>` : ""}${tableRows(s.table, ps)}
      ${known ? `<p class="stats">${brief(s, f)}</p>` : `<p class="stats">Chances depend on play (gold paid, scales held).</p>`}`;
  }
  const groups = {};
  for (const e of s.inter) (groups[e.g] ||= []).push(e);
  title.textContent = s.name;
  body.innerHTML = `
    ${s.art.length ? `<div class="sq-pics">${s.art.map((a) => `<img alt="" src="app/art/sq/${a}.webp">`).join("")}</div>` : ""}
    <p class="stats">${esc(reg.label)}${s.n > 1 ? ` · ${s.n} spaces` : ""} · ${draws(s)}${s.one ? " · one space per turn" : ""}</p>
    <h3 class="sec-title">What landing does</h3>
    ${s.line ? `<p>${esc(s.line)}</p>` : ""}
    ${s.cond ? `<div class="rows tbl">${Object.entries(s.cond).map(([k, v]) =>
      row(`${k[0].toUpperCase() + k.slice(1)} · ${v}`, 0, 1, "")).join("")}</div>` : ""}
    ${table}
    ${testsBlock(s, f)}
    ${s.unknowns.length ? `<h3 class="sec-title">Not decoded</h3><ul class="chr-tvc">${s.unknowns.map((u) =>
      `<li>${esc(u)}</li>`).join("")}</ul>` : ""}
    ${Object.keys(groups).length ? `<h3 class="sec-title">Interacts with</h3>${Object.entries(groups).map(([g, es]) =>
      `<details${g === "Characters" || es.length < 8 || es.some((e) => e.src === "code") ? " open" : ""}><summary>${esc(g)} (${es.length})</summary>
      <ul class="crows">${es.map((e) => `<li>${link(e.to, `<div class="crow-main"><div class="crow-top"><b>${esc(e.n)}</b>
        ${srcTag(e.src)}</div>${e.how ? `<div class="crow-sub"><span>${esc(e.how)}</span></div>` : ""}</div>`)}</li>`).join("")}
      </ul></details>`).join("")}` : ""}
    ${variants.length ? `<h3 class="sec-title">Variants</h3><ul class="crows">${variants.map(([k, v]) =>
      `<li><a class="crow" href="#/space/${encodeURIComponent(k)}"><div class="crow-main"><div class="crow-top">
      <b>${esc(v.name)}</b><span class="copies">${esc(board.regions.find((r) => r.id === v.region).label)}</span></div>
      </div></a></li>`).join("")}</ul>` : ""}
    ${s.note ? strategy(s.note) : ""}
    <div class="cites"><details><summary>In the code</summary><ul><li>${esc(s.ev)}</li></ul></details></div>`;
}

// route(hash, title, body, ctx) -> true for a Board route. ctx: setup() = current setup, fighter() = the setup
// character with starting items (formulas.fighter). Async on first visit; scroll per layer is kept by main.js.
export function boardRoute(h, title, body, ctx) {
  const isList = h === "#/board";
  const isSpace = h.startsWith("#/space/");
  if (!isList && !isSpace) return false;
  if (!board) {
    title.textContent = "Board";
    body.innerHTML = `<p class="stats">Loading…</p>`;
    loadBoard().then(() => { if (location.hash === h) boardRoute(h, title, body, ctx); });
    return true;
  }
  if (isList) renderRegion(title, body, ctx);
  else renderSpace(decodeURIComponent(h.slice(8)), title, body, ctx);
  return true;
}

export function initBoard(body, ctx) {
  body.addEventListener("change", (ev) => {
    if (ev.target.id !== "pick-region") return;
    pick = ev.target.value;
    localStorage.setItem(KEY, pick);
    const keep = body.scrollTop;
    renderRegion(document.getElementById("layer-title"), body, ctx);
    body.scrollTop = keep; // A-no-scroll-reset
  });
}
